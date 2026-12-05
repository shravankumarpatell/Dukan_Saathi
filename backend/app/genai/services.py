from typing import List, Tuple
"""GenAI business services — extraction, NLU, and chat. Prompts live in YAML."""

from app.common.errors import ValidationError
from app.genai.logger import logger
from app.genai.llm import LLMClient
from app.genai.schemas import (
    PurchaseExtractLine,
    PurchaseExtractResult,
    StockExtractResult,
    StockExtractRow,
    NluResult,
    ChatMessage,
)
from app.genai.prompts import PromptBuilder
from app.genai.config import settings
from app.genai.retrieval import RetrievalService
from app.common.tile_sizes import TILE_SIZE_PROMPT
from app.genai.stock_extract import (
    decode_payload,
    drop_non_product_rows,
    enrich_rows_from_sheet_text,
    extract_pdf_text,
    load_extraction_prompt,
    normalize_mime,
    resolve_sheet_header,
    is_non_product_row,
    normalize_row,
    normalize_vehicle_no,
    same_party,
    sheet_user_text,
    supplier_from_rows,
)

# Back-compat aliases for older imports/tests.
_normalize_mime = normalize_mime
_normalize_row = normalize_row

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
SUPPORTED_MIMES = frozenset(
    {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"}
)


class ExtractionService:
    @staticmethod
    async def extract_stock(image_base64: str, mime_type: str = "", shop_name: str = "") -> StockExtractResult:
        logger.info("Starting stock-sheet extraction")
        mime = normalize_mime(mime_type)
        raw = decode_payload(image_base64)
        if not raw:
            raise ValidationError("File padh nahi paya — image/PDF dobara select karein.")
        if len(raw) > MAX_UPLOAD_BYTES:
            raise ValidationError(
                f"File bahut badi hai ({len(raw) / 1_000_000:.1f} MB). "
                f"{MAX_UPLOAD_BYTES // 1_000_000} MB se chhoti file bhejein."
            )
        if mime not in SUPPORTED_MIMES:
            raise ValidationError("Sirf JPG, PNG, WEBP ya PDF support hai.")
        try:
            pdf_text = extract_pdf_text(raw) if mime == "application/pdf" else ""
        except Exception as exc:
            # Scanned / malformed PDF — vision path still works without a text layer.
            logger.warning("PDF text layer failed (%s); continuing with vision only", type(exc).__name__)
            pdf_text = ""
        prompt = PromptBuilder.build(
            load_extraction_prompt(),
            {"tile_sizes": TILE_SIZE_PROMPT},
        )
        shop = (shop_name or "").strip()
        if shop:
            prompt += (
                f'\nThe logged-in shop is "{shop}". On a sale challan that name is the buyer, '
                "the party the goods are sold to. Never return it as supplierName. "
                "If the sheet has no Supplier, From, Consignor, or Seller label, leave supplierName empty."
            )
        result = await LLMClient.generate_structured(
            prompt=prompt,
            schema_class=StockExtractResult,
            input_text=sheet_user_text(pdf_text),
            image_base64=image_base64,
            image_mime=mime,
        )
        result.rows = enrich_rows_from_sheet_text(
            drop_non_product_rows([normalize_row(r) for r in result.rows]),
            pdf_text,
        )
        result.supplierName, result.challanNo, result.vehicleNo = resolve_sheet_header(
            result.supplierName,
            result.supplierLabeled,
            result.challanNo,
            result.challanLabeled,
            result.vehicleNo,
            result.rows,
            shop_name=shop,
            sheet_text=pdf_text,
        )
        logger.info("Stock-sheet extraction complete: %d products", len(result.rows))
        return result

    @staticmethod
    async def extract_purchase(image_base64: str, mime_type: str = "", shop_name: str = "") -> PurchaseExtractResult:
        """Read a supplier invoice into a draft. Does not save money."""
        logger.info("Starting purchase-invoice extraction")
        mime = normalize_mime(mime_type)
        raw = decode_payload(image_base64)
        if not raw:
            raise ValidationError("File padh nahi paya — image/PDF dobara select karein.")
        if len(raw) > MAX_UPLOAD_BYTES:
            raise ValidationError(
                f"File bahut badi hai ({len(raw) / 1_000_000:.1f} MB). "
                f"{MAX_UPLOAD_BYTES // 1_000_000} MB se chhoti file bhejein."
            )
        if mime not in SUPPORTED_MIMES:
            raise ValidationError("Sirf JPG, PNG, WEBP ya PDF support hai.")
        try:
            pdf_text = extract_pdf_text(raw) if mime == "application/pdf" else ""
        except Exception as exc:
            logger.warning("PDF text layer failed (%s); continuing with vision only", type(exc).__name__)
            pdf_text = ""
        prompt = PromptBuilder.build(
            load_extraction_prompt(),
            {"tile_sizes": TILE_SIZE_PROMPT},
        )
        prompt += (
            "\n\nThis file is a purchase invoice, so also return money.\n"
            "Each line still follows the product rules above: category, unit, name, code, "
            "company, size, piecesPerBox, and qty. Also return rate, the printed rate per unit. "
            "If GST is a separate percent, set gstRate to that percent and keep rates before GST. "
            "If GST is not shown separately, gstRate is 0 and the line rates are the printed amounts.\n"
            "supplierBillNo is the supplier invoice or bill number. It is not a challan, order, GSTIN, or phone.\n"
            "vehicleNo is letters and digits only, like RJ19GE8363, or empty.\n"
            "supplierName is the seller. A party under SALE, To, M/s, Buyer, or Bill to is the buyer, not the supplier. "
            "When there is no Supplier, From, Consignor, or Seller label, leave supplierName empty and put the brand in company.\n"
            "Ignore any earlier line that says not to output prices. Each line's rate is required. "
            "Skip totals, tax rows, freight, and round-off."
        )
        shop = (shop_name or "").strip()
        if shop:
            prompt += (
                f'\nThe logged-in shop is "{shop}". That name is the buyer. '
                "Never return it as supplierName."
            )
        result = await LLMClient.generate_structured(
            prompt=prompt,
            schema_class=PurchaseExtractResult,
            input_text=sheet_user_text(pdf_text) if pdf_text else "Read the attached invoice.",
            image_base64=image_base64,
            image_mime=mime,
        )
        kept: List[PurchaseExtractLine] = []
        stock_rows: List[StockExtractRow] = []
        for line in result.lines:
            name = (line.name or "").strip()
            if not name or line.qty <= 0:
                continue
            stock = normalize_row(StockExtractRow(
                name=name,
                code=line.code or "",
                company=line.company or "",
                size=line.size or "",
                unit=line.unit or "box",
                category=line.category or "",
                piecesPerBox=line.piecesPerBox or 1,
                qty=line.qty,
            ))
            if is_non_product_row(stock):
                continue
            line.name = (stock.name or "")[:120]
            line.code = (stock.code or "")[:80]
            line.company = (stock.company or "")[:80]
            line.size = stock.size or ""
            line.unit = stock.unit or "box"
            line.category = stock.category or ""
            line.piecesPerBox = int(stock.piecesPerBox or 1)
            line.qty = float(stock.qty or line.qty)
            line.rate = max(0.0, float(line.rate or 0))
            if not line.name or line.qty <= 0:
                continue
            kept.append(line)
            stock_rows.append(stock)
        result.lines = kept[:200]
        supplier = (result.supplierName or "").strip()
        if not supplier or (shop and same_party(supplier, shop)):
            supplier = supplier_from_rows("", stock_rows[:200])
        result.supplierName = (supplier or "")[:80]
        result.supplierBillNo = (result.supplierBillNo or "").strip()[:40]
        result.vehicleNo = normalize_vehicle_no(result.vehicleNo or "")
        logger.info("Purchase extraction complete: %d lines", len(result.lines))
        return result


class NluService:
    @staticmethod
    async def parse_command(transcript: str) -> NluResult:
        prompt = PromptBuilder.build(settings.prompt_nlu, {"transcript": transcript})
        user_text = PromptBuilder.user_message(settings.prompt_nlu, {"transcript": transcript})
        return await LLMClient.generate_structured(
            prompt=prompt,
            schema_class=NluResult,
            input_text=user_text or transcript,
        )


class ChatService:
    def __init__(self, retrieval_service: RetrievalService):
        self.retrieval_service = retrieval_service

    @staticmethod
    def system_prompt(shop_data: str = "") -> str:
        return PromptBuilder.build(settings.prompt_chat, {"shop_data": shop_data})

    async def chat(self, messages: List[ChatMessage]) -> Tuple[str, int]:
        logger.info("Processing chat request")

        last_user_msg = next((m.content for m in reversed(messages) if m.role == "user"), "")

        context_chunks = []
        if last_user_msg:
            context_chunks = await self.retrieval_service.search(last_user_msg)

        context_dict = {}
        if context_chunks:
            context_dict["Knowledge Base"] = "\n\n".join(context_chunks)

        system_prompt = PromptBuilder.build(settings.prompt_chat, context_dict)
        api_messages = [{"role": m.role, "content": m.content} for m in messages]
        response_text = await LLMClient.generate_chat(system_prompt, api_messages)
        return response_text, len(context_chunks)
