"""Purchase bills — money paid to a supplier.

Stock moves only when this bill is the stock entry: no dispatch is ticked and
stock rows are sent. A ticked dispatch means the stock is already in, so the
bill only records money.
"""

import base64
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.common.calc import (
    compute_bill_totals,
    gen_invoice_no,
    validate_bill_limits,
    validate_payment_split,
)
from app.common.errors import NotFoundError, ValidationError
from app.db import get_session
from app.dependencies import AuthenticatedUser, get_current_user
from app.invoices.models import InvoiceResponse
from app.orm import (
    Dispatch,
    Invoice,
    InvoiceItem,
    Payment,
    PurchaseDispatch,
    PurchaseDocument,
    Shop,
)
from app.persist import invoice_response, load_invoice, new_share_token, shop_uuid
from app.products.models import BulkProductRow, DispatchMeta
from app.products.router import receive_stock_batch
from app.shops.router import _get_or_create_shop

router = APIRouter(prefix="/purchases", tags=["purchases"])


class PurchaseLine(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    qty: float = Field(..., gt=0)
    rate: float = Field(..., ge=0)


class PurchasePay(BaseModel):
    mode: str = Field(..., pattern="^(cash|online)$")
    amount: float = Field(..., ge=0)


class PurchaseDocumentInput(BaseModel):
    filename: str = Field(default="bill", max_length=120)
    mimeType: str = Field(..., max_length=80)
    base64: str


class CreatePurchaseRequest(BaseModel):
    supplierName: str = Field(..., min_length=1, max_length=80)
    supplierBillNo: str = Field(default="", max_length=40)
    gstEnabled: bool = False
    gstRate: float = Field(default=0, ge=0)
    items: List[PurchaseLine] = Field(..., min_length=1, max_length=200)
    payments: List[PurchasePay] = Field(default_factory=list)
    dispatchIds: List[str] = Field(default_factory=list)
    stockRows: List[BulkProductRow] = Field(default_factory=list, max_length=200)
    vehicleNo: str = Field(default="", max_length=32)
    document: Optional[PurchaseDocumentInput] = None


_FILE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
}
_MAX_FILE_BYTES = 6 * 1024 * 1024


def _stored_document(doc: Optional[PurchaseDocumentInput]):
    if doc is None:
        return None
    mime = (doc.mimeType or "").split(";")[0].strip().lower()
    if mime not in _FILE_TYPES:
        raise ValidationError("Bill file JPG, PNG, WEBP ya PDF honi chahiye.")
    try:
        raw = base64.b64decode(doc.base64, validate=True)
    except Exception:
        raise ValidationError("Bill file padh nahi aayi.")
    if not raw or len(raw) > _MAX_FILE_BYTES:
        raise ValidationError("Bill file 6 MB se chhoti rakhein.")
    name = Path(doc.filename or "bill").name.strip() or "bill"
    return mime, name[:120], raw


class DispatchLinkResponse(BaseModel):
    invoiceId: str
    invoiceNo: str = ""


class DispatchResponse(BaseModel):
    id: str
    supplierName: str = ""
    challanNo: str = ""
    vehicleNo: str = ""
    date: str = ""
    lineCount: int = 0
    qtyTotal: float = 0
    productNames: List[str] = Field(default_factory=list)
    links: List[DispatchLinkResponse] = Field(default_factory=list)


def _dispatch_response(row: Dispatch) -> DispatchResponse:
    lines = sorted(row.lines or [], key=lambda line: line.line_no or 0)
    names = []
    qty = 0.0
    for line in lines:
        qty += float(line.qty or 0)
        if line.name and line.name not in names and len(names) < 3:
            names.append(line.name)
    links = []
    for link in row.links or []:
        inv = link.invoice
        if inv is None:
            continue
        links.append(DispatchLinkResponse(invoiceId=str(inv.id), invoiceNo=inv.invoice_no or ""))
    when = row.date.isoformat() if row.date is not None else ""
    return DispatchResponse(
        id=str(row.id),
        supplierName=row.supplier_name or "",
        challanNo=row.challan_no or "",
        vehicleNo=row.vehicle_no or "",
        date=when,
        lineCount=len(lines),
        qtyTotal=round(qty, 4),
        productNames=names,
        links=links,
    )


