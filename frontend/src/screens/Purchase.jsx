"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import * as api from "@/services/api";
import NumberInput, { sanitizeNumber } from "@/components/NumberInput";
import Kbd from "@/components/Kbd";
import BulkGrid, { emptyRow } from "@/components/BulkGrid";
import CustomerSearch from "@/components/CustomerSearch";
import PdfViewerDialog from "@/components/PdfViewerDialog";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { useFormFlow } from "@/hooks/useFormFlow";
import { usePageFocus } from "@/hooks/usePageFocus";
import { SCOPES, KEYS } from "@/lib/keymap";
import { GST_SLABS, computeBillTotals, money, round2 } from "@/lib/calc";
import { mapExtractedPiecesPerBox } from "@/lib/bulkFill";
import { normalizeTileSize } from "@/lib/tileSizes";
import { UNIT_PIECE, catalogShowsPpb, catalogShowsSize, normalizeUnit } from "@/lib/units";
import { toast } from "sonner";
import { ChevronDown, Download, Eraser, Eye, FileImage, FileText, ShoppingBag, Sparkles, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePageKeepAlive, useVisibleOpen } from "@/context/PageKeepAliveContext";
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

function clipText(value, limit) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function formatVehicleNo(value) {
  const raw = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const match = raw.match(/[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2}/);
  return (match ? match[0] : raw).slice(0, 32);
}

function partyKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function sameParty(left, right) {
  const a = partyKey(left);
  const b = partyKey(right);
  if (a.length < 4 || b.length < 4) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let last = i - 1;
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cur = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = prev[j];
      prev[j] = cur;
    }
  }
  return prev[b.length] / Math.max(a.length, b.length) <= 0.12;
}

function lineRate(line) {
  const raw = line.price ?? line.rate;
  return Number(raw) || 0;
}

function lineIsBlank(line) {
  return !String(line.name || "").trim()
    && !String(line.code || "").trim()
    && !String(line.company || "").trim()
    && !String(line.size || "").trim()
    && !String(line.qty || "").trim()
    && !String(line.price ?? line.rate ?? "").trim()
    && !String(line.piecesPerBox || "").trim();
}

function supplierKey(value) {
  return String(value || "").trim().toLowerCase();
}

function dispatchWhen(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN");
}

function snapGst(rate) {
  const n = Number(rate) || 0;
  if (GST_SLABS.includes(n)) return n;
  return GST_SLABS.reduce((best, slab) => (Math.abs(slab - n) < Math.abs(best - n) ? slab : best), 0);
}

