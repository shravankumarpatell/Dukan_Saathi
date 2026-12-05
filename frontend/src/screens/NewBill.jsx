import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useApp } from "@/context/AppContext";
import { useQuickCreate } from "@/context/QuickCreateContext";
import ProductSearch from "@/components/ProductSearch";
import CustomerSearch from "@/components/CustomerSearch";
import BillCartDialog from "@/components/BillCartDialog";
import SqftDialog from "@/components/SqftDialog";
import NumberInput from "@/components/NumberInput";
import Kbd from "@/components/Kbd";
import SegmentedControl from "@/components/SegmentedControl";
import { generateBillPDF } from "@/services/billPdf";
import { publicBillUrl } from "@/lib/billLink";
import {
  buildBillWaText,
  firstNonEmptyPhone,
  openWhatsAppTab,
  shouldAutoOpenWhatsApp,
} from "@/lib/whatsapp";
import PdfViewerDialog from "@/components/PdfViewerDialog";
import { usePdfPreview } from "@/hooks/usePdfPreview";
import { billLimitError, computeBillTotals, itemAmount, money, rateFromAmount, round2, todayISO } from "@/lib/calc";
import { isTextEntry, previousTextField } from "@/lib/keepFieldFocus";
import { sanitizeNumber } from "@/components/NumberInput";
import {
  isBoxUnit, qtyFieldLabel, rateSuffix, productMetaLine, unitKindLabel, unitKindChipClass,
  stockAvailQty, stockOnHand, clampSaleQtyFields, formatAvailLabel, formatStockLabel, lineSoldQty,
  derivedSqftRateLabel, isSlabProduct,
} from "@/lib/units";
import { allowedUnitsOf, UNITS, usesPieceStock } from "@/lib/uom";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { useFormFlow } from "@/hooks/useFormFlow";
import { usePageFocus } from "@/hooks/usePageFocus";
import { usePathname } from "@/context/AppHistoryContext";
import { SCOPES, KEYS } from "@/lib/keymap";
import { consumePendingSlabBill } from "@/lib/slabEstimates";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVisibleOpen } from "@/context/PageKeepAliveContext";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Calculator, Save, Eye, ShoppingCart, Eraser, Plus, X, ChevronDown, MoreVertical, Loader2, Check } from "lucide-react";

const NUM = "w-full min-h-[46px] rounded-control border border-border bg-white px-3 py-2 text-sm text-right tabular-nums outline-none hover:border-mint focus:border-mint lg:min-h-0";
const SEL = "min-h-[46px] rounded-control border border-border bg-white px-2 py-1.5 text-sm outline-none hover:border-mint focus:border-mint lg:min-h-0";