def _dispatch_ids(raw_ids: List[str]) -> List[uuid.UUID]:
    chosen = []
    seen = set()
    for raw in raw_ids:
        text = str(raw or "").strip()
        if not text or text in seen:
            continue
        seen.add(text)
        try:
            chosen.append(uuid.UUID(text))
        except ValueError:
            raise ValidationError("Dispatch nahi mila.")
    return chosen


@router.get("/dispatches", response_model=List[DispatchResponse])
async def list_dispatches(
    user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Dispatches this shop can attach to a purchase bill. Stock is not read from the bill."""
    shop_id = shop_uuid(user.uid)
    rows = (
        await session.execute(
            select(Dispatch)
            .where(Dispatch.shop_id == shop_id)
            .options(
                selectinload(Dispatch.lines),
                selectinload(Dispatch.links).selectinload(PurchaseDispatch.invoice),
            )
            .order_by(Dispatch.date.desc())
        )
    ).scalars().unique().all()
    return [_dispatch_response(row) for row in rows]


class DispatchLineDetail(BaseModel):
    name: str = ""
    size: str = ""
    unit: str = ""
    qty: float = 0


class PurchaseDispatchDetail(BaseModel):
    id: str
    supplierName: str = ""
    challanNo: str = ""
    vehicleNo: str = ""
    date: str = ""
    lines: List[DispatchLineDetail] = Field(default_factory=list)


class PurchaseDetailResponse(BaseModel):
    id: str
    documentName: str = ""
    mimeType: str = ""
    dispatches: List[PurchaseDispatchDetail] = Field(default_factory=list)


def _detail_dispatch(row: Dispatch) -> PurchaseDispatchDetail:
    lines = sorted(row.lines or [], key=lambda line: line.line_no or 0)
    when = row.date.isoformat() if row.date is not None else ""
    return PurchaseDispatchDetail(
        id=str(row.id),
        supplierName=row.supplier_name or "",
        challanNo=row.challan_no or "",
        vehicleNo=row.vehicle_no or "",
        date=when,
        lines=[
            DispatchLineDetail(
                name=line.name or "",
                size=line.size or "",
                unit=line.unit or "",
                qty=round(float(line.qty or 0), 4),
            )
            for line in lines
        ],
    )


@router.get("/{invoice_id}/file")
async def purchase_file(
    invoice_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """The saved supplier bill. Loaded only when that bill is opened."""
    shop_id = shop_uuid(user.uid)
    try:
        parsed = uuid.UUID(invoice_id)
    except ValueError:
        raise NotFoundError("Purchase", invoice_id)
    doc = (
        await session.execute(
            select(PurchaseDocument).where(
                PurchaseDocument.shop_id == shop_id,
                PurchaseDocument.invoice_id == parsed,
            )
        )
    ).scalar_one_or_none()
    if doc is None:
        raise NotFoundError("Purchase file", invoice_id)
    filename = (doc.filename or "bill").replace('"', "")
    return Response(
        content=bytes(doc.content),
        media_type=doc.mime_type or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/{invoice_id}", response_model=PurchaseDetailResponse)
async def purchase_detail(
    invoice_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Linked stock and whether a bill file was saved. Money stays on the invoice."""
    shop_id = shop_uuid(user.uid)
    try:
        parsed = uuid.UUID(invoice_id)
    except ValueError:
        raise NotFoundError("Purchase", invoice_id)
    inv = (
        await session.execute(
            select(Invoice).where(Invoice.shop_id == shop_id, Invoice.id == parsed, Invoice.type == "purchase")
        )
    ).scalar_one_or_none()
    if inv is None:
        raise NotFoundError("Purchase", invoice_id)
    doc = (
        await session.execute(
            select(PurchaseDocument.filename, PurchaseDocument.mime_type).where(
                PurchaseDocument.invoice_id == inv.id
            )
        )
    ).one_or_none()
    rows = (
        await session.execute(
            select(Dispatch)
            .join(PurchaseDispatch, PurchaseDispatch.dispatch_id == Dispatch.id)
            .where(PurchaseDispatch.invoice_id == inv.id, Dispatch.shop_id == shop_id)
            .options(selectinload(Dispatch.lines))
            .order_by(Dispatch.date.desc())
        )
    ).scalars().unique().all()
    return PurchaseDetailResponse(
        id=str(inv.id),
        documentName=doc[0] if doc else "",
        mimeType=doc[1] if doc else "",
        dispatches=[_detail_dispatch(row) for row in rows],
    )


@router.post("", response_model=InvoiceResponse, status_code=201)
async def create_purchase(
    body: CreatePurchaseRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Record a supplier invoice. Cash and online reduce the drawer.

    A ticked dispatch is only linked. Stock rows are added once, in this same
    transaction, when no dispatch is ticked.
    """
    supplier = body.supplierName.strip()
    if not supplier:
        raise ValidationError("Supplier ka naam likhein.")
    lines = [it for it in body.items if it.name.strip() and it.qty > 0]
    if not lines:
        raise ValidationError("Kam se kam ek item likhein.")

    shop = await _get_or_create_shop(session, user)
    shop = (
        await session.execute(select(Shop).where(Shop.id == shop.id).with_for_update())
    ).scalar_one()

    enriched = [
        {
            "name": it.name.strip(),
            "qty": it.qty,
            "rate": it.rate,
            "unit": "piece",
            "pieces": 0,
            "piecesPerBox": 1,
        }
        for it in lines
    ]
    payments = [p.model_dump() for p in body.payments if p.amount > 0]
    draft = {
        "items": enriched,
        "gstEnabled": body.gstEnabled,
        "gstRate": body.gstRate,
        "payments": payments,
        "exactTotal": True,
    }
    totals = compute_bill_totals(draft)
    validate_bill_limits(totals, enriched)
    validate_payment_split(totals["grandTotal"], payments)

    stored_file = _stored_document(body.document)
    dispatch_ids = _dispatch_ids(body.dispatchIds)
    if dispatch_ids:
        found = (
            await session.execute(
                select(Dispatch.id).where(
                    Dispatch.id.in_(dispatch_ids),
                    Dispatch.shop_id == shop.id,
                )
            )
        ).scalars().all()
        if len(set(found)) != len(dispatch_ids):
            raise ValidationError("Dispatch nahi mila.")

    stock_rows = [] if dispatch_ids else [
        row for row in body.stockRows if (row.name or "").strip() and (row.qty or 0) > 0
    ]
    if stock_rows:
        created, _received = await receive_stock_batch(
            session,
            shop,
            stock_rows,
            DispatchMeta(
                supplierName=supplier,
                challanNo=body.supplierBillNo.strip(),
                vehicleNo=body.vehicleNo,
            ),
        )
        if created is not None:
            dispatch_ids = [created.id]

    seq = shop.invoice_seq or 1
    shop.invoice_seq = seq + 1
    invoice_no = gen_invoice_no(seq, False, "PUR")
    now = datetime.now(timezone.utc)
    supplier_bill = body.supplierBillNo.strip()

    inv = Invoice(
        shop_id=shop.id,
        invoice_no=invoice_no,
        date=now,
        type="purchase",
        customer_name=supplier,
        customer_phone="",
        site_note=supplier_bill,
        gst_enabled=body.gstEnabled,
        gst_rate=totals["gstRate"],
        subtotal=totals["subtotal"],
        discount_off=0,
        gst_amount=totals["gstAmount"],
        extra_charges=[],
        round_off=totals["roundOff"],
        grand_total=totals["grandTotal"],
        amount_paid=totals["amountPaid"],
        amount_pending=totals["amountPending"],
        payment_status=totals["paymentStatus"],
        created_via="manual",
        share_token=new_share_token(),
    )
    for idx, item in enumerate(enriched):
        inv.items.append(
            InvoiceItem(
                shop_id=shop.id,
                line_no=idx,
                product_id=None,
                name=item["name"],
                qty=item["qty"],
                pieces=0,
                unit="piece",
                rate=item["rate"],
                pieces_per_box=1,
                product_unit="piece",
                pack_qty=1,
                price_qty=item["qty"],
            )
        )
    for pay in payments:
        inv.payments.append(
            Payment(
                shop_id=shop.id,
                mode=pay["mode"],
                amount=pay["amount"],
                date=now,
            )
        )
    session.add(inv)
    await session.flush()
    for dispatch_id in dispatch_ids:
        session.add(
            PurchaseDispatch(
                shop_id=shop.id,
                invoice_id=inv.id,
                dispatch_id=dispatch_id,
            )
        )
    if stored_file is not None:
        mime, name, raw = stored_file
        session.add(
            PurchaseDocument(
                shop_id=shop.id,
                invoice_id=inv.id,
                filename=name,
                mime_type=mime,
                byte_size=len(raw),
                content=raw,
            )
        )
    await session.flush()
    inv = await load_invoice(session, shop.id, inv.id)
    return invoice_response(inv)
