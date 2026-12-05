import React, { useEffect, useRef, useState, useCallback } from "react";
import NumberInput from "@/components/NumberInput";
import Kbd from "@/components/Kbd";
import SqftDialog from "@/components/SqftDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVisibleOpen } from "@/context/PageKeepAliveContext";
import { itemAmount, money } from "@/lib/calc";
import {
  isBoxUnit, qtyFieldLabel, rateSuffix, productMetaLine, unitKindLabel, unitKindChipClass,
  stockAvailQty, clampSaleQtyFields, formatAvailLabel, lineSoldQty,
} from "@/lib/units";
import { usesPieceStock } from "@/lib/uom";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { useFormFlow } from "@/hooks/useFormFlow";
import { KEYS } from "@/lib/keymap";
import { toast } from "sonner";
import { Trash2, ShoppingCart, Calculator } from "lucide-react";

const NUM = "w-full min-h-[46px] rounded-dense border border-border bg-panel px-2 py-1 text-sm text-right tabular-nums outline-none focus:border-mint sm:min-h-0 sm:px-1.5";
// Phones: a 2-column grid of full-width fields. sm+: the compact inline widths.
const FLD = "w-full sm:w-[4.25rem]";
const FLD_RATE = "w-full sm:w-[5.25rem]";
const FLD_AMT = "w-full sm:w-[6.25rem]";

/** +/- buttons for touch screens only (hidden when a mouse is the primary pointer). */
function Stepper({ onStep, label, children }) {
  return (
    <div className="flex items-stretch gap-1">
      <button
        type="button"
        data-flow-skip
        tabIndex={-1}
        aria-label={`Decrease ${label}`}
        onClick={() => onStep(-1)}
        className="ds-press hidden w-10 shrink-0 items-center justify-center rounded-dense border border-border bg-canvas text-lg font-bold text-ink [@media(pointer:coarse)]:flex"
      >
        −
      </button>
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        data-flow-skip
        tabIndex={-1}
        aria-label={`Increase ${label}`}
        onClick={() => onStep(1)}
        className="ds-press hidden w-10 shrink-0 items-center justify-center rounded-dense border border-border bg-canvas text-lg font-bold text-ink [@media(pointer:coarse)]:flex"
      >
        +
      </button>
    </div>
  );
}

const CART_SCOPE = "modal:bill-cart";

/**
 * Floating editable cart for New Bill — line items live here, not on the page.
 * Esc closes; Alt+X deletes the focused row; Alt+Q opens sq-ft for a tile line;
 * ↑/↓ move between rows.
 */
