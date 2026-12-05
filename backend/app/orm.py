"""SQLAlchemy ORM models for DukanSaathi Postgres."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import Uuid

from app.common.uom import CATEGORY_CODES, UNIT_CODES

JsonList = JSON().with_variant(JSONB(), "postgresql")
_UNIT_IN = ", ".join(f"'{c}'" for c in UNIT_CODES)
_CAT_IN = ", ".join(f"'{c}'" for c in CATEGORY_CODES)


class Base(DeclarativeBase):
    pass


def _uuid_pk():
    return mapped_column(Uuid, primary_key=True, default=uuid.uuid4)


class Shop(Base):
    __tablename__ = "shops"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    name: Mapped[str] = mapped_column(Text, default="")
    owner_name: Mapped[str] = mapped_column(Text, default="")
    phone: Mapped[str] = mapped_column(Text, default="")
    address: Mapped[str] = mapped_column(Text, default="")
    gst_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    gstin: Mapped[str] = mapped_column(Text, default="")
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, default=False)
    invoice_seq: Mapped[int] = mapped_column(Integer, default=1)
    chat_privacy_mode: Mapped[str] = mapped_column(Text, default="strict")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    products: Mapped[list["Product"]] = relationship(back_populates="shop")
    customers: Mapped[list["Customer"]] = relationship(back_populates="shop")
    invoices: Mapped[list["Invoice"]] = relationship(back_populates="shop")
    dispatches: Mapped[list["Dispatch"]] = relationship(back_populates="shop")


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(f"unit IN ({_UNIT_IN})", name="products_unit_check"),
        CheckConstraint(f"category IN ({_CAT_IN})", name="products_category_check"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    code: Mapped[str] = mapped_column(Text, default="")
    company: Mapped[str] = mapped_column(Text, default="")
    size: Mapped[str] = mapped_column(Text, default="")
    unit: Mapped[str] = mapped_column(Text, default="box")
    category: Mapped[str] = mapped_column(Text, default="tiles")
    allowed_units: Mapped[list] = mapped_column(JsonList, default=list)
    pieces_per_box: Mapped[int] = mapped_column(Integer, default=1)
    pack_qty: Mapped[float] = mapped_column(Numeric(12, 4), default=1)
    sell_price: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    stock_qty: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=10)

    shop: Mapped[Shop] = relationship(back_populates="products")


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        Index("customers_shop_name_lower", "shop_id", text("lower(name)"), unique=True),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    phone: Mapped[str] = mapped_column(Text, default="")
    is_contractor: Mapped[bool] = mapped_column(Boolean, default=False)
    site_note: Mapped[str] = mapped_column(Text, default="")
    total_pending: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    store_credit: Mapped[float] = mapped_column(Numeric(12, 2), default=0)

    shop: Mapped[Shop] = relationship(back_populates="customers")


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        UniqueConstraint("shop_id", "invoice_no", name="invoices_shop_invoice_no_key"),
        CheckConstraint("type IN ('sale', 'purchase', 'return')", name="invoices_type_check"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    invoice_no: Mapped[str] = mapped_column(Text)
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    type: Mapped[str] = mapped_column(Text)
    customer_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True
    )
    customer_name: Mapped[str] = mapped_column(Text, default="")
    customer_phone: Mapped[str] = mapped_column(Text, default="")
    is_contractor: Mapped[bool] = mapped_column(Boolean, default=False)
    site_note: Mapped[str] = mapped_column(Text, default="")
    vehicle_no: Mapped[str] = mapped_column(Text, default="")
    discount_type: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    discount_value: Mapped[Optional[float]] = mapped_column(Numeric(12, 2), nullable=True)
    gst_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    gst_rate: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    subtotal: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    discount_off: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    gst_amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    extra_charges: Mapped[list] = mapped_column(JsonList, default=list)
    round_off: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    grand_total: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    amount_paid: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    amount_pending: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    payment_status: Mapped[str] = mapped_column(Text, default="")
    created_via: Mapped[str] = mapped_column(Text, default="manual")
    settlement: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    settlement_cash: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    settlement_udhari: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    settlement_store_credit: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    settlement_converted_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    settlement_converted_amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    settlement_converted_to: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    original_invoice_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True
    )
    original_invoice_no: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    refund_total: Mapped[Optional[float]] = mapped_column(Numeric(12, 2), nullable=True)
    # Unguessable id for the public invoice page. The PDF is rebuilt on open, not stored.
    share_token: Mapped[Optional[str]] = mapped_column(Text, unique=True, nullable=True)

    shop: Mapped[Shop] = relationship(back_populates="invoices")
    items: Mapped[list["InvoiceItem"]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="InvoiceItem.line_no",
    )
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
    allocations: Mapped[list["ReturnAllocation"]] = relationship(
        back_populates="return_invoice",
        cascade="all, delete-orphan",
        foreign_keys="ReturnAllocation.return_invoice_id",
    )


class InvoiceItem(Base):
    __tablename__ = "invoice_items"

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    invoice_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="CASCADE")
    )
    line_no: Mapped[int] = mapped_column(Integer, default=0)
    product_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("products.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(Text, default="")
    qty: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    pieces: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    unit: Mapped[str] = mapped_column(Text, default="box")
    rate: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    pieces_per_box: Mapped[int] = mapped_column(Integer, default=1)
    size: Mapped[str] = mapped_column(Text, default="")
    product_unit: Mapped[str] = mapped_column(Text, default="box")
    pack_qty: Mapped[float] = mapped_column(Numeric(12, 4), default=1)
    price_qty: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    lot_no: Mapped[str] = mapped_column(Text, default="")
    measure_unit: Mapped[str] = mapped_column(Text, default="ft")
    area_unit: Mapped[str] = mapped_column(Text, default="sqft")
    measurements: Mapped[list] = mapped_column(JsonList, default=list)

    invoice: Mapped[Invoice] = relationship(back_populates="items")


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint(
            "mode IN ('cash', 'online', 'credit', 'return_adjust')",
            name="payments_mode_check",
        ),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    invoice_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="CASCADE")
    )
    mode: Mapped[str] = mapped_column(Text)
    amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    return_invoice_no: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    invoice: Mapped[Invoice] = relationship(back_populates="payments")


class ReturnAllocation(Base):
    __tablename__ = "return_allocations"

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    return_invoice_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="CASCADE")
    )
    sale_invoice_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True
    )
    sale_invoice_no: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)

    return_invoice: Mapped[Invoice] = relationship(
        back_populates="allocations",
        foreign_keys=[return_invoice_id],
    )


class StockLedger(Base):
    __tablename__ = "stock_ledger"

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    product_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("products.id"))
    change: Mapped[float] = mapped_column(Numeric(12, 4))
    reason: Mapped[str] = mapped_column(Text)
    invoice_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True
    )
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Dispatch(Base):
    """One Add Stock batch: the truck paper that actually increased stock."""

    __tablename__ = "dispatches"
    __table_args__ = (
        Index("dispatches_shop_date_idx", "shop_id", "date"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    supplier_name: Mapped[str] = mapped_column(Text, default="")
    challan_no: Mapped[str] = mapped_column(Text, default="")
    vehicle_no: Mapped[str] = mapped_column(Text, default="")
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    shop: Mapped[Shop] = relationship(back_populates="dispatches")
    lines: Mapped[list["DispatchLine"]] = relationship(
        back_populates="dispatch",
        cascade="all, delete-orphan",
        order_by="DispatchLine.line_no",
    )
    links: Mapped[list["PurchaseDispatch"]] = relationship(
        back_populates="dispatch",
        cascade="all, delete-orphan",
    )


class DispatchLine(Base):
    __tablename__ = "dispatch_lines"

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    dispatch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("dispatches.id", ondelete="CASCADE")
    )
    product_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("products.id", ondelete="SET NULL"), nullable=True
    )
    line_no: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(Text, default="")
    size: Mapped[str] = mapped_column(Text, default="")
    unit: Mapped[str] = mapped_column(Text, default="box")
    qty: Mapped[float] = mapped_column(Numeric(12, 4), default=0)

    dispatch: Mapped[Dispatch] = relationship(back_populates="lines")


class PurchaseDispatch(Base):
    """A purchase bill can cover many dispatches, and one dispatch can sit on many bills."""

    __tablename__ = "purchase_dispatches"
    __table_args__ = (
        UniqueConstraint("invoice_id", "dispatch_id", name="purchase_dispatches_pair_key"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    invoice_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="CASCADE")
    )
    dispatch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("dispatches.id", ondelete="CASCADE")
    )

    invoice: Mapped[Invoice] = relationship()
    dispatch: Mapped[Dispatch] = relationship(back_populates="links")


class PurchaseDocument(Base):
    """The supplier's bill file. Kept off the invoice row so lists stay small."""

    __tablename__ = "purchase_documents"
    __table_args__ = (
        UniqueConstraint("invoice_id", name="purchase_documents_invoice_key"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    invoice_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("invoices.id", ondelete="CASCADE")
    )
    filename: Mapped[str] = mapped_column(Text, default="bill")
    mime_type: Mapped[str] = mapped_column(Text, default="application/pdf")
    byte_size: Mapped[int] = mapped_column(Integer, default=0)
    content: Mapped[bytes] = mapped_column(LargeBinary)


class Expense(Base):
    __tablename__ = "expenses"

    id: Mapped[uuid.UUID] = _uuid_pk()
    shop_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("shops.id", ondelete="CASCADE"))
    amount: Mapped[float] = mapped_column(Numeric(12, 2))
    note: Mapped[str] = mapped_column(Text, default="")
    mode: Mapped[str] = mapped_column(Text, default="cash")
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
