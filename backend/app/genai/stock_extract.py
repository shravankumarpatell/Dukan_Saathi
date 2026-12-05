"""Shared stock-sheet extraction helpers (normalize, PDF text, drop totals)."""

from __future__ import annotations

import base64
import io
import logging
import re
from pathlib import Path
from typing import List, Optional, Sequence

import yaml

from app.common.tile_sizes import normalize_tile_size
from app.common.uom import normalize_category, normalize_unit_code
from app.genai.config import CONFIG_DIR, PromptConfig, settings
from app.genai.schemas import StockExtractRow

logger = logging.getLogger(__name__)

OPTIMIZED_PROMPT_FILE = "prompts/extraction.optimized.yaml"
SEED_PROMPT_FILE = "prompts/extraction.yaml"

TOTAL_NAME_RE = re.compile(
    r"^\s*(grand\s+total|sub[\s-]*total|total|gst|cgst|sgst|igst|round\s*off|tcs|"
    r"taxable(\s+value)?|amount\s+in\s+words)\b",
    re.IGNORECASE,
)

# Lot/series cells like "14 S-1" / "14 | S-1" on Alfanso-style stock lists.
SERIES_CODE_RE = re.compile(r"(\d{1,4})\s*(S-\d+)\b", re.IGNORECASE)
SERIES_NAME_PREFIX_RE = re.compile(r"^(\d{1,4}\s+S-\d+)\s+(.+)$", re.IGNORECASE)

_KNOWN_BRANDS = (
    "SATYAM CERAMIC",
    "PRIME VISTA",
    "ALFANSO",
    "AVENGER",
    "KAJARIA",
    "SOMANY",
    "NITCO",
    "ORIENT BELL",
    "JOHNSON",
    "RAK CERAMICS",
    "ASIAN GRANITO",
    "SIMPOLO",
)

_MIN_PDF_TEXT = 40
_MAX_PDF_TEXT = 80_000


def load_extraction_prompt(config_dir: Optional[Path] = None) -> PromptConfig:
    """Prefer GEPA-exported YAML when present; otherwise the hand-written seed."""
    base = Path(config_dir) if config_dir is not None else CONFIG_DIR
    optimized = base / OPTIMIZED_PROMPT_FILE
    if optimized.is_file():
        with open(optimized, "r", encoding="utf-8") as f:
            return PromptConfig(**yaml.safe_load(f))
    if config_dir is not None:
        seed = base / SEED_PROMPT_FILE
        with open(seed, "r", encoding="utf-8") as f:
            return PromptConfig(**yaml.safe_load(f))
    return settings.prompt_extraction


def _one_line(value: str, limit: int) -> str:
    return " ".join((value or "").split())[:limit]


# Shop standard: state, RTO, series, number, with no spaces or hyphens (RJ19GE8363).
_PLATE_RE = re.compile(r"[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2}")


def normalize_vehicle_no(value: str) -> str:
    """RJ-19GE-8363 and 'rj 19 ge 8363' both become RJ19GE8363."""
    raw = re.sub(r"[^A-Za-z0-9]", "", value or "").upper()
    match = _PLATE_RE.search(raw)
    return (match.group(0) if match else raw)[:32]


def normalize_sheet_header(supplier: str = "", challan: str = "", vehicle: str = "") -> tuple[str, str, str]:
    """Header fields from a challan. Vehicle is compacted capitals (RJ19GE8363)."""
    return _one_line(supplier, 80), _one_line(challan, 40), normalize_vehicle_no(vehicle)


def _party_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (value or "").lower())


def _edit_distance(left: str, right: str) -> int:
    if left == right:
        return 0
    if not left or not right:
        return max(len(left), len(right))
    prev = list(range(len(right) + 1))
    for i, ca in enumerate(left, 1):
        cur = [i]
        for j, cb in enumerate(right, 1):
            ins = cur[j - 1] + 1
            delete = prev[j] + 1
            sub = prev[j - 1] + (ca != cb)
            cur.append(min(ins, delete, sub))
        prev = cur
    return prev[-1]


def same_party(left: str, right: str) -> bool:
    """True when two party names are the same shop, allowing a small spelling gap."""
    a, b = _party_key(left), _party_key(right)
    if len(a) < 4 or len(b) < 4:
        return False
    if a in b or b in a:
        return True
    dist = _edit_distance(a, b)
    return dist <= 2 or dist / max(len(a), len(b)) <= 0.12


_SUPPLIER_LABEL_RE = re.compile(
    r"\b(supplier|consignor|consigner|seller)\b|\bfrom\s*[:\-]",
    re.IGNORECASE,
)


def sheet_has_supplier_label(text: str) -> bool:
    """A real Supplier / From / Consignor / Seller label, not a party name by itself."""
    return bool(_SUPPLIER_LABEL_RE.search(text or ""))


