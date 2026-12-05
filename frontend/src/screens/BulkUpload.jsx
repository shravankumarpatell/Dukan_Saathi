import React, { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import * as api from "@/services/api";
import { toast } from "sonner";
import { Upload, Check, Eraser, FileText, Sparkles, X, FileImage } from "lucide-react";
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
import BulkGrid from "@/components/BulkGrid";
import Kbd from "@/components/Kbd";
import PdfViewerDialog from "@/components/PdfViewerDialog";
import { usePdfPreview } from "@/hooks/usePdfPreview";
import { generateStockIntakePDF } from "@/services/billPdf";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { usePageFocus } from "@/hooks/usePageFocus";
import { SCOPES, KEYS } from "@/lib/keymap";
import { UNIT_BOX, UNIT_PIECE, catalogShowsPpb, catalogShowsSize, normalizeUnit } from "@/lib/units";
import { normalizeTileSize } from "@/lib/tileSizes";
import { mapExtractedPiecesPerBox } from "@/lib/bulkFill";

function clipText(value, limit) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

/** Shop standard: RJ19GE8363. Hyphens and spaces from the paper are removed. */
function formatVehicleNo(value) {
  const raw = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const match = raw.match(/[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2}/);
  return (match ? match[0] : raw).slice(0, 32);
}

function readSheetHeader(result) {
  return {
    supplierName: clipText(result?.supplierName, 80),
    challanNo: clipText(result?.challanNo, 40),
    vehicleNo: formatVehicleNo(result?.vehicleNo),
  };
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

/** Fill empty boxes. A supplier that is this shop is the buyer, so a new read may replace it. */
function applySheetHeader(header, fields) {
  const written = [];
  const currentSupplier = String(fields.supplierName || "").trim();
  const replaceSupplier = header.supplierName && (
    !currentSupplier || sameParty(currentSupplier, fields.shopName)
  );
  if (replaceSupplier) {
    fields.setSupplierName(header.supplierName);
    written.push(header.supplierName);
  }
  if (header.challanNo && !String(fields.challanNo || "").trim()) {
    fields.setChallanNo(header.challanNo);
    written.push(header.challanNo);
  }
  if (header.vehicleNo && !String(fields.vehicleNo || "").trim()) {
    fields.setVehicleNo(header.vehicleNo);
    written.push(header.vehicleNo);
  }
  return written.join(" · ");
}

export default function BulkUpload() {
  const { setDraft, draft, shop } = useApp();
  const { pdfUrl, filename: pdfFilename, showPdf, closePdf } = usePdfPreview();
  const [rows, setRows] = useState(() => []);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState("");
  const [pendingFile, setPendingFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [gridKey, setGridKey] = useState(0);
  const [supplierName, setSupplierName] = useState("");
  const [challanNo, setChallanNo] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  useEffect(() => {
    const next = formatVehicleNo(vehicleNo);
    if (next !== vehicleNo) setVehicleNo(next);
  }, [vehicleNo]);
  const [clearOpen, setClearOpen] = useState(false);
  const clearVisible = useVisibleOpen(clearOpen);
  const progressTimer = useRef(null);
  const lastSourceRef = useRef("");
  const pageRef = useRef(null);
  const focusRef = useRef(null);
  const visitedRef = useRef(false);

  // After draft confirm/cancel, remount the grid so Type cell gets autofocus again.
  const prevDraft = useRef(draft);
  useEffect(() => {
    if (prevDraft.current && !draft) {
      focusRef.current = null;
      visitedRef.current = false;
      setGridKey((k) => k + 1);
    }
    prevDraft.current = draft;
  }, [draft]);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  // Remember last focused grid control across keep-alive navigations.
  useEffect(() => {
    const root = pageRef.current;
    if (!root) return undefined;
    const onFocusIn = (e) => {
      const el = e.target?.closest?.("[data-rowid][data-field], [data-testid^='bulk-unit-']");
      if (!el || !root.contains(el)) return;
      focusRef.current = el;
      visitedRef.current = true;
    };
    root.addEventListener("focusin", onFocusIn);
    return () => root.removeEventListener("focusin", onFocusIn);
  }, []);

  const focusCaret = useCallback(() => {
    if (draft) return;
    const focusEl = (el) => {
      if (!el || typeof el.focus !== "function") return;
      try {
        el.focus({ focusVisible: true });
      } catch {
        el.focus();
      }
    };
    const saved = focusRef.current;
    if (visitedRef.current && saved && document.contains(saved)) {
      focusEl(saved);
      return;
    }
    focusEl(pageRef.current?.querySelector('[data-testid="dispatch-supplier"]'));
  }, [draft]);

  usePageFocus(focusCaret, { enabled: !draft && !pdfUrl, delay: 80 });

  const stopProgressTimer = () => {
    if (progressTimer.current) {
      clearInterval(progressTimer.current);
      progressTimer.current = null;
    }
  };
  useEffect(() => stopProgressTimer, []);

  /** Stage a file; extraction only starts when the user presses Extract. */
  const pickFile = (file) => {
    if (!file) return;
    const okType = file.type?.startsWith("image/") || file.type === "application/pdf" || /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
    if (!okType) return toast.error("Sirf JPG, PNG ya PDF chalega");
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    setFileName(file.name);
    setPendingFile(file);
    setProgress(0);
    setStage("");
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    pickFile(file);
  };

  const clearPending = () => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setFileName("");
    setPendingFile(null);
    setProgress(0);
    setStage("");
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (busy) return;
    pickFile(e.dataTransfer?.files?.[0]);
  };

  /**
   * Progress model: reading + upload are real steps; the AI call is a single
   * request with no server-side progress, so we ramp 25→92% on an easing curve
   * sized to a typical extraction and snap to 100% when the response lands.
   */
  const startAiRamp = () => {
    const t0 = Date.now();
    const EXPECTED_MS = 22000;
    stopProgressTimer();
    progressTimer.current = setInterval(() => {
      const elapsed = Date.now() - t0;
      const frac = 1 - Math.exp(-elapsed / (EXPECTED_MS / 2.5));
      setProgress((p) => Math.max(p, Math.min(92, 25 + Math.round(frac * 67))));
    }, 250);
  };

  const runExtract = async () => {
    const file = pendingFile;
    if (!file || busy) return;
    setBusy(true);
    setProgress(2);
    setStage("File padh rahe hain…");
    lastSourceRef.current = file.name;
    try {
      const base64 = await toBase64(file);
      setProgress(15);
      setStage("Server pe bhej rahe hain…");
      const mime = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");
      await new Promise((r) => setTimeout(r, 120));
      setProgress(25);
      setStage("AI products padh raha hai…");
      startAiRamp();
      const result = await api.extractStockSheet(base64.split(",")[1], mime);
      stopProgressTimer();
      setProgress(95);
      setStage("Grid me add ho rahe hain…");
      const extracted = result.rows || [];
      const header = readSheetHeader(result);
      const headerNote = applySheetHeader(header, {
        supplierName,
        challanNo,
        vehicleNo,
        shopName: shop?.name || "",
        setSupplierName,
        setChallanNo,
        setVehicleNo,
      });
      if (extracted.length === 0) {
        if (headerNote) {
          setProgress(100);
          setStage("Ho gaya");
          toast.message(`Products nahi mile. ${headerNote} likh diya.`);
          setTimeout(() => clearPending(), 500);
          return;
        }
        toast.error("Koi product nahi mila. Clearer photo try karein, ya grid me khud daalein.");
        return;
      }
      const idBase = Date.now();
      const mapped = extracted.map((r, i) => {
        const unit = normalizeUnit(r.unit);
        const category = r.category || (unit === UNIT_PIECE ? "sanitaryware" : "tiles");
        const tile = catalogShowsSize({ unit, category });
        return {
          id: idBase + i,
          ...r,
          unit,
          category,
          size: tile ? (normalizeTileSize(r.size) || "") : (r.size || ""),
          piecesPerBox: catalogShowsPpb({ unit, category }) ? mapExtractedPiecesPerBox(unit, r.piecesPerBox) : 1,
          price: r.price ?? "",
        };
      });
      setRows((prev) => {
        const kept = prev.filter((r) => r.name?.trim() || r.code?.trim() || r.qty?.toString().trim());
        return [...kept, ...mapped];
      });
      setProgress(100);
      setStage("Ho gaya");
      toast.success(
        headerNote
          ? `${mapped.length} items add hue · ${headerNote}`
          : `${mapped.length} items add hue — aur sheet bhi laga sakte hain`,
      );
      // Done: drop the staged file so the box is ready for the next sheet.
      setTimeout(() => clearPending(), 500);
    } catch (err) {
      stopProgressTimer();
      setProgress(0);
      setStage("");
      toast.error(
        err?.message ||
          "Extraction failed. Try a clearer photo, or check that Gemini is set up on the server.",
      );
    } finally {
      stopProgressTimer();
      setBusy(false);
    }
  };

  const resetPage = () => {
    clearPending();
    setRows([]);
    setSupplierName("");
    setChallanNo("");
    setVehicleNo("");
    setBusy(false);
    focusRef.current = null;
    visitedRef.current = false;
    setGridKey((k) => k + 1);
    setClearOpen(false);
  };

  const pageIsBlank = (
    rows.length === 0
    && !supplierName.trim()
    && !challanNo.trim()
    && !vehicleNo.trim()
    && !pendingFile
  );

  const requestClear = () => {
    if (busy) return;
    if (pageIsBlank) {
      toast.message("Stock pehle se clear hai");
      return;
    }
    setClearOpen(true);
  };

  const confirmClear = () => {
    resetPage();
    toast.success("Stock clear ho gaya");
  };

  const cancelClear = () => setClearOpen(false);

  const confirmBatch = useCallback(() => {
    const touched = rows.filter((r) =>
      r.name?.trim() || r.code?.trim() || r.company?.trim()
      || String(r.qty ?? "").trim() || String(r.price ?? "").trim()
      || String(r.size ?? "").trim() || String(r.piecesPerBox ?? "").trim()
    );
    if (touched.length === 0 || touched.some((r) => !r.name?.trim())) {
      return toast.error("Item ka naam daaliye");
    }
    const validRows = touched;

    const dispatch = {
      supplierName: supplierName.trim(),
      challanNo: challanNo.trim(),
      vehicleNo: formatVehicleNo(vehicleNo),
    };
    const who = dispatch.supplierName || dispatch.challanNo;
    setDraft({
      kind: "bulk_stock",
      dispatch,
      rows: validRows.map((r) => ({
        ...r,
        unit: normalizeUnit(r.unit),
        category: r.category || "",
        size: catalogShowsSize(r) ? (normalizeTileSize(r.size) || r.size || "") : (r.size || ""),
        piecesPerBox: catalogShowsPpb(r) ? (Number(r.piecesPerBox) || 1) : 1,
      })),
      title: "Confirm Bulk Stock Intake",
      subtitle: who
        ? `${validRows.length} products stock me add honge · ${who}`
        : `${validRows.length} products stock me add honge`,
      summaryRows: validRows.slice(0, 5).map((r) => ({
        label: r.name,
        new: `+${r.qty} ${normalizeUnit(r.unit) === UNIT_PIECE ? "pcs" : normalizeUnit(r.unit)}`,
      })),
      onCommitted: resetPage,
    });
  }, [rows, setDraft, preview, supplierName, challanNo, vehicleNo]);

  const reviewPdf = useCallback(() => {
    const filled = rows.filter((r) => r.name?.trim() || r.code?.trim() || r.qty?.toString().trim());
    if (filled.length === 0) return toast.error("Pehle kam se kam ek product daaliye");
    showPdf(generateStockIntakePDF({ shop, rows, sourceFile: lastSourceRef.current }, "bloburl"));
  }, [rows, shop, showPdf]);

  useHotkeyScope(SCOPES.BULK, { enabled: !pdfUrl && !clearOpen });
  useHotkeys(SCOPES.BULK, [
    { keys: KEYS.save, label: "Batch confirm karein", handler: confirmBatch, disabled: rows.length === 0 },
    { keys: KEYS.saveAlt, label: "Batch confirm karein", handler: confirmBatch, disabled: rows.length === 0, hidden: true },
    { keys: KEYS.preview, label: "Review PDF", handler: reviewPdf, disabled: rows.length === 0 },
    { keys: KEYS.clearBill, label: "Add Stock clear", handler: requestClear, disabled: busy },
  ]);

  useHotkeyScope(SCOPES.CLEAR_STOCK, { exclusive: true, enabled: clearOpen });
  useHotkeys(SCOPES.CLEAR_STOCK, [
    { keys: KEYS.cancel, label: "Clear cancel", handler: cancelClear },
    {
      keys: "enter",
      label: "Clear confirm",
      allowInInput: true,
      handler: () => {
        if (document.activeElement?.getAttribute("data-testid") === "clear-stock-cancel") {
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
      document.querySelector('[data-testid="clear-stock-confirm"]')?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [clearOpen]);

  const isPdf = (fileName || "").toLowerCase().endsWith(".pdf");

  return (
    <div ref={pageRef} className="space-y-4 ds-fade" data-testid="bulk-upload-page">
      <h1 className="font-display text-xl font-bold text-ink">Add stock</h1>

      <section
        className={`ds-panel space-y-3 p-3.5 sm:p-4 ${dragOver ? "ring-2 ring-mint" : ""}`}
        onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <div className="grid items-end gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto]">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Supplier</span>
            <input
              data-testid="dispatch-supplier"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              className="ds-field w-full"
              placeholder="Name"
              maxLength={80}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Challan no.</span>
            <input
              data-testid="dispatch-challan"
              value={challanNo}
              onChange={(e) => setChallanNo(e.target.value)}
              className="ds-field w-full"
              maxLength={40}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-ink-muted">Vehicle</span>
            <input
              data-testid="dispatch-vehicle"
              value={vehicleNo}
              onChange={(e) => setVehicleNo(formatVehicleNo(e.target.value))}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="RJ46UA0249"
              maxLength={32}
              className="ds-field w-full uppercase placeholder:normal-case"
            />
          </label>
          {!busy && !pendingFile && (
            <label
              data-testid="bulk-file-label"
              className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-border px-3 text-sm font-semibold text-ink hover:bg-canvas"
            >
              <Upload className="h-4 w-4" /> Upload
              <input
                data-testid="bulk-file-input"
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={onFile}
              />
            </label>
          )}
        </div>

        {busy && (
          <div
            data-testid="bulk-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-ink">{stage || "Extracting…"}</span>
              <span className="shrink-0 font-mono font-semibold tabular-nums text-mint-dark" data-testid="bulk-progress-pct">{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
              <div className="h-full rounded-full bg-mint transition-[width] duration-300" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {pendingFile && !busy && (
          <div data-testid="bulk-file-staged" className="flex flex-wrap items-center gap-2 rounded-control border border-border px-3 py-2">
            {preview && !isPdf ? (
              <img src={preview} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
            ) : (
              <FileText className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{fileName}</span>
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control border border-border px-2.5 text-xs font-semibold text-ink hover:bg-canvas">
              <FileImage className="h-3.5 w-3.5" /> Change
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={onFile} />
            </label>
            <button
              type="button"
              data-testid="bulk-extract-btn"
              onClick={runExtract}
              className="inline-flex h-9 items-center gap-1.5 rounded-control bg-mint px-3 text-xs font-bold text-white hover:bg-mint-dark"
            >
              <Sparkles className="h-3.5 w-3.5" /> Extract
            </button>
            <button
              type="button"
              data-testid="bulk-file-clear"
              onClick={clearPending}
              className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-muted hover:bg-canvas hover:text-ink"
              aria-label="File hatao"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </section>

      <BulkGrid key={gridKey} rows={rows} setRows={setRows} autofocus={false} />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          data-testid="clear-stock-btn"
          disabled={busy}
          onClick={requestClear}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-control border border-border px-3 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60"
        >
          <Eraser className="h-4 w-4" /> Clear <Kbd keys={KEYS.clearBill} />
        </button>
        <button
          type="button"
          data-testid="bulk-review-btn"
          onClick={reviewPdf}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-border px-4 text-sm font-semibold text-ink hover:bg-canvas"
        >
          <FileText className="h-4 w-4" /> Review <Kbd keys={KEYS.preview} />
        </button>
        <button
          type="button"
          data-testid="bulk-confirm-btn"
          onClick={confirmBatch}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-mint px-4 text-sm font-bold text-white hover:bg-mint-dark"
        >
          <Check className="h-4 w-4" /> Confirm <Kbd keys={KEYS.save} tone="dark" />
        </button>
      </div>

      <AlertDialog open={clearVisible} onOpenChange={setClearOpen}>
        <AlertDialogContent data-testid="clear-stock-dialog" onOpenAutoFocus={(e) => e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Stock clear karein?</AlertDialogTitle>
            <AlertDialogDescription>
              Supplier, challan, vehicle aur grid ki saari lines hat jaayengi. Jo stock pehle se save hai, woh nahi mitega.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="clear-stock-cancel" className="gap-1.5">
              Cancel <Kbd keys={KEYS.cancel} />
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="clear-stock-confirm"
              onClick={confirmClear}
              className="gap-1.5 bg-rose-600 hover:bg-rose-500"
            >
              Haan, clear karo <Kbd keys="enter" tone="dark" />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PdfViewerDialog url={pdfUrl} filename={pdfFilename} onClose={closePdf} title="Stock intake — review" />
    </div>
  );
}

function toBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}