export default function Purchase() {
  const { invoices, refresh, shop, customers } = useApp();
  const [supplierName, setSupplierName] = useState("");
  const [supplierBillNo, setSupplierBillNo] = useState("");
  const [lines, setLines] = useState(() => []);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRate, setGstRate] = useState(18);
  const [cash, setCash] = useState("");
  const [online, setOnline] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [dispatches, setDispatches] = useState([]);
  const [dispatchError, setDispatchError] = useState(false);
  const { active: pageActive } = usePageKeepAlive();
  const [selectedIds, setSelectedIds] = useState([]);
  const [billFile, setBillFile] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [stagedPreview, setStagedPreview] = useState("");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [vehicleNo, setVehicleNo] = useState("");
  const [filePreview, setFilePreview] = useState(false);
  const [showBilled, setShowBilled] = useState(false);
  const progressTimer = useRef(null);
  const [billsOpen, setBillsOpen] = useState(false);
  const [openBill, setOpenBill] = useState(null);
  const [clearOpen, setClearOpen] = useState(false);
  const clearVisible = useVisibleOpen(clearOpen);
  const [detail, setDetail] = useState(null);
  const [fileUrl, setFileUrl] = useState("");
  const fileRef = useRef(null);
  const supplierRef = useRef(null);

  const loadDispatches = useCallback(() => {
    api.listDispatches()
      .then((rows) => {
        setDispatches(Array.isArray(rows) ? rows : []);
        setDispatchError(false);
      })
      .catch(() => setDispatchError(true));
  }, []);

  // This screen stays mounted after you leave it. Reload when it is shown
  // again, so stock confirmed on Add Stock appears under the bill.
  useEffect(() => {
    if (!pageActive) return;
    loadDispatches();
  }, [pageActive, loadDispatches]);

  useEffect(() => {
    const name = supplierKey(supplierName);
    if (!name) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds(
      dispatches
        .filter((row) => !(row.links || []).length && supplierKey(row.supplierName) === name)
        .map((row) => row.id),
    );
  }, [supplierName, dispatches]);

  useHotkeyScope(SCOPES.PURCHASE, { enabled: !clearOpen && !openBill });
  const { containerRef, handleKeyDown, focusFirst } = useFormFlow({ enabled: !clearOpen && !openBill });
  usePageFocus(focusFirst);

  const draftItems = useMemo(
    () => lines
      .filter((l) => l.name.trim() && Number(l.qty) > 0)
      .map((l) => ({
        name: l.name.trim(),
        qty: Number(l.qty) || 0,
        rate: lineRate(l),
        unit: "piece",
        pieces: 0,
        piecesPerBox: 1,
      })),
    [lines],
  );

  const totals = useMemo(
    () => computeBillTotals({
      items: draftItems,
      gstEnabled,
      gstRate,
      exactTotal: true,
      payments: [
        { mode: "cash", amount: Number(cash) || 0 },
        { mode: "online", amount: Number(online) || 0 },
      ],
    }),
    [draftItems, gstEnabled, gstRate, cash, online],
  );

  const hasItems = lines.some((line) => String(line.name || "").trim());

  const setPayField = (field, raw) => {
    const cleaned = sanitizeNumber(raw);
    const other = field === "cash" ? (Number(online) || 0) : (Number(cash) || 0);
    const max = Math.max(0, round2(totals.grandTotal - other));
    const write = field === "cash" ? setCash : setOnline;
    if (cleaned === "" || cleaned === ".") {
      write(cleaned);
      return;
    }
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return;
    write(n > max ? String(max) : cleaned);
  };

  useEffect(() => {
    const cashN = Number(cash) || 0;
    const onlineN = Number(online) || 0;
    const max = round2(totals.grandTotal);
    if (cashN + onlineN <= max + 0.001) return;
    const nextCash = Math.min(cashN, max);
    const nextOnline = Math.min(onlineN, Math.max(0, round2(max - nextCash)));
    setCash(cash === "" && nextCash === 0 ? "" : String(nextCash));
    setOnline(online === "" && nextOnline === 0 ? "" : String(nextOnline));
    // Pull payments back when the bill total shrinks. Reading cash/online here is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totals.grandTotal]);

  const purchases = useMemo(
    () => (invoices || [])
      .filter((i) => i.type === "purchase")
      .slice()
      .sort((a, b) => new Date(b.date) - new Date(a.date)),
    [invoices],
  );

  const resetForm = () => {
    setSupplierName("");
    setSupplierBillNo("");
    setLines([]);
    setGstEnabled(false);
    setGstRate(18);
    setCash("");
    setOnline("");
    setSelectedIds([]);
    setBillFile(null);
    setPendingFile(null);
    setStagedPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
    setProgress(0);
    setStage("");
    setVehicleNo("");
    setClearOpen(false);
    focusFirst();
  };

  const formIsBlank = (
    !supplierName.trim()
    && !supplierBillNo.trim()
    && !billFile
    && !pendingFile
    && !vehicleNo
    && !gstEnabled
    && !String(cash).trim()
    && !String(online).trim()
    && selectedIds.length === 0
    && lines.every(lineIsBlank)
  );

  const requestClear = () => {
    if (formIsBlank) {
      toast.message("Bill pehle se clear hai");
      return;
    }
    setClearOpen(true);
  };

  const confirmClear = () => {
    resetForm();
    toast.success("Bill clear ho gaya");
  };

  const cancelClear = () => setClearOpen(false);

  const save = async () => {
    if (saving) return;
    const name = supplierName.trim();
    if (!name) {
      toast.error("Supplier ka naam likhein.");
      supplierRef.current?.focus();
      return;
    }
    if (!draftItems.length) {
      toast.error("Kam se kam ek item likhein.");
      return;
    }
    const paid = round2((Number(cash) || 0) + (Number(online) || 0));
    if (paid - totals.grandTotal > 0.01) {
      toast.error("Cash aur online bill se zyada hai.");
      return;
    }
    const payments = [];
    if (Number(cash) > 0) payments.push({ mode: "cash", amount: Number(cash) });
    if (Number(online) > 0) payments.push({ mode: "online", amount: Number(online) });
    const frozen = selectedIds.length > 0;
    const subtotal = draftItems.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);
    const items = frozen
      ? [{ name: "Bill total", qty: 1, rate: round2(subtotal) }]
      : draftItems.map((it) => ({ name: it.name, qty: it.qty, rate: it.rate }));
    const stockRows = frozen ? [] : lines
      .filter((line) => line.name.trim() && Number(line.qty) > 0)
      .map((line) => ({
        name: line.name.trim(),
        code: line.code || "",
        company: line.company || "",
        size: line.size || "",
        unit: line.unit || "box",
        category: line.category || "",
        allowedUnits: line.allowedUnits || [],
        piecesPerBox: Math.max(1, Number(line.piecesPerBox) || 1),
        packQty: Number(line.packQty) > 0 ? Number(line.packQty) : 1,
        qty: Number(line.qty) || 0,
        price: lineRate(line),
      }));
    setSaving(true);
    try {
      const saved = await api.createPurchase({
        supplierName: name,
        supplierBillNo: supplierBillNo.trim(),
        gstEnabled,
        gstRate: gstEnabled ? gstRate : 0,
        items,
        payments,
        dispatchIds: selectedIds,
        ...(stockRows.length ? { stockRows, vehicleNo } : {}),
        ...(billFile ? {
          document: {
            filename: billFile.name,
            mimeType: billFile.mime,
            base64: billFile.base64,
          },
        } : {}),
      });
      await refresh();
      loadDispatches();
      toast.success(`${saved.invoiceNo || "Purchase"} save ho gaya.`);
      resetForm();
    } catch (err) {
      toast.error(err?.message || "Purchase save nahi hua.");
    } finally {
      setSaving(false);
    }
  };

  useHotkeys(SCOPES.PURCHASE, [
    { keys: KEYS.save, label: "Save purchase", handler: save, disabled: saving },
    { keys: KEYS.saveAlt, label: "Save purchase", handler: save, disabled: saving, hidden: true },
    { keys: KEYS.clearBill, label: "Purchase bill clear", handler: requestClear },
  ]);

  useHotkeyScope(SCOPES.CLEAR_PURCHASE, { exclusive: true, enabled: clearOpen });
  useHotkeys(SCOPES.CLEAR_PURCHASE, [
    { keys: KEYS.cancel, label: "Clear cancel", handler: cancelClear },
    {
      keys: "enter",
      label: "Clear confirm",
      allowInInput: true,
      handler: () => {
        if (document.activeElement?.getAttribute("data-testid") === "clear-purchase-cancel") {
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
    const timer = setTimeout(() => {
      document.querySelector('[data-testid="clear-purchase-confirm"]')?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [clearOpen]);

  const stopProgressTimer = () => {
    if (progressTimer.current) {
      clearInterval(progressTimer.current);
      progressTimer.current = null;
    }
  };

  useEffect(() => () => stopProgressTimer(), []);

  const readFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("File padh nahi paya."));
    reader.readAsDataURL(file);
  });

  const stageFile = async (file) => {
    if (!file || reading) return;
    const mime = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
    if (!mime) {
      toast.error("JPG, PNG, WEBP ya PDF choose karein.");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      toast.error("Bill file 6 MB se chhoti rakhein.");
      return;
    }
    try {
      const dataUrl = await readFile(file);
      const base64 = String(dataUrl).split(",")[1] || "";
      setBillFile({ name: file.name || "bill", mime, base64 });
      setPendingFile(file);
      setProgress(0);
      setStage("");
      setStagedPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return mime.startsWith("image/") ? URL.createObjectURL(file) : "";
      });
    } catch (err) {
      toast.error(err?.message || "File padh nahi paya.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const clearStaged = () => {
    stopProgressTimer();
    setPendingFile(null);
    setBillFile(null);
    setProgress(0);
    setStage("");
    setStagedPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
  };

  const startAiRamp = () => {
    const t0 = Date.now();
    const expectedMs = 22000;
    stopProgressTimer();
    progressTimer.current = setInterval(() => {
      const elapsed = Date.now() - t0;
      const frac = 1 - Math.exp(-elapsed / (expectedMs / 2.5));
      setProgress((p) => Math.max(p, Math.min(92, 25 + Math.round(frac * 67))));
    }, 250);
  };

  const runExtract = async () => {
    if (!billFile || !pendingFile || reading) return;
    setReading(true);
    setProgress(2);
    setStage("File padh rahe hain…");
    try {
      setProgress(15);
      setStage("Server pe bhej rahe hain…");
      await new Promise((r) => setTimeout(r, 120));
      setProgress(25);
      setStage("AI invoice padh raha hai…");
      startAiRamp();
      const draft = await api.extractPurchaseInvoice(billFile.base64, billFile.mime);
      stopProgressTimer();
      setProgress(95);
      setStage("Lines me add ho raha hai…");
      const nextLines = (draft.lines || [])
        .filter((line) => (line.name || "").trim() && Number(line.qty) > 0)
        .map((line, index) => {
          const unit = normalizeUnit(line.unit);
          const category = line.category || (unit === UNIT_PIECE ? "sanitaryware" : "tiles");
          const tile = catalogShowsSize({ unit, category });
          return {
            ...emptyRow(`p${Date.now()}-${index}`),
            name: String(line.name || "").slice(0, 120),
            code: line.code || "",
            company: line.company || "",
            size: tile ? (normalizeTileSize(line.size) || "") : (line.size || ""),
            unit,
            category,
            piecesPerBox: catalogShowsPpb({ unit, category })
              ? mapExtractedPiecesPerBox(unit, line.piecesPerBox)
              : 1,
            qty: String(line.qty),
            price: line.rate === 0 || line.rate ? String(line.rate) : "",
          };
        });
      const nextSupplier = clipText(draft.supplierName, 80);
      if (nextSupplier && (!supplierName.trim() || sameParty(supplierName, shop?.name))) {
        setSupplierName(nextSupplier);
      }
      if (draft.supplierBillNo && !supplierBillNo.trim()) {
        setSupplierBillNo(clipText(draft.supplierBillNo, 40));
      }
      setVehicleNo(formatVehicleNo(draft.vehicleNo));
      const rate = snapGst(draft.gstRate);
      setGstEnabled(rate > 0);
      if (rate > 0) setGstRate(rate);
      setLines(nextLines);
      setProgress(100);
      setStage("Ho gaya");
      setPendingFile(null);
      setStagedPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      toast.success(nextLines.length
        ? "Invoice padh li. Numbers check karke Save dabayein."
        : "Invoice se lines nahi mili. Details khud likhein.");
    } catch (err) {
      stopProgressTimer();
      setProgress(0);
      setStage("");
      toast.error(err?.message || "Invoice padh nahi payi.");
    } finally {
      stopProgressTimer();
      setReading(false);
    }
  };

  const balanceRaw = money(totals.grandTotal - ((Number(cash) || 0) + (Number(online) || 0)));
  const balance = Number.isFinite(balanceRaw) ? balanceRaw : 0;

  const closeBill = () => {
    setOpenBill(null);
    setDetail(null);
    setFilePreview(false);
    setFileUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
  };

  const downloadBillFile = () => {
    if (!fileUrl) return;
    const a = document.createElement("a");
    a.href = fileUrl;
    a.download = detail?.documentName || "bill";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const showBill = async (bill) => {
    setOpenBill(bill);
    setDetail(null);
    setFileUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
    try {
      const data = await api.getPurchaseDetail(bill.id);
      setDetail(data);
      if (data?.documentName) {
        const blob = await api.getPurchaseFile(bill.id);
        setFileUrl(URL.createObjectURL(blob));
      }
    } catch (err) {
      toast.error(err?.message || "Bill nahi khuli.");
    }
  };
  const orderedDispatches = useMemo(() => {
    return [...dispatches].sort((a, b) => {
      const aOpen = (a.links || []).length === 0 ? 0 : 1;
      const bOpen = (b.links || []).length === 0 ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      return new Date(b.date || 0) - new Date(a.date || 0);
    });
  }, [dispatches]);

  const linesFrozen = selectedIds.length > 0;
  const billedCount = orderedDispatches.filter((row) => (row.links || []).length > 0).length;
  const visibleDispatches = orderedDispatches.filter(
    (row) => showBilled || !(row.links || []).length || selectedIds.includes(row.id),
  );
  const supplierOptions = useMemo(() => {
    const byName = new Map();
    const put = (name, patch) => {
      const trimmed = String(name || "").trim();
      if (!trimmed) return null;
      const key = trimmed.toLowerCase();
      const prev = byName.get(key);
      const next = { ...prev, ...patch, id: prev?.id || patch.id || key, name: prev?.name || trimmed };
      byName.set(key, next);
      return key;
    };
    for (const person of customers || []) {
      put(person.name, {
        id: person.id,
        phone: person.phone || "",
        isContractor: !!person.isContractor,
        totalPending: Number(person.totalPending) || 0,
        storeCredit: Number(person.storeCredit) || 0,
        partyRole: person.isContractor ? "contractor" : "customer",
      });
    }
    const markSupplier = (name) => {
      const trimmed = String(name || "").trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      const prev = byName.get(key);
      if (prev) {
        byName.set(key, { ...prev, alsoSupplier: true });
        return;
      }
      put(trimmed, { partyRole: "supplier" });
    };
    for (const bill of purchases) markSupplier(bill.customerName);
    for (const row of dispatches) markSupplier(row.supplierName);
    return [...byName.values()].map((row) => {
      const labels = [];
      if (row.partyRole === "contractor") labels.push("Contractor");
      else if (row.partyRole === "customer") labels.push("Customer");
      if (row.partyRole === "supplier" || row.alsoSupplier) labels.push("Supplier");
      return { ...row, kindLabel: labels.join(" · ") };
    });
  }, [customers, purchases, dispatches]);

  const toggleDispatch = (id) => {
    setSelectedIds((prev) => (
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    ));
  };

  const linkedTo = (invoiceId) => dispatches.filter(
    (row) => (row.links || []).some((link) => link.invoiceId === invoiceId),
  );

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown} className="space-y-4 ds-fade sm:space-y-5" data-testid="purchase-page">
      <h1 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
        <ShoppingBag className="h-5 w-5" /> Purchase bill
      </h1>

      <section
        className={`ds-panel space-y-3 p-3.5 sm:p-4 ${dragOver ? "ring-2 ring-mint" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!reading) stageFile(e.dataTransfer?.files?.[0]);
        }}
      >
        <div className="grid items-end gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_auto]">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Supplier</span>
            <CustomerSearch
              ref={supplierRef}
              customers={supplierOptions}
              value={supplierName}
              onChangeText={(text) => setSupplierName(String(text || "").slice(0, 80))}
              onPick={(row) => setSupplierName(clipText(row?.name, 80))}
              onCreateNew={(text) => setSupplierName(clipText(text, 80))}
              placeholder="Name"
              inputTestId="purchase-supplier"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Bill no.</span>
            <input
              value={supplierBillNo}
              onChange={(e) => setSupplierBillNo(e.target.value)}
              className="ds-field w-full"
              placeholder="Unka bill number"
              maxLength={40}
            />
          </label>
          {!reading && !pendingFile && (
            <label
              data-testid="purchase-file-label"
              className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-border px-3 text-sm font-semibold text-ink hover:bg-canvas"
            >
              <Upload className="h-4 w-4" /> Upload
              <input
                ref={fileRef}
                data-testid="purchase-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
                className="hidden"
                data-flow-skip
                onChange={(e) => {
                  stageFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>

        {reading && (
          <div
            data-testid="purchase-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-ink">{stage || "Extracting…"}</span>
              <span className="shrink-0 font-mono font-semibold tabular-nums text-mint-dark" data-testid="purchase-progress-pct">{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
              <div className="h-full rounded-full bg-mint transition-[width] duration-300" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {pendingFile && !reading && (
          <div data-testid="purchase-file-staged" className="flex flex-wrap items-center gap-2 rounded-control border border-border px-3 py-2">
            {stagedPreview ? (
              <img src={stagedPreview} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
            ) : (
              <FileText className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{pendingFile.name}</span>
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control border border-border px-2.5 text-xs font-semibold text-ink hover:bg-canvas">
              <FileImage className="h-3.5 w-3.5" /> Change
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
                className="hidden"
                data-flow-skip
                onChange={(e) => {
                  stageFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              data-testid="purchase-extract-btn"
              data-flow-skip
              onClick={runExtract}
              className="inline-flex h-9 items-center gap-1.5 rounded-control bg-mint px-3 text-xs font-bold text-white hover:bg-mint-dark"
            >
              <Sparkles className="h-3.5 w-3.5" /> Extract
            </button>
            <button
              type="button"
              data-testid="purchase-file-clear"
              data-flow-skip
              onClick={clearStaged}
              className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-muted hover:bg-canvas hover:text-ink"
              aria-label="File hatao"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {billFile && !pendingFile && !reading && (
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <FileImage className="h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate">{billFile.name}</span>
            <button
              type="button"
              data-flow-skip
              onClick={() => setBillFile(null)}
              className="ml-auto rounded-control p-1 hover:text-ink"
              aria-label="Bill file hatao"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </section>

      {(visibleDispatches.length > 0 || dispatchError || billedCount > 0) && (
        <section className="ds-panel p-3.5 sm:p-4" data-testid="purchase-dispatch-list">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-ink">Link stock</h2>
            {billedCount > 0 && (
              <button
                type="button"
                data-flow-skip
                onClick={() => setShowBilled((open) => !open)}
                className="text-xs font-semibold text-ink-muted hover:text-ink"
              >
                {showBilled ? "Hide billed" : `Billed ${billedCount}`}
              </button>
            )}
          </div>
          {dispatchError && visibleDispatches.length === 0 ? (
            <p className="text-sm text-ink-muted">Stock ki list load nahi hui.</p>
          ) : (
            <ul className="max-h-44 divide-y divide-border overflow-y-auto">
              {visibleDispatches.map((row) => {
                const billed = (row.links || []).map((link) => link.invoiceNo).filter(Boolean);
                const paper = [row.challanNo, row.vehicleNo].filter(Boolean).join(" · ");
                return (
                  <li key={row.id}>
                    <label className="flex cursor-pointer items-center gap-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-mint"
                        data-testid={`dispatch-pick-${row.id}`}
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleDispatch(row.id)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">
                        {row.supplierName || "Supplier"}{paper ? ` · ${paper}` : ""}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                        {row.lineCount} · {row.qtyTotal}
                        {billed.length ? ` · ${billed.join(", ")}` : ""}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section>
        {linesFrozen ? (
          <div data-testid="purchase-lines-frozen" className="ds-panel overflow-hidden">
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] gap-3 border-b border-border px-3 py-2 text-xs font-semibold text-ink-muted">
              <span>Item</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Amount</span>
            </div>
            {lines.filter((line) => line.name.trim()).map((line) => (
              <div
                key={line.id}
                className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] gap-3 border-b border-border px-3 py-2 text-sm text-ink-muted last:border-0"
              >
                <span className="truncate">{line.name}</span>
                <span className="text-right tabular-nums">{line.qty}</span>
                <span className="text-right tabular-nums">{lineRate(line).toLocaleString("en-IN")}</span>
              </div>
            ))}
          </div>
        ) : (
          <div data-testid="purchase-lines-grid">
            <BulkGrid rows={lines} setRows={setLines} autofocus={false} />
          </div>
        )}
      </section>

      {hasItems && (
      <section className="ds-panel space-y-3 p-3.5 sm:p-4">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)]">
          <label className="inline-flex h-11 items-center gap-2 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={gstEnabled}
              onChange={(e) => setGstEnabled(e.target.checked)}
            />
            GST
          </label>
          {gstEnabled ? (
            <select
              value={gstRate}
              onChange={(e) => setGstRate(Number(e.target.value))}
              className="ds-field"
              aria-label="GST rate"
            >
              {GST_SLABS.filter((s) => s > 0).map((s) => (
                <option key={s} value={s}>{s}%</option>
              ))}
            </select>
          ) : (
            <span className="hidden lg:block" />
          )}
          <label className="block min-w-0 text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Cash</span>
            <NumberInput value={cash} onChange={(v) => setPayField("cash", v)} className="ds-field w-full min-w-0 text-right tabular-nums" />
          </label>
          <label className="block min-w-0 text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Online</span>
            <NumberInput value={online} onChange={(v) => setPayField("online", v)} className="ds-field w-full min-w-0 text-right tabular-nums" />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-4 text-sm tabular-nums">
            <span><span className="text-ink-muted">Bill </span><span className="font-semibold text-ink">{totals.grandTotal.toLocaleString("en-IN")}</span></span>
            <span><span className="text-ink-muted">Paid </span><span className="font-semibold text-ink">{totals.amountPaid.toLocaleString("en-IN")}</span></span>
            <span><span className="text-ink-muted">Baaki </span><span className="font-semibold text-ink">{Math.max(0, balance).toLocaleString("en-IN")}</span></span>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button
              type="button"
              data-testid="clear-purchase-btn"
              data-flow-skip
              onClick={requestClear}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-control border border-border px-3 text-sm font-semibold text-ink hover:bg-canvas"
            >
              <Eraser className="h-4 w-4" /> Clear <Kbd keys={KEYS.clearBill} />
            </button>
            <button
              type="button"
              data-flow-skip
              disabled={saving}
              onClick={save}
              className="ds-press inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-control bg-mint px-4 text-sm font-semibold text-white hover:bg-mint-dark disabled:opacity-60 sm:flex-none"
            >
              Save <Kbd keys={KEYS.save} tone="dark" />
            </button>
          </div>
        </div>
      </section>
      )}

      <div className="rounded-card border border-border bg-white" data-testid="purchase-bills">
        <button
          type="button"
          data-flow-skip
          onClick={() => setBillsOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          aria-expanded={billsOpen}
        >
          <span className="text-sm font-semibold text-ink">
            Purchase bills
            <span className="ml-2 font-medium text-slate-500">{purchases.length}</span>
          </span>
          <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${billsOpen ? "rotate-180" : ""}`} />
        </button>
        {billsOpen && (
          purchases.length === 0 ? (
            <p className="border-t border-border px-4 py-3 text-sm text-slate-500">Abhi koi purchase bill nahi.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-border overflow-y-auto border-t border-border text-sm">
              {purchases.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    data-testid={`purchase-bill-${p.id}`}
                    onClick={() => showBill(p)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-canvas/60"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{p.customerName || "Supplier"}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {dispatchWhen(p.date)}
                        {p.invoiceNo ? ` · ${p.invoiceNo}` : ""}
                        {p.siteNote ? ` · ${p.siteNote}` : ""}
                        {linkedTo(p.id).length > 0 ? " · Stock linked" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block font-semibold">{Number(p.grandTotal || 0).toLocaleString("en-IN")}</span>
                      <span className="block text-xs text-slate-500">baaki {Number(p.amountPending || 0).toLocaleString("en-IN")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
      </div>

      <AlertDialog open={clearVisible} onOpenChange={setClearOpen}>
        <AlertDialogContent data-testid="clear-purchase-dialog" onOpenAutoFocus={(e) => e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Bill clear karein?</AlertDialogTitle>
            <AlertDialogDescription>
              Supplier, lines, payment aur upload hui file hat jaayegi. Saved bills aur stock nahi mitenge.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="clear-purchase-cancel" className="gap-1.5">
              Cancel <Kbd keys={KEYS.cancel} />
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="clear-purchase-confirm"
              onClick={confirmClear}
              className="gap-1.5 bg-rose-600 hover:bg-rose-500"
            >
              Haan, clear karo <Kbd keys="enter" tone="dark" />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!openBill} onOpenChange={(open) => { if (!open) closeBill(); }}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>{openBill?.customerName || "Purchase bill"}</DialogTitle>
          {openBill && (
            <div className="space-y-4 text-sm">
              <div className="text-xs text-slate-500">
                {dispatchWhen(openBill.date)}
                {openBill.invoiceNo ? ` · ${openBill.invoiceNo}` : ""}
                {openBill.siteNote ? ` · Bill ${openBill.siteNote}` : ""}
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-control bg-canvas px-3 py-2 tabular-nums">
                <div>
                  <div className="text-xs text-slate-500">Bill</div>
                  <div className="font-semibold">{Number(openBill.grandTotal || 0).toLocaleString("en-IN")}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Paid</div>
                  <div className="font-semibold">{Number(openBill.amountPaid || 0).toLocaleString("en-IN")}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Baaki</div>
                  <div className="font-semibold">{Number(openBill.amountPending || 0).toLocaleString("en-IN")}</div>
                </div>
              </div>
              {openBill.gstEnabled && (
                <p className="text-xs text-slate-500">GST {Number(openBill.gstRate || 0)}% · {Number(openBill.gstAmount || 0).toLocaleString("en-IN")}</p>
              )}
              <div>
                <h3 className="mb-1 font-semibold text-ink">Linked stock</h3>
                {(detail?.dispatches || []).length === 0 ? (
                  <p className="text-slate-500">Is bill se koi stock nahi juda.</p>
                ) : (
                  <div className="space-y-3">
                    {detail.dispatches.map((row) => (
                      <div key={row.id}>
                        <p className="text-xs text-slate-500">
                          {[row.supplierName, row.challanNo, row.vehicleNo].filter(Boolean).join(" · ") || "Dispatch"}
                        </p>
                        <ul className="mt-1 space-y-1">
                          {(row.lines || []).map((line, idx) => (
                            <li key={`${row.id}-${idx}`} className="flex justify-between gap-3">
                              <span className="min-w-0 truncate">{line.name}{line.size ? ` · ${line.size}` : ""}</span>
                              <span className="shrink-0 tabular-nums">{line.qty} {line.unit}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {fileUrl && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="purchase-file-preview"
                    onClick={() => setFilePreview(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-control border border-border bg-canvas px-3 text-sm font-semibold text-ink hover:bg-mint-soft"
                  >
                    <Eye className="h-4 w-4" /> Preview
                  </button>
                  <button
                    type="button"
                    data-testid="purchase-file-download"
                    onClick={downloadBillFile}
                    className="inline-flex h-10 items-center gap-1.5 rounded-control border border-border bg-canvas px-3 text-sm font-semibold text-ink hover:bg-mint-soft"
                  >
                    <Download className="h-4 w-4" /> Download
                  </button>
                  <span className="min-w-0 truncate text-xs text-slate-500">{detail?.documentName}</span>
                </div>
              )}
              {detail && !detail.documentName && (
                <p className="text-slate-500">Is bill ki file save nahi hai.</p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {detail?.mimeType === "application/pdf" ? (
        <PdfViewerDialog
          url={filePreview ? fileUrl : ""}
          filename={detail?.documentName || "bill.pdf"}
          title={detail?.documentName || "Purchase bill"}
          onClose={() => setFilePreview(false)}
          revokeUrl={false}
          testId="purchase-file-frame"
        />
      ) : (
        <Dialog open={filePreview && !!fileUrl} onOpenChange={(open) => { if (!open) setFilePreview(false); }}>
          <DialogContent className="max-w-3xl">
            <DialogTitle className="truncate">{detail?.documentName || "Purchase bill"}</DialogTitle>
            {fileUrl && (
              <img
                src={fileUrl}
                alt={detail?.documentName || "Bill"}
                data-testid="purchase-file-frame"
                className="max-h-[70dvh] w-full rounded-control object-contain"
              />
            )}
            <button
              type="button"
              onClick={downloadBillFile}
              className="inline-flex h-10 items-center gap-1.5 self-start rounded-control border border-border bg-canvas px-3 text-sm font-semibold text-ink"
            >
              <Download className="h-4 w-4" /> Download
            </button>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