def supplier_from_rows(supplier: str, rows: Sequence) -> str:
    """When the header name is blank, use the one brand printed on every line."""
    if supplier:
        return supplier
    brands: list[str] = []
    for row in rows:
        brand = _one_line(getattr(row, "company", "") or "", 80)
        if brand and brand not in brands:
            brands.append(brand)
    if len(brands) == 1:
        return brands[0]
    return ""


def resolve_sheet_header(
    supplier: str,
    supplier_labeled: bool,
    challan: str,
    challan_labeled: bool,
    vehicle: str,
    rows: Sequence,
    shop_name: str = "",
    sheet_text: str = "",
) -> tuple[str, str, str]:
    """Supplier is the brand when the sheet has no supplier label. Challan only if labeled Challan.

    A party name that is this shop is the buyer on a sale challan, even if the model
    calls it the supplier. The brand on the lines is the supplier then.
    """
    supplier, challan, vehicle = normalize_sheet_header(supplier, challan, vehicle)
    labeled = bool(supplier_labeled) and bool(supplier)
    if sheet_text and not sheet_has_supplier_label(sheet_text):
        labeled = False
    if not labeled or same_party(supplier, shop_name):
        supplier = supplier_from_rows("", rows)
    if not challan_labeled:
        challan = ""
    return supplier, challan, vehicle


def normalize_mime(mime: str) -> str:
    mime = (mime or "").split(";")[0].strip().lower()
    if mime in ("", "application/octet-stream"):
        return "image/jpeg"
    return mime


def mime_from_path(path: Path) -> str:
    suffix = path.suffix.lower()
    return {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".tif": "image/tiff",
        ".tiff": "image/tiff",
    }.get(suffix, "image/jpeg")


def decode_payload(image_base64: str) -> bytes:
    raw = image_base64 or ""
    if raw.startswith("data:") and "," in raw:
        raw = raw.split(",", 1)[1]
    try:
        return base64.b64decode(raw)
    except Exception:
        return b""


