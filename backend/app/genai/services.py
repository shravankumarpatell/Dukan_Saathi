from typing import List, Tuple
"""GenAI business services — extraction, NLU, and chat. Prompts live in YAML."""

from app.common.errors import ValidationError
from app.genai.logger import logger
from app.genai.llm import LLMClient
from app.genai.schemas import PurchaseExtractResult, StockExtractResult, NluResult, ChatMessage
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
    normalize_row,
    sheet_user_text,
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
    async def extract_stock(image_base64: str, mime_type: str = "") -> StockExtractResult:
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
        logger.info("Stock-sheet extraction complete: %d products", len(result.rows))
        return result

    @staticmethod
    async def extract_purchase(image_base64: str, mime_type: str = "") -> PurchaseExtractResult:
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
        prompt = (
            "You read one supplier invoice for an Indian shop.\n"
            "Return only what is printed. Do not invent rows.\n"
            "supplierName is the seller. supplierBillNo is their invoice number.\n"
            "Each line is name, qty, and rate per unit.\n"
            "If GST is a separate percent on the invoice, set gstRate to that percent "
            "and keep rates before GST. If GST is not shown separately, gstRate is 0 "
            "and the line rates are the printed amounts.\n"
            "Skip totals, tax rows, and round-off rows."
        )
        result = await LLMClient.generate_structured(
            prompt=prompt,
            schema_class=PurchaseExtractResult,
            input_text=sheet_user_text(pdf_text) if pdf_text else "Read the attached invoice.",
            image_base64=image_base64,
            image_mime=mime,
        )
        kept = []
        for line in result.lines:
            name = (line.name or "").strip()
            if not name or line.qty <= 0:
                continue
            line.name = name[:120]
            line.rate = max(0.0, float(line.rate or 0))
            kept.append(line)
        result.lines = kept[:40]
        result.supplierName = (result.supplierName or "").strip()[:80]
        result.supplierBillNo = (result.supplierBillNo or "").strip()[:40]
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