export default function BillCartDialog({
  open,
  onClose,
  items,
  type,
  products = [],
  updItem,
  updItemQty,
  updItemAmount,
  delItem,
  onSave,
  onPreview,
  onRequestClear,
  limitStock = true,
  saving,
}) {
  const visible = useVisibleOpen(open);
  const itemsRef = useRef(null);
  const closeBtnRef = useRef(null);
  const [sqftFor, setSqftFor] = useState(null); // { index, item }
  const sqftOpen = !!sqftFor;
  const ignoreDismissRef = useRef(false);

  const focusedRow = () => {
    const row = document.activeElement?.dataset?.row;
    return row == null ? -1 : Number(row);
  };

  const openSqftForFocused = useCallback(() => {
    const i = focusedRow();
    if (i < 0) {
      toast.error("Pehle kisi line par jaayein");
      return;
    }
    const it = items[i];
    if (!it || !isBoxUnit(it)) {
      toast.error("Sq-ft sirf tiles (box) items ke liye");
      return;
    }
    setSqftFor({
      index: i,
      item: {
        name: it.name,
        piecesPerBox: Number(it.piecesPerBox) || 1,
        rate: Number(it.rate) || 0,
        size: it.size || "",
      },
    });
  }, [items]);

  const applySqft = useCallback((res) => {
    if (!sqftFor) return;
    const i = sqftFor.index;
    const it = items[i];
    if (!it) { setSqftFor(null); return; }

    const ppb = Number(it.piecesPerBox) || 1;
    let nextQty = String(res.boxesNeeded);
    let nextPcs = String(res.loosePieces);
    const wanted = (Number(res.boxesNeeded) || 0) * ppb + (Number(res.loosePieces) || 0);
    if (limitStock) {
      const p = products.find((x) => x.id === it.productId) || it;
      const reserved = items.reduce((s, x, idx) => (
        idx === i || x.productId !== it.productId ? s : s + lineSoldQty(x, p)
      ), 0);
      const availPU = Math.max(0, stockAvailQty(p) - reserved);
      const ppbStock = Number(p.piecesPerBox) || 1;
      const availPieces = usesPieceStock(p) ? availPU * ppbStock : availPU;
      const availLabel = formatAvailLabel(p, availPieces, it.unit);
      const product = { ...p, piecesPerBox: it.piecesPerBox };
      const afterBoxes = clampSaleQtyFields({
        product, qty: "0", pieces: "0", field: "qty", raw: nextQty, availPieces, lineUnit: "box", limitStock,
      });
      const afterPcs = clampSaleQtyFields({
        product, qty: afterBoxes.qty, pieces: "0", field: "pieces", raw: nextPcs, availPieces, lineUnit: "box", limitStock,
      });
      nextQty = afterPcs.qty;
      nextPcs = afterPcs.pieces;
      const got = (Number(nextQty) || 0) * ppb + (Number(nextPcs) || 0);
      if (got < wanted) toast.error(`Stock sirf ${availLabel} hai — sq-ft qty adjust hui`);
      else toast.success(`${nextQty} box + ${nextPcs || 0} pc (${res.tilesNeeded} tiles)`);
    } else {
      toast.success(`${nextQty} box + ${nextPcs || 0} pc (${res.tilesNeeded} tiles)`);
    }

    updItem(i, { qty: nextQty, pieces: nextPcs, amount: undefined });
    ignoreDismissRef.current = true;
    setSqftFor(null);
    window.setTimeout(() => {
      itemsRef.current?.querySelector(`[data-row="${i}"][data-cell="rate"]`)?.focus();
      ignoreDismissRef.current = false;
    }, 280);
  }, [sqftFor, items, type, products, updItem, limitStock]);

  const onItemsKeyDown = (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const { row, cell } = e.target.dataset || {};
    if (row == null || !cell) return;
    const next = Number(row) + (e.key === "ArrowDown" ? 1 : -1);
    const target =
      itemsRef.current?.querySelector(`[data-row="${next}"][data-cell="${cell}"]`) ||
      itemsRef.current?.querySelector(`[data-row="${next}"]`);
    if (!target) return;
    e.preventDefault();
    target.focus();
  };

  useHotkeyScope(CART_SCOPE, { exclusive: true, enabled: visible && !sqftOpen });
  useHotkeys(CART_SCOPE, [
    { keys: KEYS.cancel, label: "Close cart", handler: onClose },
    { keys: KEYS.save, label: "Save bill", handler: onSave, disabled: saving },
    { keys: KEYS.saveAlt, label: "Save bill", handler: onSave, disabled: saving, hidden: true },
    { keys: KEYS.preview, label: "Preview PDF", handler: onPreview },
    {
      keys: KEYS.clearBill,
      label: "Bill clear / reset",
      handler: onRequestClear,
      disabled: !onRequestClear,
    },
    {
      keys: KEYS.sqftCalc,
      label: "Sq-ft calculator (focused tile)",
      handler: openSqftForFocused,
    },
    {
      keys: KEYS.deleteRow,
      label: "Is line ko hataayein",
      handler: () => {
        const i = focusedRow();
        if (i >= 0) {
          delItem(i);
          setTimeout(() => {
            const next =
              itemsRef.current?.querySelector(`[data-row="${Math.min(i, items.length - 2)}"]`) ||
              closeBtnRef.current;
            next?.focus?.();
          }, 30);
        }
      },
      disabled: items.length === 0,
    },
  ]);

  const flow = useFormFlow({ onSave: undefined, onCancel: onClose, enabled: visible && !sqftOpen });

  useEffect(() => {
    if (!visible) {
      setSqftFor(null);
      return undefined;
    }
    const t = setTimeout(() => {
      const first = itemsRef.current?.querySelector('[data-row="0"]');
      if (first) first.focus();
      else closeBtnRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [visible]);

  const subtotal = items.reduce((s, it) => s + itemAmount(it), 0);

  const handleContainerKeyDown = (e) => {
    onItemsKeyDown(e);
    flow.handleKeyDown(e);
  };

  return (
    <>
      <Dialog open={visible} onOpenChange={(o) => { if (!o && (sqftOpen || ignoreDismissRef.current)) return; if (!o) onClose(); }}>
        <DialogContent
          data-testid="bill-cart-dialog"
          className="max-w-2xl"
          onCloseAutoFocus={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => { if (sqftOpen || ignoreDismissRef.current) e.preventDefault(); }}
          onInteractOutside={(e) => { if (sqftOpen || ignoreDismissRef.current) e.preventDefault(); }}
          onFocusOutside={(e) => { if (sqftOpen || ignoreDismissRef.current) e.preventDefault(); }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5" />
              Cart
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold tabular-nums text-slate-600">
                {items.length}
              </span>
            </DialogTitle>
          </DialogHeader>

          <div
            ref={(el) => {
              flow.containerRef.current = el;
              itemsRef.current = el;
            }}
            onKeyDown={handleContainerKeyDown}
            className="max-h-[56dvh] space-y-2.5 overflow-y-auto overscroll-contain pr-0.5"
          >
            {items.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-400" data-testid="bill-cart-empty">
                Koi item nahi. Search karke add karein.
              </p>
            )}
            {items.map((it, i) => {
              const tile = isBoxUnit(it);
              const p = products.find((x) => x.id === it.productId) || it;
              const sold = items.reduce((s, x) => (
                x.productId === it.productId ? s + lineSoldQty(x, p) : s
              ), 0);
              const avail = stockAvailQty(p);
              const over = sold > avail + 1e-6;
              const ppbStock = Number(p.piecesPerBox) || 1;
              const availPieces = usesPieceStock(p) ? avail * ppbStock : avail;
              return (
                <div
                  key={`${it.productId}-${i}`}
                  data-testid={`bill-item-${i}`}
                  className="relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-canvas/30 px-3 py-3 pr-12 sm:rounded-control sm:bg-transparent sm:px-2.5 sm:py-2 sm:pr-2.5"
                >
                  <div className="min-w-0 flex-1 basis-full sm:basis-36">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <p className="min-w-0 truncate text-sm font-semibold text-slate-900" title={it.name}>
                        {it.name}
                      </p>
                      <span className={`shrink-0 ${unitKindChipClass(it)}`}>
                        {unitKindLabel(it)}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-400" title={productMetaLine(it)}>
                      {productMetaLine(it)}
                    </p>
                    {!over && type === "sale" && (
                      <p className="mt-0.5 text-[11px] font-medium text-ink-muted sm:hidden" data-testid={`item-stock-left-${i}`}>
                        Stock: {formatAvailLabel(p, availPieces, it.unit)}
                      </p>
                    )}
                    {over && (
                      <p className="mt-0.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900" data-testid={`item-over-stock-${i}`}>
                        Stock se zyada · bacha {formatAvailLabel(p, availPieces, it.unit)}
                        {limitStock ? "" : ". Minus ho jayega"}
                      </p>
                    )}
                  </div>
                  <div className="grid w-full shrink-0 grid-cols-2 items-end gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-1.5">
                    <div className={FLD}>
                      <label className="text-[11px] leading-none text-slate-500 sm:text-[10px]">{qtyFieldLabel(it, it.unit)}</label>
                      <Stepper
                        label="quantity"
                        onStep={(d) => updItemQty(i, "qty", String(Math.max(0, (Number(it.qty) || 0) + d)))}
                      >
                        <NumberInput
                          data-testid={`item-qty-${i}`}
                          data-row={i}
                          data-cell="qty"
                          value={it.qty}
                          onChange={(v) => updItemQty(i, "qty", v)}
                          className={NUM}
                        />
                      </Stepper>
                    </div>
                    {tile && (
                      <div className={FLD}>
                        <label className="text-[11px] leading-none text-slate-500 sm:text-[10px]">Pcs</label>
                        <Stepper
                          label="pieces"
                          onStep={(d) => updItemQty(i, "pieces", String(Math.max(0, (Number(it.pieces) || 0) + d)))}
                        >
                          <NumberInput
                            data-testid={`item-pieces-${i}`}
                            data-row={i}
                            data-cell="pieces"
                            value={it.pieces}
                            onChange={(v) => updItemQty(i, "pieces", v)}
                            className={NUM}
                          />
                        </Stepper>
                      </div>
                    )}
                    <div className={FLD_RATE}>
                      <label className="text-[10px] leading-none text-slate-500">Rate{rateSuffix({ unit: it.productUnit || it.unit })}</label>
                      <NumberInput
                        data-testid={`item-rate-${i}`}
                        data-row={i}
                        data-cell="rate"
                        value={it.rate}
                        onChange={(v) => updItem(i, { rate: v, amount: undefined })}
                        className={NUM}
                      />
                    </div>
                    <div className={`${FLD_AMT} ${tile ? "" : "col-span-2 sm:col-span-1"}`}>
                      <label className="text-[11px] leading-none text-slate-500 sm:text-[10px]">Amount</label>
                      <NumberInput
                        data-testid={`item-amount-${i}`}
                        data-row={i}
                        data-cell="amount"
                        value={it.amount != null ? it.amount : itemAmount(it)}
                        onChange={(v) => updItemAmount(i, v)}
                        className={NUM}
                      />
                    </div>
                    {tile && (
                      <button
                        type="button"
                        data-testid={`item-sqft-${i}`}
                        data-flow-skip
                        title={`Sq-ft (${KEYS.sqftCalc})`}
                        onClick={() => setSqftFor({
                          index: i,
                          item: {
                            name: it.name,
                            piecesPerBox: Number(it.piecesPerBox) || 1,
                            rate: Number(it.rate) || 0,
                            size: it.size || "",
                          },
                        })}
                        className="col-span-2 mb-0.5 flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-mint/30 p-1.5 text-sm font-semibold text-mint hover:bg-mint-soft sm:col-span-1 sm:min-h-0 sm:border-0 sm:text-xs"
                      >
                        <Calculator className="h-4 w-4" />
                        <span className="sm:hidden">Sq-ft calculator</span>
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`del-item-${i}`}
                    data-flow-skip
                    onClick={() => delItem(i)}
                    title={`Delete (${KEYS.deleteRow})`}
                    aria-label={`Remove ${it.name}`}
                    className="absolute right-1.5 top-1.5 flex h-10 w-10 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 sm:static sm:h-auto sm:w-auto sm:shrink-0 sm:p-1.5"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            <div className="text-sm font-semibold text-slate-700">
              Subtotal{" "}
              <span className="tabular-nums text-slate-900" data-testid="bill-cart-subtotal">
                {money(subtotal)}
              </span>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              data-testid="bill-cart-close"
              data-flow-skip
              onClick={onClose}
              className="min-h-[46px] rounded-control border border-border bg-white px-5 py-2 text-sm font-semibold text-ink hover:bg-canvas sm:min-h-0 sm:px-4"
            >
              Close <Kbd keys={KEYS.cancel} />
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <SqftDialog
        sqftFor={sqftFor}
        onClose={() => {
          const i = sqftFor?.index;
          setSqftFor(null);
          setTimeout(() => {
            const rate = itemsRef.current?.querySelector(`[data-row="${i}"][data-cell="qty"]`);
            const any = itemsRef.current?.querySelector(`[data-row="${i}"]`);
            (rate || any)?.focus();
          }, 60);
        }}
        onApply={applySqft}
      />
    </>
  );
}