def encode_payload(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def collapse_duplicate_name(name: str) -> str:
    """'1852 F 1852 F' / '3303 3303' → single copy."""
    text = " ".join((name or "").split())
    if not text:
        return ""
    parts = text.split()
    n = len(parts)
    if n >= 2 and n % 2 == 0 and parts[: n // 2] == parts[n // 2 :]:
        return " ".join(parts[: n // 2])
    return text


def format_series_code(num: str, series: str) -> str:
    return f"{num.strip()} {series.strip().upper()}"


def split_series_code_from_name(name: str, code: str) -> tuple[str, str]:
    """Move a leading '14 S-1' token from name into code when code is empty."""
    name = collapse_duplicate_name(name)
    code = (code or "").strip()
    match = SERIES_NAME_PREFIX_RE.match(name)
    if not match:
        return name, code
    series = match.group(1)
    rest = match.group(2).strip()
    if not code:
        code = " ".join(series.split())
    return rest, code


def infer_header_company(sheet_text: str) -> str:
    """Brand from letterhead — tables often omit a company column."""
    header = (sheet_text or "")[:3000]
    if not header.strip():
        return ""
    if re.search(r"\bSATYAM CERAMICS?\b", header, re.IGNORECASE):
        return "SATYAM CERAMIC"
    for brand in _KNOWN_BRANDS:
        if re.search(rf"\b{re.escape(brand)}\b", header, re.IGNORECASE):
            return brand
    return ""


def _code_near_name(sheet_text: str, name: str) -> str:
    needle = " ".join((name or "").split())
    if not needle or not sheet_text:
        return ""
    needle_fold = needle.casefold()
    for raw in sheet_text.splitlines():
        line = " ".join(raw.replace("|", " ").split())
        fold = line.casefold()
        idx = fold.find(needle_fold)
        if idx < 0:
            continue
        before = line[:idx]
        after = line[idx + len(needle_fold) :]
        before_hits = list(SERIES_CODE_RE.finditer(before))
        if before_hits:
            hit = before_hits[-1]
            return format_series_code(hit.group(1), hit.group(2))
        after_hits = list(SERIES_CODE_RE.finditer(after))
        if after_hits:
            hit = after_hits[0]
            return format_series_code(hit.group(1), hit.group(2))
    return ""


def enrich_rows_from_sheet_text(
    rows: Sequence[StockExtractRow], sheet_text: str
) -> List[StockExtractRow]:
    """Fill empty company/code from digital PDF text the model often skips."""
    company = infer_header_company(sheet_text)
    out: List[StockExtractRow] = []
    for row in rows:
        item = row.model_copy(deep=True)
        item.name, item.code = split_series_code_from_name(item.name, item.code)
        if not (item.code or "").strip():
            item.code = _code_near_name(sheet_text, item.name)
        if company and not (item.company or "").strip():
            item.company = company
        out.append(item)
    return out


_LENGTH_UNITS = frozenset({"mtr", "ft", "rft", "inch"})
_MASS_PACK_UNITS = frozenset({"bag", "kg", "gm", "pack"})


def infer_extract_category(unit: str, size: str, existing: str = "") -> str:
    if (existing or "").strip():
        return normalize_category(existing, unit)
    if unit == "piece":
        return "sanitaryware"
    if normalize_tile_size(size):
        return "tiles"
    if unit in _LENGTH_UNITS:
        return "plumbing_construction"
    if unit in _MASS_PACK_UNITS:
        return "tile_installation"
    return normalize_category(None, unit)


def normalize_row(row: StockExtractRow) -> StockExtractRow:
    row = row.model_copy(deep=True)
    row.name, row.code = split_series_code_from_name(row.name, row.code)
    row.name = collapse_duplicate_name(row.name)
    row.code = (row.code or "").strip()
    row.company = " ".join((row.company or "").split())
    unit = normalize_unit_code(row.unit or "box", default="box")
    row.unit = unit
    if unit == "piece":
        row.piecesPerBox = 1
        row.size = ""
    elif unit in ("box", "sqft", "sqm") or normalize_tile_size(row.size):
        row.size = normalize_tile_size(row.size) or ""
        try:
            row.piecesPerBox = int(row.piecesPerBox or 1)
        except (TypeError, ValueError):
            row.piecesPerBox = 1
        if row.piecesPerBox < 1:
            row.piecesPerBox = 1
    else:
        try:
            row.piecesPerBox = int(row.piecesPerBox or 1)
        except (TypeError, ValueError):
            row.piecesPerBox = 1
        if row.piecesPerBox < 1:
            row.piecesPerBox = 1
    row.category = infer_extract_category(unit, row.size, getattr(row, "category", "") or "")
    return row


def coerce_row(obj) -> StockExtractRow:
    if isinstance(obj, StockExtractRow):
        return normalize_row(obj)
    if isinstance(obj, dict):
        return normalize_row(StockExtractRow.model_validate(obj))
    raise TypeError(f"Cannot coerce row from {type(obj)!r}")


def is_non_product_row(row: StockExtractRow) -> bool:
    name = (row.name or "").strip()
    code = (row.code or "").strip()
    if not name and not code:
        return True
    return bool(TOTAL_NAME_RE.match(name))


def drop_non_product_rows(rows: Sequence[StockExtractRow]) -> List[StockExtractRow]:
    return [r for r in rows if not is_non_product_row(r)]


def _table_markdown(table: Sequence[Sequence]) -> str:
    lines = []
    for raw_row in table:
        cells = [("" if c is None else str(c).replace("\n", " ")).strip() for c in raw_row]
        if not any(cells):
            continue
        lines.append("| " + " | ".join(cells) + " |")
    return "\n".join(lines)


def _open_pdfplumber(raw: bytes):
    import pdfplumber

    return pdfplumber.open(io.BytesIO(raw))


def extract_pdf_text(raw: bytes) -> str:
    """Digital PDF tables/text. Empty when the file is a scan or not a PDF."""
    if not raw or not raw.startswith(b"%PDF"):
        return ""

    parts: List[str] = []
    try:
        pdf_ctx = _open_pdfplumber(raw)
        with pdf_ctx as pdf:
            for i, page in enumerate(pdf.pages, 1):
                tables = page.extract_tables() or []
                table_bits = [_table_markdown(t) for t in tables]
                table_bits = [t for t in table_bits if t.strip()]
                if table_bits:
                    parts.append(f"### Page {i} table")
                    parts.extend(table_bits)
                text = (page.extract_text() or "").strip()
                if text:
                    parts.append(f"### Page {i} text")
                    parts.append(text)
    except ImportError:
        logger.warning("pdfplumber is not installed; skipping PDF text layer")
        return ""
    except Exception:
        logger.exception("pdfplumber failed to read PDF text")
        return ""

    text = "\n\n".join(parts).strip()
    if len(text) < _MIN_PDF_TEXT:
        return ""
    if len(text) > _MAX_PDF_TEXT:
        return text[:_MAX_PDF_TEXT]
    return text


def sheet_user_text(pdf_text: str) -> str:
    lead = (
        "Extract every product line from the attached sheet. "
        "Skip totals, GST, headers, and blank rows. "
        "qty is the printed count in that row's unit (boxes, pieces, m, bag) — "
        "never invent sqft or rupees as qty."
    )
    if not (pdf_text or "").strip():
        return lead
    return (
        f"{lead} Prefer the digital table text for codes and quantities.\n\n"
        f"### SHEET TEXT ###\n{pdf_text.strip()}"
    )


def seed_instruction_text(prompt: Optional[PromptConfig] = None) -> str:
    """YAML instructions + constraints, used as the DSPy signature docstring seed."""
    cfg = prompt or settings.prompt_extraction
    parts = [cfg.instructions.strip()]
    if cfg.constraints:
        parts.append("Constraints:")
        parts.extend(f"- {c}" for c in cfg.constraints)
    return "\n".join(parts)
