from pydantic import BaseModel, ConfigDict, Field
from typing import List, Optional


class StockExtractRow(BaseModel):
    """One product line from a supplier stock sheet."""

    model_config = ConfigDict(extra="ignore")

    name: str = Field(default="", description="Product name as written on the sheet")
    code: str = Field(default="", description="Product code or SKU if visible")
    company: str = Field(default="", description="Brand or company if visible")
    size: str = Field(default="", description="Tile size from the allowed list, or empty when the SKU has no size")
    unit: str = Field(
        default="box",
        description="Stock qty unit from the sheet: box, piece, sqft, sqm, mtr, ft, kg, bag, pack, set, …",
    )
    category: str = Field(
        default="",
        description="Catalog category if obvious (tiles, sanitaryware, plumbing_construction, tile_installation, …)",
    )
    piecesPerBox: int = Field(default=1, description="Pieces in one box; 1 when not a boxed tile")
    qty: float = Field(default=0, description="Quantity in this row's unit as printed — never convert to sq.ft")
    lowConfidence: bool = Field(default=False, description="True if the row is blurry or uncertain")


class StockExtractResult(BaseModel):
    model_config = ConfigDict(extra="ignore")
    supplierLabeled: bool = Field(
        default=False,
        description="True only when a Supplier, From, Consignor, or Seller label is printed. To, Buyer, Bill to, and Consignee do not count.",
    )
    supplierName: str = Field(
        default="",
        description="The party next to that supplier label. Empty when supplierLabeled is false. Never the buyer.",
    )
    challanLabeled: bool = Field(
        default=False,
        description="True only when the number is printed next to a Challan, Challan No, or Delivery Challan label.",
    )
    challanNo: str = Field(
        default="",
        description="The number next to the Challan label. Empty when challanLabeled is false. Never an invoice, bill, order, GST, or phone number.",
    )
    vehicleNo: str = Field(
        default="",
        description="Vehicle number as letters and digits only, no spaces or hyphens, like RJ19GE8363. Empty when none is printed.",
    )
    rows: List[StockExtractRow] = Field(default_factory=list, description="Extracted product lines")


class PurchaseExtractLine(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(default="", description="Design or product name printed on that line")
    code: str = Field(default="", description="Product code or SKU if visible")
    company: str = Field(default="", description="Brand or company. Copy the letterhead brand onto every row when the table has no company column")
    size: str = Field(default="", description="Tile size such as 2x2 ft, or empty for sanitary")
    unit: str = Field(default="box", description="box, piece, sqft, sqm, mtr, ft, kg, bag, pack, set")
    category: str = Field(default="", description="tiles, sanitaryware, plumbing_construction, tile_installation, or empty")
    piecesPerBox: int = Field(default=1, description="Tiles in one box; 1 for a single piece")
    qty: float = Field(default=0, description="Quantity printed on that line, in the printed unit")
    rate: float = Field(default=0, description="Rate per unit, before GST when GST is shown separately")


class PurchaseExtractResult(BaseModel):
    """Draft only. The shopkeeper checks the numbers before any money is saved."""

    model_config = ConfigDict(extra="ignore")
    supplierName: str = Field(default="", description="Seller name. Empty when the only party is the buyer shop")
    supplierBillNo: str = Field(default="", description="Supplier's own invoice or bill number, not a challan")
    vehicleNo: str = Field(default="", description="Vehicle number as letters and digits only, like RJ19GE8363")
    gstRate: float = Field(default=0, description="GST percent if printed separately, else 0")
    lines: List[PurchaseExtractLine] = Field(default_factory=list)


class NluEntities(BaseModel):
    model_config = ConfigDict(extra="ignore")
    product: Optional[str] = Field(default=None)
    qty: Optional[float] = Field(default=None)
    customer: Optional[str] = Field(default=None)
    amount: Optional[float] = Field(default=None)
    mode: Optional[str] = Field(default=None, description="cash, online, or pending")


class NluResult(BaseModel):
    model_config = ConfigDict(extra="ignore")
    intent: str = Field(
        default="unknown",
        description="sale, return, payment, stock_query, udhari_query, buyers_query, topseller_query, or unknown",
    )
    language: str = Field(default="en", description="hi or en")
    entities: NluEntities = Field(default_factory=NluEntities)


class ExtractRequest(BaseModel):
    image_base64: str = ""
    mime_type: str = ""
    base64: str = ""
    mimeType: str = ""

    def resolved_base64(self) -> str:
        return self.image_base64 or self.base64

    def resolved_mime(self) -> str:
        return self.mime_type or self.mimeType


class ExtractResponse(BaseModel):
    status: str
    data: dict
    fallback_used: bool = False


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage] = Field(..., min_length=1)
    systemContext: str = ""


class NluRequest(BaseModel):
    transcript: str = Field(..., min_length=1)


class ChatResponse(BaseModel):
    response: str
    retrieved_context_chunks: int
