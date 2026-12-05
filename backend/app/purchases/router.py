"""Purchase bills — money paid to a supplier. Does not change stock."""

from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.calc import (
    compute_bill_totals,
    gen_invoice_no,
    validate_bill_limits,
    validate_payment_split,
)
from app.common.errors import ValidationError
from app.db import get_session
from app.dependencies import AuthenticatedUser, get_current_user
from app.invoices.models import InvoiceResponse
from app.orm import Invoice, InvoiceItem, Payment, Shop
from app.persist import invoice_response, load_invoice, new_share_token
from app.shops.router import _get_or_create_shop

router = APIRouter(prefix="/purchases", tags=["purchases"])


class PurchaseLine(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    qty: float = Field(..., gt=0)
    rate: float = Field(..., ge=0)


class PurchasePay(BaseModel):
    mode: str = Field(..., pattern="^(cash|online)$")
    amount: float = Field(..., ge=0)


class CreatePurchaseRequest(BaseModel):
    supplierName: str = Field(..., min_length=1, max_length=80)
    supplierBillNo: str = Field(default="", max_length=40)
    gstEnabled: bool = False
    gstRate: float = Field(default=0, ge=0)
    items: List[PurchaseLine] = Field(..., min_length=1, max_length=40)
    payments: List[PurchasePay] = Field(default_factory=list)


@router.post("", response_model=InvoiceResponse, status_code=201)
async def create_purchase(
    body: CreatePurchaseRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Record a supplier invoice. Cash and online reduce the drawer. Stock is unchanged."""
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
    inv = await load_invoice(session, shop.id, inv.id)
    return invoice_response(inv)