// Persist NewBill form state across navigation using sessionStorage
const STORAGE_KEY = "ds_newbill_draft";
function loadDraft() {
  try { const raw = sessionStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function saveDraft(state) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}
function clearDraft() {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
}

/** Fields we never restore into (modals / ephemeral). */
function isRestorableFocusId(id) {
  if (!id) return false;
  if (id.startsWith("detail-") || id.startsWith("sqft-") || id.startsWith("slab-")) return false;
  if (id.startsWith("bill-item-") || id.startsWith("item-") || id.startsWith("del-item-")) return false;
  if (id === "bill-cart-dialog" || id === "bill-cart-close" || id === "bill-cart-empty" || id === "bill-cart-subtotal") return false;
  return true;
}

export default function NewBill() {
  const { products, customers, invoices, shop, commitBill } = useApp();
  const allowNegativeStock = !!shop?.allowNegativeStock;
  const quickCreate = useQuickCreate();
  const saved = useRef(loadDraft());
  const s = saved.current;
  const pageRef = useRef(null);
  const searchRef = useRef(null);
  const cartBtnRef = useRef(null);
  const focusTestIdRef = useRef(s?.focusTestId || null);

  const type = "sale";
  const pathname = usePathname();
  const [items, setItems] = useState(s?.items || []);
  const [customerName, setCustomerName] = useState(s?.customerName || "");
  const [customerPhone, setCustomerPhone] = useState(s?.customerPhone || "");
  const [isContractor, setIsContractor] = useState(s?.isContractor || false);
  const [siteNote, setSiteNote] = useState(s?.siteNote || "");
  const [vehicleNo, setVehicleNo] = useState(() => String(s?.vehicleNo || "").toUpperCase());
  const [gstEnabled, setGstEnabled] = useState(s?.gstEnabled ?? (shop?.gstEnabled ?? true));
  const [gstRate, setGstRate] = useState(s?.gstRate ?? 18);
  const [discount, setDiscount] = useState(s?.discount || { type: "flat", value: "" });
  const [roundOffManual, setRoundOffManual] = useState(!!s?.roundOffManual);
  const [roundOffInput, setRoundOffInput] = useState(s?.roundOffInput ?? "");
  const chargeSeq = useRef(
    Math.max(1, ...((s?.charges || []).map((c) => Number(c.id) || 0)), 0) + 1,
  );
  const focusChargeId = useRef(null);
  const pendingFocusEl = useRef(null);
  const [charges, setCharges] = useState(() => {
    const saved = (s?.charges || []).map((c, i) => ({
      id: c.id || i + 1,
      label: c.label || "",
      amount: c.amount ?? "",
    }));
    // One row stays in the Enter chain after Discount, even before any amount.
    if (saved.length) return saved;
    return [{ id: chargeSeq.current++, label: "", amount: "" }];
  });
  const [pay, setPay] = useState(s?.pay || { cash: "", online: "" });
  const [selectedCustomer, setSelectedCustomer] = useState(s?.selectedCustomer || null);
  const [useCredit, setUseCredit] = useState(s?.useCredit || false);
  const [saving, setSaving] = useState(false);
  const [detailsFor, setDetailsFor] = useState(null);   // product awaiting qty/rate
  const [cartOpen, setCartOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const clearVisible = useVisibleOpen(clearOpen);
  // Phone-only disclosure state; from md up everything is always shown.
  const [adjOpen, setAdjOpen] = useState(false);
  const [moreInfoOpen, setMoreInfoOpen] = useState(!!(s?.isContractor || s?.vehicleNo));
  const [barMenuOpen, setBarMenuOpen] = useState(false);
  const [savedFlash, setSavedFlash] = useState("");
  const { pdfUrl, filename: pdfFilename, showPdf, closePdf } = usePdfPreview();

  useEffect(() => {
    if (pathname !== "/bill") return;
    const pending = consumePendingSlabBill();
    if (!pending) return;
    if (pending.customerName) {
      setCustomerName(pending.customerName);
      const hit = (customers || []).find(
        (c) => c.name.toLowerCase() === String(pending.customerName).trim().toLowerCase(),
      );
      setSelectedCustomer(hit || null);
    }
    if (pending.vehicleNo) setVehicleNo(String(pending.vehicleNo).toUpperCase());
    if (Array.isArray(pending.items) && pending.items.length) {
      setItems((prev) => [...prev, ...pending.items]);
    }
    // customers is read for name match only; consuming twice would drop the estimate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const customerSearchRef = useRef(null);
  const landOnCustomerRef = useRef(false);
  const focusCustomer = useCallback(() => {
    landOnCustomerRef.current = false;
    focusTestIdRef.current = "customer-name";
    setTimeout(() => customerSearchRef.current?.focus(), 80);
  }, []);
  const focusCustomerAfterSave = useCallback(() => {
    // Stay true until PDF Esc finishes — must beat PdfViewer / page focus
    // restoring the field that had focus when F9 was pressed (often Online).
    landOnCustomerRef.current = true;
    focusTestIdRef.current = "customer-name";
  }, []);

  const handleClosePdf = useCallback(() => {
    const preferCustomer = landOnCustomerRef.current;
    closePdf();
    // Double-rAF: after Radix onCloseAutoFocus / focus-trap teardown.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (preferCustomer || landOnCustomerRef.current) {
          landOnCustomerRef.current = false;
          focusTestIdRef.current = "customer-name";
          customerSearchRef.current?.focus();
          return;
        }
        const id = focusTestIdRef.current;
        if (id && isRestorableFocusId(id)) {
          const el = pageRef.current?.querySelector(`[data-testid="${CSS.escape(id)}"]`);
          if (el && typeof el.focus === "function") {
            el.focus();
            return;
          }
        }
        customerSearchRef.current?.focus();
      });
    });
  }, [closePdf]);

  // Persist form state whenever it changes (keep last focus id)
  useEffect(() => {
    saveDraft({
      items, customerName, customerPhone, isContractor, siteNote, vehicleNo,
      gstEnabled, gstRate, discount, charges, roundOffManual, roundOffInput, pay, selectedCustomer, useCredit,
      focusTestId: focusTestIdRef.current,
    });
  }, [items, customerName, customerPhone, isContractor, siteNote, vehicleNo, gstEnabled, gstRate, discount, charges, roundOffManual, roundOffInput, pay, selectedCustomer, useCredit]);

  useEffect(() => {
    const id = focusChargeId.current;
    if (id != null) {
      focusChargeId.current = null;
      pendingFocusEl.current = null;
      const el = pageRef.current?.querySelector(`[data-charge-id="${id}"]`);
      el?.focus();
      return;
    }
    const el = pendingFocusEl.current;
    pendingFocusEl.current = null;
    if (!el) return undefined;
    const place = () => {
      if (!el.isConnected) return;
      el.focus();
      const len = el.value?.length ?? 0;
      try { el.setSelectionRange(len, len); } catch { /* not a text caret */ }
    };
    place();
    const frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [charges]);

  const removeCharge = (id) => {
    const root = flow.containerRef.current;
    const rowEl = root?.querySelector(`[data-charge-row="${id}"]`);
    const active = document.activeElement;
    const caretInRow = !!(rowEl && active instanceof Element && rowEl.contains(active));
    if (caretInRow) {
      const fields = Array.from(root.querySelectorAll("input, textarea")).filter(
        (el) => isTextEntry(el) && !el.disabled && !el.readOnly,
      );
      pendingFocusEl.current = previousTextField(fields, active, rowEl);
    }
    setCharges((rows) => {
      const next = rows.filter((row) => row.id !== id);
      if (next.length) return next;
      const blankId = chargeSeq.current++;
      if (caretInRow && !pendingFocusEl.current) focusChargeId.current = blankId;
      return [{ id: blankId, label: "", amount: "" }];
    });
  };

  const focusSearch = useCallback(() => setTimeout(() => searchRef.current?.focus(), 60), []);
  const focusCartBtn = useCallback(() => setTimeout(() => cartBtnRef.current?.focus(), 80), []);
  const openCart = useCallback(() => setCartOpen(true), []);
  const closeCart = useCallback(() => {
    setCartOpen(false);
    // After Dialog unmounts focus trap, land back on View cart so Enter can
    // continue the page field chain (Alt+Enter reopens the cart).
    focusCartBtn();
  }, [focusCartBtn]);
  const phoneRef = useRef(null);

  // Remember last focused control so PDF-close can restore the caret.
  useEffect(() => {
    const root = pageRef.current;
    if (!root) return undefined;
    const onFocusIn = (e) => {
      // After F9 save, ignore steals until we land on customer.
      if (landOnCustomerRef.current) return;
      const el = e.target?.closest?.("[data-testid]");
      if (!el || !root.contains(el)) return;
      const id = el.getAttribute("data-testid");
      if (!isRestorableFocusId(id)) return;
      focusTestIdRef.current = id;
      const prev = loadDraft() || {};
      saveDraft({ ...prev, focusTestId: id });
    };
    root.addEventListener("focusin", onFocusIn);
    return () => root.removeEventListener("focusin", onFocusIn);
  }, []);

  // Keep-alive would otherwise dump the caret when this page is inert.
  // After F9 save, always land on customer (even once the PDF closes).
  const focusBillCaret = useCallback(() => {
    if (landOnCustomerRef.current) {
      focusTestIdRef.current = "customer-name";
      customerSearchRef.current?.focus();
      return;
    }
    const id = focusTestIdRef.current;
    if (id && isRestorableFocusId(id)) {
      const el = pageRef.current?.querySelector(`[data-testid="${CSS.escape(id)}"]`);
      if (el && typeof el.focus === "function") {
        el.focus();
        return;
      }
    }
    customerSearchRef.current?.focus();
  }, []);

  usePageFocus(focusBillCaret, {
    enabled: !cartOpen && !detailsFor && !clearOpen && !pdfUrl,
    delay: 80,
  });

  // Picking a product opens the details popup; the caret returns to the search
  // box afterwards so the next item can be typed straight away.
  const pickProduct = (p) => {
    if (items.some((it) => it.productId === p.id)) {
      toast.error("Ye item pehle se add hai");
      return focusSearch();
    }
    setDetailsFor(p);
  };

  const addItemWithDetails = (p, d) => {
    const lineUnit = d.unit || p.unit || "box";
    const tileLine = isBoxUnit({ unit: lineUnit });
    setItems((prev) => {
      if (prev.some((it) => it.productId === p.id)) return prev;
      return [...prev, {
      productId: p.id, name: p.name,
      qty: d.qty, pieces: tileLine ? d.pieces : "",
      unit: lineUnit,
      productUnit: p.unit,
      packQty: p.packQty,
      category: p.category,
      allowedUnits: p.allowedUnits,
      rate: d.rate,
      piecesPerBox: Number(p.piecesPerBox) || 1,
      size: p.size || "",
    }];
    });
    setDetailsFor(null);
    focusSearch();
  };

  // Item missing from the catalog — create it inline, then bill it. The rest of
  // the bill is untouched throughout.
  const createItemOnTheFly = useCallback(async (name) => {
    const product = await quickCreate("product", name || "");
    if (!product) return focusSearch();
    pickProduct(product);
  }, [quickCreate, focusSearch, pickProduct]);

  const applyCustomer = useCallback((c) => {
    setSelectedCustomer(c);
    setCustomerName(c.name);
    setCustomerPhone(String(c.phone || "").replace(/\D/g, "").slice(0, 10));
    setIsContractor(!!c.isContractor);
    setSiteNote(c.siteNote || "");
    // Existing party — phone already known; jump straight to adding items.
    focusSearch();
  }, [focusSearch]);

  // New name typed in search — keep it on the bill; customer is created on Save.
  // Focus phone so the user can fill optional contact before items.
  const acceptNewCustomerName = useCallback((name) => {
    const n = (name || "").trim();
    if (!n) return;
    setCustomerName(n);
    setSelectedCustomer(null);
    setUseCredit(false);
    setTimeout(() => phoneRef.current?.focus(), 60);
  }, []);

  const updItem = (i, patch) => setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  const delItem = (i) => setItems((prev) => prev.filter((_, idx) => idx !== i));

  const reset = useCallback(() => {
    setItems([]); setCustomerName(""); setCustomerPhone(""); setIsContractor(false); setSiteNote(""); setVehicleNo("");
    setGstEnabled(shop?.gstEnabled ?? true); setGstRate(18); setDiscount({ type: "flat", value: "" });
    setCharges([{ id: chargeSeq.current++, label: "", amount: "" }]);
    setRoundOffManual(false); setRoundOffInput("");
    setPay({ cash: "", online: "" }); setSelectedCustomer(null); setUseCredit(false);
    setCartOpen(false);
    setDetailsFor(null);
    setClearOpen(false);
    focusTestIdRef.current = "customer-name";
    clearDraft();
  }, [shop?.gstEnabled]);

  const hasBillData = useMemo(() => (
    items.length > 0
    || !!(customerName || "").trim()
    || !!(customerPhone || "").trim()
    || isContractor
    || !!(siteNote || "").trim()
    || !!(vehicleNo || "").trim()
    || Number(discount.value) > 0
    || Number(pay.cash) > 0
    || Number(pay.online) > 0
    || useCredit
  ), [items, customerName, customerPhone, isContractor, siteNote, vehicleNo, discount.value, pay.cash, pay.online, useCredit]);

  const requestClear = useCallback(() => {
    if (!hasBillData) {
      toast.message("Bill pehle se clear hai");
      return;
    }
    setCartOpen(false);
    setDetailsFor(null);
    setClearOpen(true);
  }, [hasBillData]);

  const confirmClear = useCallback(() => {
    reset();
    toast.success("Bill clear ho gaya");
    focusCustomer();
  }, [reset, focusCustomer]);

  const cancelClear = useCallback(() => setClearOpen(false), []);

  // Clear-confirm dialog owns Esc / Enter while open.
  useHotkeyScope(SCOPES.CLEAR_BILL, { exclusive: true, enabled: clearOpen });
  useHotkeys(SCOPES.CLEAR_BILL, [
    { keys: KEYS.cancel, label: "Clear cancel", handler: cancelClear },
    {
      keys: "enter",
      label: "Clear confirm",
      allowInInput: true,
      handler: () => {
        // Enter on Cancel = dismiss; otherwise confirm (Confirm is auto-focused).
        if (document.activeElement?.getAttribute("data-testid") === "clear-bill-cancel") {
          cancelClear();
          return;
        }
        confirmClear();
      },
    },
    { keys: KEYS.confirmDraft, label: "Clear confirm", handler: confirmClear, allowInInput: true, hidden: true },
  ]);

  useEffect(() => {
    if (!clearOpen) return undefined;
    const t = setTimeout(() => {
      document.querySelector('[data-testid="clear-bill-confirm"]')?.focus();
    }, 40);
    return () => clearTimeout(t);
  }, [clearOpen]);

  const draftBase = useMemo(() => ({
    kind: type, type, items, gstEnabled, gstRate: Number(gstRate),
    discount: Number(discount.value) > 0 ? discount : null,
    charges,
    roundOff: roundOffManual ? roundOffInput : null,
    payments: [
      ...(Number(pay.cash) > 0 ? [{ mode: "cash", amount: Number(pay.cash) }] : []),
      ...(Number(pay.online) > 0 ? [{ mode: "online", amount: Number(pay.online) }] : []),
    ],
    customerName, customerPhone, isContractor, siteNote, vehicleNo, createdVia: "manual", date: todayISO(), language: "hi",
  }), [type, items, gstEnabled, gstRate, discount, charges, roundOffManual, roundOffInput, pay, customerName, customerPhone, isContractor, siteNote, vehicleNo]);

  const totals = computeBillTotals(draftBase);
  const creditAvail = selectedCustomer?.storeCredit || 0;
  const creditApplied = useCredit && creditAvail > 0 ? Math.min(creditAvail, totals.amountPending) : 0;
  const netPending = Math.max(0, totals.amountPending - creditApplied);

  // One-line recap shown on the collapsed phone "Adjustments" row.
  const adjustmentsSummary = (() => {
    const parts = [];
    const chargeCount = (totals.charges || []).length;
    if (chargeCount) parts.push(`${chargeCount} charge${chargeCount > 1 ? "s" : ""}`);
    if (totals.discountOff > 0) parts.push(`Discount ${money(totals.discountOff)}`);
    if (Math.abs(Number(totals.roundOff) || 0) > 0.001) parts.push(`Round off ${money(totals.roundOff)}`);
    return parts.join(" · ");
  })();

  // Cash + Online must never exceed bill total — clamp as the user types.
  const setPayField = useCallback((field, raw) => {
    const cleaned = sanitizeNumber(raw);
    const other = field === "cash" ? (Number(pay.online) || 0) : (Number(pay.cash) || 0);
    const max = Math.max(0, round2(totals.grandTotal - other));
    if (cleaned === "" || cleaned === ".") {
      setPay((p) => ({ ...p, [field]: cleaned }));
      return;
    }
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return;
    const capped = n > max ? String(max) : cleaned;
    setPay((p) => ({ ...p, [field]: capped }));
  }, [pay.cash, pay.online, totals.grandTotal]);

  // If the bill total shrinks (item/discount change), pull payments back in range.
  useEffect(() => {
    const cash = Number(pay.cash) || 0;
    const online = Number(pay.online) || 0;
    const max = round2(totals.grandTotal);
    if (cash + online <= max + 0.001) return;
    let nextCash = Math.min(cash, max);
    let nextOnline = Math.min(online, Math.max(0, round2(max - nextCash)));
    setPay({
      cash: pay.cash === "" && nextCash === 0 ? "" : String(nextCash),
      online: pay.online === "" && nextOnline === 0 ? "" : String(nextOnline),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totals.grandTotal]);

  const updItemQty = (i, field, raw) => {
    const it = items[i];
    if (!it) return;
    const p = products.find((x) => x.id === it.productId) || it;
    const reserved = items.reduce((s, x, idx) => (
      idx === i || x.productId !== it.productId ? s : s + lineSoldQty(x, p)
    ), 0);
    const availPU = Math.max(0, stockAvailQty(p) - reserved);
    const next = clampSaleQtyFields({
      product: p,
      lineUnit: it.unit,
      qty: it.qty,
      pieces: it.pieces,
      field,
      raw,
      availPieces: usesPieceStock(p) ? availPU * (Number(p.piecesPerBox) || 1) : availPU,
      limitStock: !allowNegativeStock,
    });
    updItem(i, {
      qty: next.qty,
      pieces: isBoxUnit(it) ? next.pieces : "",
      amount: undefined,
      ...(isSlabProduct(it) || isSlabProduct(p) ? { measurements: [] } : {}),
    });
  };

  // Editing amount back-calcs rate so totals / backend stay rate×qty based.
  const updItemAmount = (i, raw) => {
    const it = items[i];
    if (!it) return;
    const cleaned = sanitizeNumber(raw);
    if (cleaned === "" || cleaned === ".") {
      updItem(i, { amount: cleaned, rate: cleaned === "" ? "" : it.rate });
      return;
    }
    updItem(i, { amount: cleaned, rate: rateFromAmount(it, cleaned) });
  };

  const buildDraft = () => {
    const payments = [
      ...(Number(pay.cash) > 0 ? [{ mode: "cash", amount: Number(pay.cash) }] : []),
      ...(Number(pay.online) > 0 ? [{ mode: "online", amount: Number(pay.online) }] : []),
      ...(creditApplied > 0 ? [{ mode: "credit", amount: creditApplied }] : []),
    ];
    return { ...draftBase, payments, customerId: selectedCustomer?.id || null };
  };

  const preview = () => {
    if (items.length === 0) return toast.error("Pehle item add kariye");
    const limitErr = billLimitError(totals, items);
    if (limitErr) return toast.error(limitErr);
    const cashOnline = round2((Number(pay.cash) || 0) + (Number(pay.online) || 0));
    if (cashOnline > round2(totals.grandTotal) + 0.01) {
      return toast.error("Cash + Online bill total se zyada nahi ho sakta");
    }
    const d = buildDraft();
    const inv = { ...d, invoiceNo: (gstEnabled ? "GST" : "INV") + "-PREVIEW", customerName: customerName || "Walk-in" };
    showPdf(generateBillPDF({ shop, invoice: inv, customer: selectedCustomer || { name: customerName || "Walk-in" } }, "bloburl"));
  };

  const save = async () => {
    if (items.length === 0) return toast.error("Pehle item add kariye");
    const limitErr = billLimitError(totals, items);
    if (limitErr) return toast.error(limitErr);
    const cashOnline = round2((Number(pay.cash) || 0) + (Number(pay.online) || 0));
    if (cashOnline > round2(totals.grandTotal) + 0.01) {
      return toast.error("Cash + Online bill total se zyada nahi ho sakta");
    }
    if (!allowNegativeStock) {
      const byProduct = {};
      for (const it of items) {
        byProduct[it.productId] = (byProduct[it.productId] || 0) + lineSoldQty(it, products.find((x) => x.id === it.productId) || it);
      }
      const over = items.filter((it) => {
        if (byProduct[it.productId] == null) return false;
        const p = products.find((x) => x.id === it.productId);
        if (!p) return false;
        const short = byProduct[it.productId] > stockAvailQty(p) + 1e-6;
        if (short) byProduct[it.productId] = null; // report once per product
        return short;
      });
      if (over.length) return toast.error(`Stock me itna maal nahi: ${over.map((i) => i.name).join(", ")}`);
    }
    if (saving) return;
    setSaving(true);
    const phone = firstNonEmptyPhone(customerPhone, selectedCustomer?.phone);
    const wantWa = shouldAutoOpenWhatsApp(shop, phone);
    try {
      const { invoice, customer } = await commitBill(buildDraft());
      const party = customer || selectedCustomer || { name: invoice.customerName || customerName || "Walk-in" };
      if (wantWa) {
        const opened = openWhatsAppTab({
          phone,
          text: buildBillWaText({
            shopName: shop?.name,
            customerName: party.name || invoice.customerName || customerName,
            invoiceNo: invoice.invoiceNo,
            grandTotal: invoice.grandTotal,
            amountPaid: invoice.amountPaid,
            amountPending: invoice.amountPending,
            pdfUrl: publicBillUrl(invoice.shareToken),
          }),
        });
        if (!opened.opened) toast.message("WhatsApp app nahi khula. Windows WhatsApp install karein.");
      }
      toast.success(`${invoice.invoiceNo} save ho gaya`);
      setSavedFlash(invoice.invoiceNo || "Saved");
      window.setTimeout(() => setSavedFlash(""), 1300);
      reset();
      focusCustomer();
    } catch (e) {
      toast.error(e?.message || "Save nahi hua, dobara koshish karein");
    } finally { setSaving(false); }
  };

  /* ── Keyboard ────────────────────────────────────────────────────────────
     Enter chains through every field; last field opens Preview (never F9 save).
     Line items live in View cart (Enter / Alt+Enter when that button is focused). */
  useHotkeyScope(SCOPES.BILLING, { enabled: !cartOpen && !detailsFor && !clearOpen && !pdfUrl });
  const flow = useFormFlow({ onSave: preview, enabled: !cartOpen && !detailsFor && !clearOpen && !pdfUrl });

  useHotkeys(SCOPES.BILLING, [
    { keys: KEYS.save, label: "Save bill", handler: save, disabled: saving },
    { keys: KEYS.saveAlt, label: "Save bill", handler: save, disabled: saving, hidden: true },
    { keys: KEYS.preview, label: "Preview PDF", handler: preview },
    { keys: KEYS.quickCreate, label: "Naya item banayein", handler: () => createItemOnTheFly("") },
    { keys: KEYS.focusSearch, label: "Customer search par jaayein", handler: () => customerSearchRef.current?.focus() },
    { keys: KEYS.clearBill, label: "Bill clear / reset", handler: requestClear },
    {
      keys: KEYS.deleteRow,
      label: "Cart kholo (line delete cart me)",
      handler: () => {
        if (items.length === 0) return toast.error("Cart khali hai");
        openCart();
      },
    },
  ]);

  return (
    <div ref={pageRef} className="space-y-4 pb-28 lg:pb-10" data-testid="new-bill-page">
      <div ref={flow.containerRef} onKeyDown={flow.handleKeyDown} className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <div className="ds-panel p-3.5 sm:p-4">
            <h3 className="mb-3 flex items-center gap-2 font-display font-bold text-slate-900">
              Customer
              <Kbd keys={KEYS.focusSearch} />
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Customer name</label>
                  <CustomerSearch
                    ref={customerSearchRef}
                    customers={customers}
                    value={customerName}
                    onChangeText={(t) => { setCustomerName(t); setSelectedCustomer(null); setUseCredit(false); }}
                    onPick={(c) => { if (c) applyCustomer(c); else setSelectedCustomer(null); }}
                    onCreateNew={acceptNewCustomerName}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Phone (optional)</label>
                  <div className="ds-combo">
                    <input
                      ref={phoneRef}
                      data-testid="customer-phone"
                      name="ds-cust-phone"
                      inputMode="numeric"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      maxLength={10}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      placeholder="98xxxxxxxx"
                      className="ds-bare-input text-sm placeholder:text-slate-400"
                    />
                  </div>
                </div>
              </div>
              {/* Phone: contractor + vehicle live behind one tap. md+: always shown. */}
              <button
                type="button"
                data-flow-skip
                data-testid="more-details-toggle"
                aria-expanded={moreInfoOpen}
                onClick={() => setMoreInfoOpen((v) => !v)}
                className="col-span-2 -mb-1 flex min-h-[40px] items-center gap-1.5 text-left text-xs font-semibold text-mint-dark md:hidden"
              >
                <ChevronDown className={`h-4 w-4 transition-transform ${moreInfoOpen ? "rotate-180" : ""}`} />
                {moreInfoOpen ? "Hide" : "Add"} contractor / vehicle details
              </button>
              <div className={`col-span-2 grid grid-cols-2 gap-3 ${moreInfoOpen ? "" : "max-md:hidden"}`}>
                <label className="col-span-2 flex min-h-[40px] items-center gap-2 rounded-control px-1 py-0.5 text-sm text-ink hover:bg-mint-soft has-[:focus-visible]:bg-mint-soft">
                  <input data-testid="is-contractor" type="checkbox" className="h-4 w-4" checked={isContractor} onChange={(e) => setIsContractor(e.target.checked)} />
                  Contractor / Dealer <Kbd keys={KEYS.toggleCheckbox} />
                </label>
                {isContractor && (
                  <div className="col-span-2">
                    <div className="ds-combo">
                      <input
                        data-testid="site-note"
                        autoComplete="off"
                        value={siteNote}
                        onChange={(e) => setSiteNote(e.target.value)}
                        placeholder="Project / site note"
                        className="ds-bare-input text-sm placeholder:text-slate-400"
                      />
                    </div>
                  </div>
                )}
                <div className="col-span-2">
                  <label className="text-xs font-semibold text-slate-600">Vehicle No</label>
                  <div className="ds-combo mt-1">
                    <input
                      data-testid="vehicle-no"
                      autoComplete="off"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      value={vehicleNo}
                      onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                      placeholder="RJ46UA0249"
                      className="ds-bare-input text-sm uppercase placeholder:text-slate-400 placeholder:normal-case"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="ds-panel p-3.5 sm:p-4">
            <label className="mb-2 block text-sm font-semibold text-slate-700">
              Add item (search catalog)
            </label>
            <ProductSearch ref={searchRef} products={products} invoices={invoices} onPick={pickProduct}
              onCreateNew={createItemOnTheFly}
              includeOutOfStock={allowNegativeStock}
              disabledIds={items.map((it) => it.productId)} />

            <button
              ref={cartBtnRef}
              type="button"
              data-testid="view-cart-btn"
              data-flow-field
              onClick={openCart}
              className="ds-press mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control border border-border bg-canvas px-4 py-2.5 text-sm font-semibold text-ink hover:bg-mint-soft"
            >
              <ShoppingCart className="h-4 w-4" />
              View cart
              <span className="rounded-full bg-mint-soft px-2 py-0.5 text-xs font-bold tabular-nums text-mint-dark" data-testid="view-cart-count">
                {items.length}
              </span>
              {items.length > 0 && (
                <span className="ml-auto text-sm font-bold tabular-nums text-ink lg:hidden">{money(totals.subtotal)}</span>
              )}
              <Kbd keys={KEYS.toggleCheckbox} />
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="ds-panel p-3.5 sm:p-4">
            {/* Phone: charges / discount / round-off collapse into one "Adjustments" row. */}
            <button
              type="button"
              data-flow-skip
              data-testid="adjustments-toggle"
              aria-expanded={adjOpen}
              onClick={() => setAdjOpen((v) => !v)}
              className="mb-1 flex min-h-[44px] w-full items-center justify-between gap-2 text-left lg:hidden"
            >
              <span className="min-w-0">
                <span className="block font-display text-sm font-bold text-slate-900">Adjustments</span>
                <span className="block truncate text-xs text-ink-muted">
                  {adjustmentsSummary || "Charges, discount, round off"}
                </span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-ink-muted transition-transform ${adjOpen ? "rotate-180" : ""}`} />
            </button>
            <div className={adjOpen ? "" : "max-lg:hidden"}>
            <div className="mb-3">
              <label className="text-xs font-semibold text-slate-600">Additional charges</label>
              {charges.map((c, i) => {
                const onlyBlank = charges.length === 1 && !String(c.label || "").trim() && !String(c.amount || "").trim();
                return (
                  <div key={c.id} data-charge-row={c.id} className="mt-1.5 flex gap-2">
                    <input
                      data-testid={`charge-label-${i}`}
                      data-charge-id={c.id}
                      value={c.label}
                      maxLength={40}
                      placeholder="Loading, transport…"
                      onChange={(e) => {
                        const label = e.target.value;
                        setCharges((rows) => rows.map((row) => (row.id === c.id ? { ...row, label } : row)));
                      }}
                      className="min-h-[46px] min-w-0 flex-1 rounded-control border border-border bg-white px-3 py-2 text-sm outline-none hover:border-mint focus:border-mint lg:min-h-0"
                    />
                    <NumberInput
                      data-testid={`charge-amount-${i}`}
                      value={c.amount}
                      onChange={(v) => setCharges((rows) => rows.map((row) => (row.id === c.id ? { ...row, amount: v } : row)))}
                      className="min-h-[46px] w-24 shrink-0 rounded-control border border-border bg-white px-3 py-2 text-right text-sm tabular-nums outline-none hover:border-mint focus:border-mint sm:w-28 lg:min-h-0"
                    />
                    {!onlyBlank && (
                      <button
                        type="button"
                        data-testid={`charge-remove-${i}`}
                        aria-label="Remove charge"
                        onClick={() => removeCharge(c.id)}
                        className="inline-flex h-[46px] w-11 shrink-0 items-center justify-center rounded-control border border-border text-slate-500 hover:bg-rose-50 hover:text-rose-700 lg:h-9 lg:w-9"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                data-testid="add-charge-btn"
                data-flow-field
                disabled={charges.length >= 12}
                onClick={() => {
                  if (charges.length >= 12) return;
                  const id = chargeSeq.current++;
                  focusChargeId.current = id;
                  setCharges((rows) => [...rows, { id, label: "", amount: "" }]);
                }}
                className="mt-1.5 inline-flex min-h-[40px] items-center gap-1 rounded-control px-1 py-1 text-xs font-semibold text-mint-dark hover:bg-mint-soft focus:bg-mint-soft disabled:opacity-40 lg:min-h-0"
              >
                <Plus className="h-3.5 w-3.5" /> Add another <Kbd keys={KEYS.toggleCheckbox} />
              </button>
            </div>

            <div className="mb-3">
              <label className="text-xs font-semibold text-slate-600">Discount</label>
              <div className="mt-1 flex gap-2">
                <select
                  data-testid="discount-type"
                  value={discount.type}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    let nextVal = discount.value;
                    if (nextType === "percent") {
                      const n = Number(nextVal);
                      if (Number.isFinite(n) && n > 100) nextVal = "100";
                    }
                    setDiscount({ ...discount, type: nextType, value: nextVal });
                  }}
                  className={SEL}
                >
                  <option value="flat">Rs</option>
                  <option value="percent">%</option>
                </select>
                <NumberInput
                  data-testid="discount-value"
                  value={discount.value}
                  onChange={(v) => {
                    if (discount.type === "percent") {
                      const cleaned = v === "" || v === "." ? v : (Number(v) > 100 ? "100" : v);
                      setDiscount({ ...discount, value: cleaned });
                      return;
                    }
                    setDiscount({ ...discount, value: v });
                  }}
                  className={NUM}
                />
              </div>
            </div>

            <div className="mb-3">
              <label className="text-xs font-semibold text-slate-600" htmlFor="round-off">Round off</label>
              <NumberInput
                id="round-off"
                data-testid="round-off"
                allowNegative
                value={roundOffManual ? roundOffInput : String(totals.roundOff ?? 0)}
                onChange={(v) => {
                  if (v === "" || v === "-" || v === "." || v === "-.") {
                    setRoundOffManual(false);
                    setRoundOffInput("");
                    return;
                  }
                  setRoundOffManual(true);
                  setRoundOffInput(v);
                }}
                onBlur={() => {
                  if (!roundOffManual) return;
                  const snapped = String(totals.roundOff ?? 0);
                  setRoundOffInput(snapped);
                }}
                className={NUM}
              />
            </div>
            </div>

            <div className="space-y-1.5 border-t border-slate-100 pt-3 text-sm">
              <Row l="Subtotal" v={money(totals.subtotal)} />
              {(totals.charges || []).map((c, i) => (
                <Row key={`charge-line-${i}`} l={c.label} v={money(c.amount)} />
              ))}
              {totals.discountOff > 0 && <Row l="Discount" v={"- " + money(totals.discountOff)} />}
              {totals.gstRate > 0 && <Row l={`GST ${totals.gstRate}%`} v={money(totals.gstAmount)} />}
              {Math.abs(Number(totals.roundOff) || 0) > 0.001 && <Row l="Round off" v={money(totals.roundOff)} />}
              <div className="flex justify-between border-t border-slate-200 pt-2 font-display text-lg font-bold text-slate-900"><span>Total</span><span data-testid="bill-grand-total">{money(totals.grandTotal)}</span></div>
            </div>
          </div>

          <div className="ds-panel p-4">
              <h3 className="mb-2 font-display font-bold text-slate-900">Payment split</h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Cash ₹</label>
                  <NumberInput data-testid="pay-cash" value={pay.cash} onChange={(v) => setPayField("cash", v)} className={NUM} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Online ₹</label>
                  <NumberInput data-testid="pay-online" value={pay.online} onChange={(v) => setPayField("online", v)} className={NUM} />
                </div>
              </div>
              <button
                type="button"
                data-testid="pay-full-btn"
                onClick={() => setPay({ cash: String(round2(totals.grandTotal)), online: "" })}
                className="mt-2 text-xs font-semibold text-mint-dark"
              >
                Full cash
              </button>
              {creditAvail > 0 && (
                <label className="mt-2 flex items-center justify-between rounded-lg bg-violet-50 px-3 py-2 text-sm">
                  <span className="font-semibold text-violet-800">Use store credit ({money(creditAvail)}) <Kbd keys={KEYS.toggleCheckbox} /></span>
                  <input data-testid="use-store-credit" type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />
                </label>
              )}
              {creditApplied > 0 && <div className="mt-1 flex justify-between px-1 text-xs font-semibold text-violet-700" data-testid="credit-applied-line"><span>Store credit applied</span><span>- {money(creditApplied)}</span></div>}
              <div className={`mt-2 rounded-lg px-2 py-1.5 text-sm font-bold ${netPending > 0.5 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`} data-testid="pending-line">
                {netPending > 0.5 ? `Udhari: ${money(netPending)}` : "Fully paid ✓"}
              </div>
            </div>

          <div className="hidden grid-cols-2 gap-2 lg:grid">
            <button data-testid="preview-bill-btn" onClick={preview} className="flex items-center justify-center gap-2 rounded-control border border-mint/40 bg-mint-soft px-4 py-3.5 font-bold text-mint-dark transition-transform active:scale-95"><Eye className="h-5 w-5" /> Preview <Kbd keys={KEYS.preview} /></button>
            <button data-testid="confirm-save-btn" onClick={save} disabled={saving} className="flex items-center justify-center gap-2 rounded-control bg-mint px-4 py-3.5 font-bold text-white shadow-md transition-transform active:scale-95 hover:bg-mint-dark disabled:opacity-60"><Save className="h-5 w-5" /> {saving ? "…" : "Save"} <Kbd keys={KEYS.save} tone="dark" /></button>
          </div>
          <button
            type="button"
            data-testid="clear-bill-btn"
            data-flow-skip
            onClick={requestClear}
            className="hidden w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 active:scale-95 lg:flex"
          >
            <Eraser className="h-4 w-4" /> Clear <Kbd keys={KEYS.clearBill} />
          </button>
        </div>
      </div>

      {savedFlash ? (
        <div
          className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-black/25 backdrop-blur-[1px]"
          data-testid="bill-saved-flash"
          role="status"
        >
          <div className="ds-pop flex flex-col items-center gap-2 rounded-3xl bg-panel px-8 py-6 shadow-2xl">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check className="h-9 w-9" strokeWidth={3} />
            </span>
            <p className="font-display text-lg font-bold text-ink">Bill saved</p>
            <p className="text-sm text-ink-muted">{savedFlash}</p>
          </div>
        </div>
      ) : null}

      {/* Phone / tablet: totals + actions stay in reach, above the bottom nav. */}
      <div
        data-testid="mobile-summary-bar"
        className="ds-glass bottom-above-nav fixed inset-x-0 z-30 border-t border-border px-3 py-2.5 md:bottom-0 md:left-[72px] lg:hidden"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-ink-muted">
              {items.length} {items.length === 1 ? "item" : "items"} · Total
            </p>
            <p className="font-display text-xl font-bold leading-tight tabular-nums text-ink" data-testid="mobile-grand-total">
              {money(totals.grandTotal)}
            </p>
            <p
              className={`truncate text-[11px] font-bold ${netPending > 0.5 ? "text-rose-600" : "text-emerald-600"}`}
              data-testid="mobile-pending-line"
            >
              {netPending > 0.5 ? `Udhari ${money(netPending)}` : "Fully paid ✓"}
            </p>
          </div>
          <div className="relative">
            <button
              type="button"
              data-testid="mobile-bar-menu-btn"
              aria-label="More actions"
              aria-expanded={barMenuOpen}
              onClick={() => setBarMenuOpen((v) => !v)}
              className="ds-press flex h-12 w-11 items-center justify-center rounded-control border border-border bg-card text-ink-muted"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {barMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setBarMenuOpen(false)}
                />
                <div className="ds-panel absolute bottom-full right-0 z-50 mb-2 w-44 overflow-hidden p-1 shadow-xl">
                  <button
                    type="button"
                    data-testid="mobile-clear-btn"
                    onClick={() => { setBarMenuOpen(false); requestClear(); }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-control px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <Eraser className="h-4 w-4" /> Clear bill
                  </button>
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            data-testid="mobile-preview-btn"
            aria-label="Preview"
            onClick={preview}
            className="ds-press flex h-12 w-12 items-center justify-center rounded-control border border-mint/40 bg-mint-soft text-mint-dark"
          >
            <Eye className="h-5 w-5" />
          </button>
          <button
            type="button"
            data-testid="mobile-save-btn"
            onClick={save}
            disabled={saving}
            className="ds-press flex h-12 min-w-[7rem] items-center justify-center gap-2 rounded-control bg-mint px-5 font-bold text-white shadow-md hover:bg-mint-dark disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />} {saving ? "Saving" : "Save"}
          </button>
        </div>
      </div>

      <ItemDetailsDialog
        product={detailsFor}
        type={type}
        reservedPieces={
          detailsFor
            ? items.filter((it) => it.productId === detailsFor.id).reduce((s, it) => s + lineSoldQty(it, detailsFor), 0)
            : 0
        }
        allowNegativeStock={allowNegativeStock}
        onClose={() => { setDetailsFor(null); focusSearch(); }}
        onAdd={(d) => addItemWithDetails(detailsFor, d)}
      />

      <BillCartDialog
        open={cartOpen}
        onClose={closeCart}
        items={items}
        type={type}
        products={products}
        updItem={updItem}
        updItemQty={updItemQty}
        updItemAmount={updItemAmount}
        delItem={delItem}
        onSave={save}
        onPreview={preview}
        onRequestClear={requestClear}
        limitStock={!allowNegativeStock}
        saving={saving}
      />

      <AlertDialog open={clearVisible} onOpenChange={setClearOpen}>
        <AlertDialogContent data-testid="clear-bill-dialog" onOpenAutoFocus={(e) => e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Bill clear karein?</AlertDialogTitle>
            <AlertDialogDescription>
              Saari lines, customer, discount aur payment hat jaayengi. Ye undo nahi hoga.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="clear-bill-cancel" className="gap-1.5">
              Cancel <Kbd keys={KEYS.cancel} />
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="clear-bill-confirm"
              onClick={confirmClear}
              className="gap-1.5 bg-rose-600 hover:bg-rose-500"
            >
              Haan, clear karo <Kbd keys="enter" tone="dark" />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PdfViewerDialog url={pdfUrl} filename={pdfFilename} onClose={handleClosePdf} title="Invoice PDF" restoreFocus={false} />
    </div>
  );
}

// Qty / rate popup shown right after a product is picked. Enter walks the
// fields and the last Enter adds the line; NewBill then puts the caret back in
// the search box for the next item. On sales, Box/Pcs are clamped to stock.
// Tiles: Alt+Q opens the sq-ft calculator and fills Box/Pcs.
function ItemDetailsDialog({ product, type, reservedPieces = 0, allowNegativeStock = false, onClose, onAdd }) {
  const [qty, setQty] = useState("");
  const [pieces, setPieces] = useState("");
  const [rate, setRate] = useState("");
  const [lineUnit, setLineUnit] = useState("");
  const [sqftOpen, setSqftOpen] = useState(false);
  const [overStock, setOverStock] = useState(false);
  const rateRef = useRef(null);
  const ignoreDismissRef = useRef(false);
  const open = useVisibleOpen(!!product);
  const limitStock = !allowNegativeStock;

  useEffect(() => {
    if (!product) return;
    setQty(""); setPieces("");
    setOverStock(false);
    setSqftOpen(false);
    setLineUnit(product.unit || "box");
    setRate(product.sellPrice > 0 ? String(product.sellPrice) : "");
  }, [product]);

  const allowed = product ? allowedUnitsOf(product) : [];
  const unit = lineUnit || product?.unit || "box";
  const tile = isBoxUnit({ unit });
  const ppb = Number(product?.piecesPerBox) || 1;
  const availPU = product
    ? Math.max(0, stockAvailQty(product) - (Number(reservedPieces) || 0))
    : 0;
  const availPieces = product && usesPieceStock(product) ? availPU * ppb : availPU;
  const availLabel = product ? formatAvailLabel(product, availPieces, unit) : "";

  const lineAsked = useCallback((nextQty, nextPieces) => {
    if (!product) return 0;
    return lineSoldQty({
      qty: nextQty,
      pieces: tile ? nextPieces : 0,
      unit,
      piecesPerBox: ppb,
      productUnit: product.unit,
      packQty: product.packQty,
      size: product.size,
    }, product);
  }, [product, tile, unit, ppb]);

  const setQtyField = useCallback((field, raw) => {
    if (!product) return;
    const uncapped = clampSaleQtyFields({
      product, qty, pieces, field, raw, availPieces, lineUnit: unit, limitStock: false,
    });
    const asked = lineAsked(
      field === "qty" ? uncapped.qty : qty,
      field === "pieces" ? uncapped.pieces : pieces,
    );
    const started = Number(uncapped.qty) > 0 || Number(uncapped.pieces) > 0;
    setOverStock(started && asked > availPU + 1e-6);
    if (!limitStock) {
      setQty(uncapped.qty);
      setPieces(uncapped.pieces);
      return;
    }
    const next = clampSaleQtyFields({
      product, qty, pieces, field, raw, availPieces, lineUnit: unit, limitStock: true,
    });
    setQty(next.qty);
    setPieces(next.pieces);
  }, [product, limitStock, qty, pieces, availPieces, unit, availPU, lineAsked]);

  const applySqft = useCallback((res) => {
    if (!product) return;
    let nextQty = String(res.boxesNeeded);
    let nextPcs = String(res.loosePieces);
    const askedBoxes = lineAsked(nextQty, nextPcs);
    const over = askedBoxes > availPU + 1e-6;
    if (limitStock && over) {
      const afterBoxes = clampSaleQtyFields({
        product, qty: "0", pieces: "0", field: "qty", raw: nextQty, availPieces, limitStock,
      });
      const afterPcs = clampSaleQtyFields({
        product, qty: afterBoxes.qty, pieces: "0", field: "pieces", raw: nextPcs, availPieces, limitStock,
      });
      nextQty = afterPcs.qty;
      nextPcs = afterPcs.pieces;
      toast.error(`Stock sirf ${availLabel} hai — sq-ft qty adjust hui`);
    } else if (over) {
      toast.message(`Stock se zyada. Bacha hua ${availLabel}.`);
    } else {
      toast.success(`${nextQty} box + ${nextPcs || 0} pc (${res.tilesNeeded} tiles)`);
    }
    setOverStock(over);
    setQty(nextQty);
    setPieces(nextPcs);
    ignoreDismissRef.current = true;
    setSqftOpen(false);
    // Keep the product sheet open; the nested-dialog tap would otherwise
    // click-through the overlay and close it before Rate can be focused.
    window.setTimeout(() => {
      rateRef.current?.focus();
      ignoreDismissRef.current = false;
    }, 280);
  }, [product, limitStock, availPieces, availLabel, lineAsked, availPU]);

  const submit = useCallback(() => {
    if (!product) return;
    if (tile) {
      if (!(Number(qty) > 0 || Number(pieces) > 0)) return toast.error("Box ya pcs daaliye");
    } else if (!(Number(qty) > 0)) {
      return toast.error("Qty daaliye");
    }
    if (!(Number(rate) > 0)) return toast.error("Rate daaliye");
    if (limitStock) {
      const asked = lineSoldQty({
        qty, pieces: tile ? pieces : 0, unit, piecesPerBox: ppb,
        productUnit: product.unit, packQty: product.packQty, size: product.size,
      }, product);
      if (asked > availPU + 1e-6) {
        return toast.error(`Stock sirf ${availLabel} hai`);
      }
      if (availPU <= 0) {
        return toast.error("Is item ka stock khatam hai");
      }
    }
    onAdd({ qty, pieces: tile ? pieces : "", rate, unit });
  }, [product, tile, qty, pieces, rate, onAdd, limitStock, ppb, availPieces, availLabel, unit, availPU]);

  useHotkeyScope("modal:item-details", { exclusive: true, enabled: open && !sqftOpen });
  useHotkeys("modal:item-details", [
    { keys: KEYS.cancel, label: "Cancel", handler: onClose },
    {
      keys: KEYS.sqftCalc,
      label: "Sq-ft calculator",
      handler: () => setSqftOpen(true),
      disabled: !tile,
    },
  ]);
  // Enter through fields; Enter on Rate adds the item (this dialog's primary action).
  const flow = useFormFlow({ onSave: submit, onCancel: onClose });

  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => flow.focusFirst(), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id]);

  if (!product) return null;

  const amount = itemAmount({
    qty, pieces: tile ? pieces : 0, rate,
    unit,
    piecesPerBox: ppb,
    productUnit: product.unit,
    packQty: product.packQty,
    size: product.size,
  });
  const onHand = product ? stockOnHand(product) : 0;
  const noneLeft = availPU <= 1e-6 && onHand >= -1e-9;
  const stockEmpty = limitStock && noneLeft;
  const stockText = onHand < 0 ? formatStockLabel(product) : availLabel;
  const sqftHint = derivedSqftRateLabel(product, rate);
  const sqftItem = {
    name: product.name,
    piecesPerBox: ppb,
    rate: Number(rate) || Number(product.sellPrice) || 0,
    size: product.size || "",
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o && (sqftOpen || ignoreDismissRef.current)) return;
          if (!o) onClose();
        }}
      >
        <DialogContent
          className="gap-3"
          data-testid="item-details-dialog"
          onCloseAutoFocus={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => {
            if (sqftOpen || ignoreDismissRef.current) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (sqftOpen || ignoreDismissRef.current) e.preventDefault();
          }}
          onFocusOutside={(e) => {
            if (sqftOpen || ignoreDismissRef.current) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-8 text-left text-ink">
              {product.name}
              <span className={unitKindChipClass(product)}>{unitKindLabel(product)}</span>
              <span
                data-testid="detail-stock-remaining"
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  stockEmpty || onHand < 0 ? "bg-rose-50 text-rose-700" : overStock ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"
                }`}
              >
                Stock {stockText}{noneLeft ? " · khatam" : ""}
              </span>
            </DialogTitle>
            <p className="text-xs text-slate-500">{productMetaLine(product)}</p>
          </DialogHeader>
          <div ref={flow.containerRef} onKeyDown={flow.handleKeyDown} className="grid gap-3">
            {allowed.length > 1 && (
              <div data-testid="detail-line-unit">
                <SegmentedControl
                  label="Bill unit"
                  testPrefix="detail-unit"
                  value={unit}
                  onChange={(code) => { setLineUnit(code); setQty(""); setPieces(""); setOverStock(false); }}
                  className={
                    allowed.length >= 4 ? "grid grid-cols-4 gap-1.5"
                      : allowed.length === 3 ? "grid grid-cols-3 gap-1.5"
                        : "grid grid-cols-2 gap-1.5"
                  }
                  options={allowed.map((code) => ({
                    value: code,
                    label: UNITS[code]?.label || code,
                  }))}
                />
              </div>
            )}
            <div className={`grid gap-3 ${tile ? "grid-cols-3" : "grid-cols-2"}`}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">{qtyFieldLabel(product, unit)}</label>
              <NumberInput data-testid="detail-qty" value={qty} onChange={(v) => setQtyField("qty", v)} className={NUM} />
            </div>
            {tile && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Pcs</label>
                <NumberInput data-testid="detail-pieces" value={pieces} onChange={(v) => setQtyField("pieces", v)} className={NUM} />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Rate{rateSuffix({ unit: product.unit })}</label>
              <NumberInput ref={rateRef} data-testid="detail-rate" value={rate} onChange={setRate} className={NUM} />
            </div>
            </div>
            {sqftHint && <p className="text-xs text-slate-500">{sqftHint}</p>}
            {overStock && (
              <p
                data-testid="detail-over-stock"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
              >
                {allowNegativeStock
                  ? `Qty stock se zyada hai. Bacha hua ${stockText}. Stock minus mein chala jayega.`
                  : `Stock sirf ${stockText} hai.`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center justify-between rounded-xl bg-mint-soft px-3 py-2">
              <span className="text-sm font-semibold text-slate-700">Amount</span>
              <b className="tabular-nums text-ink" data-testid="detail-amount">{money(amount)}</b>
            </div>
            {tile && (
              <button
                type="button"
                data-testid="detail-sqft-btn"
                onClick={() => setSqftOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-mint/30 bg-mint-soft px-3 py-2 text-sm font-semibold text-mint-dark active:scale-95"
              >
                <Calculator className="h-4 w-4" /> Sq-ft <Kbd keys={KEYS.sqftCalc} />
              </button>
            )}
          </div>
          <button
            data-testid="detail-add-btn"
            onClick={submit}
            disabled={stockEmpty}
            className="ds-press flex min-h-[52px] items-center justify-center gap-2 rounded-control bg-mint px-4 py-3 font-semibold text-white disabled:opacity-50 hover:bg-mint-dark sm:min-h-0"
          >
            Add item <Kbd keys="enter" tone="dark" />
          </button>
        </DialogContent>
      </Dialog>

      <SqftDialog
        sqftFor={sqftOpen ? { item: sqftItem } : null}
        onClose={() => setSqftOpen(false)}
        onApply={applySqft}
      />
    </>
  );
}

const Row = ({ l, v }) => <div className="flex justify-between text-slate-600"><span>{l}</span><span className="font-semibold">{v}</span></div>;
