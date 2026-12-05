// Core business math: GST, sq-ft calculator (area or L×W, box+pieces),
// money-in-words, formatting, and per-item amount (boxes + loose pieces).
import { linePriceQty, normalizeUnitCode } from "./uom";

export const GST_DEFAULT = 18;
export const GST_SLABS = [0, 5, 12, 18, 28, 40];
/** Matches Postgres numeric(12, 2). */
export const MAX_MONEY = 9999999999.99;

export function money(n) {
  const v = Number(n) || 0;
  return "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}
export function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

// Amount for a line item.
// Tiles (unit=box or missing): qty = boxes, pieces = loose pcs, rate = per box.
// Sanitary (unit=piece): qty = pieces, rate = per piece (pieces field ignored).
export function itemAmount(it, product) {
  const rate = Number(it.rate) || 0;
  const qty = Number(it.qty) || 0;
  const lineUnit = it.unit == null || it.unit === "" ? "box" : normalizeUnitCode(it.unit, "box");
  if (lineUnit === "box") {
    const ppb = Number(it.piecesPerBox) || 1;
    const pieces = Number(it.pieces) || 0;
    const piecePrice = ppb ? rate / ppb : rate;
    return round2(qty * rate + pieces * piecePrice);
  }
  return round2(linePriceQty(it, product) * rate);
}

/** Effective priced-unit qty for a line (boxes + loose / ppb, or converted). */
export function lineUnits(it, product) {
  const qty = Number(it.qty) || 0;
  const lineUnit = it.unit == null || it.unit === "" ? "box" : normalizeUnitCode(it.unit, "box");
  if (lineUnit === "box") {
    const ppb = Number(it.piecesPerBox) || 1;
    const pieces = Number(it.pieces) || 0;
    return qty + (ppb ? pieces / ppb : 0);
  }
  return linePriceQty(it, product);
}

/** Back-calculate per-box / per-piece rate from a target line amount. */
export function rateFromAmount(it, amount) {
  const units = lineUnits(it);
  if (units <= 0) return 0;
  return round2((Number(amount) || 0) / units);
}

// Breakdown a (possibly fractional) box quantity into whole boxes + loose pieces.
export function piecesBreakdown(qtyBoxes, piecesPerBox) {
  const ppb = Number(piecesPerBox) || 1;
  const totalPieces = Math.round((Number(qtyBoxes) || 0) * ppb);
  const boxes = Math.floor(totalPieces / ppb);
  const loose = totalPieces - boxes * ppb;
  return { totalPieces, boxes, loose, ppb };
}

export function numberToWordsINR(amount) {
  const num = Math.floor(Number(amount) || 0);
  if (num === 0) return "Zero Rupees Only";
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n) => (n < 20 ? a[n] : b[Math.floor(n / 10)] + (n % 10 ? " " + a[n % 10] : ""));
  const three = (n) => { const h = Math.floor(n / 100); const r = n % 100; return (h ? a[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : ""); };
  let n = num, w = "";
  const cr = Math.floor(n / 10000000); n %= 10000000;
  const la = Math.floor(n / 100000); n %= 100000;
  const th = Math.floor(n / 1000); n %= 1000;
  if (cr) w += three(cr) + " Crore ";
  if (la) w += two(la) + " Lakh ";
  if (th) w += two(th) + " Thousand ";
  if (n) w += three(n) + " ";
  return w.trim() + " Rupees Only";
}

// Sq-ft calculator: accepts a direct area OR length×width; returns tiles, boxes + loose pieces, price.
export function sqftCalc({ roomArea, roomLengthFt, roomWidthFt, tileLenInch, tileWidInch, piecesPerBox, ratePerBox, wastagePct = 5 }) {
  const area = roomArea && Number(roomArea) > 0 ? Number(roomArea) : (Number(roomLengthFt) || 0) * (Number(roomWidthFt) || 0);
  const tileArea = ((Number(tileLenInch) || 0) / 12) * ((Number(tileWidInch) || 0) / 12);
  if (!area || !tileArea) return { roomArea: round2(area || 0), tileArea: round2(tileArea || 0), tilesNeeded: 0, boxesNeeded: 0, loosePieces: 0, ppb: Number(piecesPerBox) || 1, price: 0 };
  const withW = area * (1 + (Number(wastagePct) || 0) / 100);
  const tilesNeeded = Math.ceil(withW / tileArea);
  const ppb = Number(piecesPerBox) || 1;
  const boxesNeeded = Math.floor(tilesNeeded / ppb);
  const loosePieces = tilesNeeded - boxesNeeded * ppb;
  const piecePrice = ratePerBox && ppb ? Number(ratePerBox) / ppb : 0;
  const price = round2(boxesNeeded * (Number(ratePerBox) || 0) + loosePieces * piecePrice);
  return { roomArea: round2(area), tileArea: round2(tileArea), tilesNeeded, boxesNeeded, loosePieces, ppb, price };
}

export function genInvoiceNo(seq, gstEnabled, prefix) {
  const yr = new Date().getFullYear();
  const nn = String(seq).padStart(4, "0");
  const p = prefix || (gstEnabled ? "GST" : "INV");
  return `${p}${yr}${nn}`;
}

/** Labeled extras (loading, transport). Zero amounts dropped. Added after GST. */
export function normalizeCharges(raw) {
  const rows = Array.isArray(raw) ? raw.slice(0, 12) : [];
  const out = [];
  for (const row of rows) {
    const amount = round2(Number(row?.amount) || 0);
    if (amount <= 0) continue;
    const label = String(row?.label || "").trim().slice(0, 40) || "Charge";
    out.push({ label, amount });
  }
  return out;
}

const MAX_ROUND_OFF = 999.99;

/** Nearest rupee, half up. 100.50 → 101, 100.40 → 100. */
export function nearestRupee(n) {
  const v = round2(n);
  return Math.sign(v) * Math.round(Math.abs(v));
}

/** Paise adjustment that lands on a whole rupee. Empty input means this value. */
export function autoRoundOff(before) {
  const base = round2(before);
  return round2(nearestRupee(base) - base);
}

export function resolveRoundOff(before, raw) {
  const base = round2(before);
  if (raw == null || raw === "" || raw === "-" || raw === "." || raw === "-.") return autoRoundOff(base);
  const n = Number(raw);
  if (!Number.isFinite(n)) return autoRoundOff(base);
  const whole = nearestRupee(base + n);
  const off = round2(whole - base);
  return Math.max(-MAX_ROUND_OFF, Math.min(MAX_ROUND_OFF, off));
}

export function computeBillTotals(draft) {
  const items = draft.items || [];
  const subtotal = round2(items.reduce((s, it) => s + itemAmount(it), 0));
  let discountOff = 0;
  if (draft.discount && Number(draft.discount.value) > 0) {
    if (draft.discount.type === "percent") {
      const pct = Math.min(100, Math.max(0, Number(draft.discount.value) || 0));
      discountOff = round2(subtotal * (pct / 100));
    } else {
      discountOff = round2(Number(draft.discount.value));
    }
  }
  const taxable = round2(Math.max(0, subtotal - discountOff));
  const gstRate = draft.gstEnabled ? (Number(draft.gstRate) || GST_DEFAULT) : 0;
  const gstAmount = round2(taxable * (gstRate / 100));
  const charges = normalizeCharges(draft.charges);
  const chargesTotal = round2(charges.reduce((s, c) => s + c.amount, 0));
  const beforeRound = round2(taxable + gstAmount + chargesTotal);
  const roundOff = draft.exactTotal ? 0 : resolveRoundOff(beforeRound, draft.roundOff);
  const grandTotal = round2(beforeRound + roundOff);
  const payments = draft.payments || [];
  const amountPaid = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const amountPending = round2(Math.max(0, grandTotal - amountPaid));
  let paymentStatus = "paid";
  if (amountPending > 0.5 && amountPaid > 0.5) paymentStatus = "partial";
  else if (amountPending > 0.5) paymentStatus = "pending";
  return { subtotal, discountOff, taxable, gstRate, gstAmount, charges, chargesTotal, beforeRound, roundOff, grandTotal, amountPaid, amountPending, paymentStatus };
}

/** @returns {string|null} Hindi error message when totals exceed DB limit */
export function billLimitError(totals, items = []) {
  const over = (n, label) => {
    const v = round2(n);
    if (Math.abs(v) > MAX_MONEY) {
      return `${label} bahut bada hai (max ~₹999 crore). Rate ya qty check karein.`;
    }
    return null;
  };
  for (const it of items) {
    const err = over(itemAmount(it), it.name || "Item");
    if (err) return err;
    const rateErr = over(Number(it.rate) || 0, `${it.name || "Item"} rate`);
    if (rateErr) return rateErr;
  }
  return over(totals?.grandTotal, "Bill total")
    || over(totals?.subtotal, "Subtotal")
    || null;
}

export function todayISO() { return new Date().toISOString(); }
export function fmtDate(iso) { try { return new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }); } catch { return iso; } }
/** Local time for day-book rows, e.g. "08:42 pm". */
export function fmtTime(iso) {
  try {
    if (!iso) return "-";
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
  } catch {
    return "-";
  }
}
