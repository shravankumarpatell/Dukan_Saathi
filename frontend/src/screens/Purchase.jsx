"use client";

import React, { useMemo, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import * as api from "@/services/api";
import NumberInput from "@/components/NumberInput";
import Kbd from "@/components/Kbd";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { useFormFlow } from "@/hooks/useFormFlow";
import { usePageFocus } from "@/hooks/usePageFocus";
import { SCOPES, KEYS } from "@/lib/keymap";
import { GST_SLABS, computeBillTotals, money } from "@/lib/calc";
import { toast } from "sonner";
import { FileImage, Plus, ShoppingBag, Trash2, Upload } from "lucide-react";

function blankLine() {
  return { id: `p${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "", qty: "", rate: "" };
}

function snapGst(rate) {
  const n = Number(rate) || 0;
  if (GST_SLABS.includes(n)) return n;
  return GST_SLABS.reduce((best, slab) => (Math.abs(slab - n) < Math.abs(best - n) ? slab : best), 0);
}

export default function Purchase() {
  const { invoices, refresh } = useApp();
  const [supplierName, setSupplierName] = useState("");
  const [supplierBillNo, setSupplierBillNo] = useState("");
  const [lines, setLines] = useState(() => [blankLine()]);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRate, setGstRate] = useState(18);
  const [cash, setCash] = useState("");
  const [online, setOnline] = useState("");
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const fileRef = useRef(null);
  const supplierRef = useRef(null);

  useHotkeyScope(SCOPES.PURCHASE);
  const { containerRef, handleKeyDown, focusFirst } = useFormFlow({});
  usePageFocus(focusFirst);

  const draftItems = useMemo(
    () => lines
      .filter((l) => l.name.trim() && Number(l.qty) > 0)
      .map((l) => ({
        name: l.name.trim(),
        qty: Number(l.qty) || 0,
        rate: Number(l.rate) || 0,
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

  const recent = useMemo(
    () => (invoices || [])
      .filter((i) => i.type === "purchase")
      .slice()
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 8),
    [invoices],
  );

  const setLine = (id, patch) => {
    setLines((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const resetForm = () => {
    setSupplierName("");
    setSupplierBillNo("");
    setLines([blankLine()]);
    setGstEnabled(false);
    setGstRate(18);
    setCash("");
    setOnline("");
    focusFirst();
  };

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
    const paid = money((Number(cash) || 0) + (Number(online) || 0));
    if (paid - totals.grandTotal > 0.01) {
      toast.error("Cash aur online bill se zyada hai.");
      return;
    }
    const payments = [];
    if (Number(cash) > 0) payments.push({ mode: "cash", amount: Number(cash) });
    if (Number(online) > 0) payments.push({ mode: "online", amount: Number(online) });
    setSaving(true);
    try {
      const saved = await api.createPurchase({
        supplierName: name,
        supplierBillNo: supplierBillNo.trim(),
        gstEnabled,
        gstRate: gstEnabled ? gstRate : 0,
        items: draftItems.map((it) => ({ name: it.name, qty: it.qty, rate: it.rate })),
        payments,
      });
      await refresh();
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
  ]);

  const onFile = async (file) => {
    if (!file || reading) return;
    const mime = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
    if (!mime) {
      toast.error("JPG, PNG, WEBP ya PDF choose karein.");
      return;
    }
    setReading(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("File padh nahi paya."));
        reader.readAsDataURL(file);
      });
      const base64 = String(dataUrl).split(",")[1] || "";
      const draft = await api.extractPurchaseInvoice(base64, mime);
      const nextLines = (draft.lines || [])
        .filter((l) => (l.name || "").trim() && Number(l.qty) > 0)
        .map((l) => ({
          id: `p${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: String(l.name || "").slice(0, 120),
          qty: String(l.qty),
          rate: String(l.rate ?? ""),
        }));
      if (draft.supplierName) setSupplierName(String(draft.supplierName).slice(0, 80));
      if (draft.supplierBillNo) setSupplierBillNo(String(draft.supplierBillNo).slice(0, 40));
      const rate = snapGst(draft.gstRate);
      setGstEnabled(rate > 0);
      if (rate > 0) setGstRate(rate);
      setLines(nextLines.length ? nextLines : [blankLine()]);
      toast.success(nextLines.length
        ? "Invoice padh li. Numbers check karke Save dabayein."
        : "Invoice se lines nahi mili. Details khud likhein.");
    } catch (err) {
      toast.error(err?.message || "Invoice padh nahi payi.");
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const balance = money(totals.grandTotal - ((Number(cash) || 0) + (Number(online) || 0)));

  return (
    <div ref={containerRef} onKeyDown={handleKeyDown} className="mx-auto max-w-3xl space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 font-display text-xl font-bold text-ink">
            <ShoppingBag className="h-5 w-5" /> Purchase bill
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Supplier ko diya hua paisa yahan likhein. Stock nahi badhta — maal Add Stock se aata hai.
          </p>
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
            className="hidden"
            data-flow-skip
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <button
            type="button"
            data-flow-skip
            disabled={reading}
            onClick={() => fileRef.current?.click()}
            className="ds-press inline-flex min-h-[44px] items-center gap-2 rounded-control border border-border bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-slate-50 disabled:opacity-60"
          >
            {reading ? <FileImage className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
            {reading ? "Padh rahe hain…" : "Upload invoice"}
          </button>
        </div>
      </div>

      <div className="ds-panel space-y-4 p-3.5 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-ink">Supplier</span>
            <input
              ref={supplierRef}
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              className="ds-field w-full"
              placeholder="Kajaria, dealer…"
              maxLength={80}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-ink">Their bill no.</span>
            <input
              value={supplierBillNo}
              onChange={(e) => setSupplierBillNo(e.target.value)}
              className="ds-field w-full"
              placeholder="Optional"
              maxLength={40}
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_5.5rem_6.5rem_2rem] gap-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Item</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Rate</span>
            <span />
          </div>
          {lines.map((line) => (
            // Phone: each line is a small card (name on top, qty / rate / remove below).
            <div
              key={line.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-xl border border-border bg-canvas/30 p-2.5 sm:grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_2rem] sm:border-0 sm:bg-transparent sm:p-0"
            >
              <input
                value={line.name}
                onChange={(e) => setLine(line.id, { name: e.target.value })}
                className="ds-field col-span-3 w-full sm:col-span-1"
                placeholder="Item name"
                maxLength={120}
              />
              <NumberInput
                value={line.qty}
                onChange={(v) => setLine(line.id, { qty: v })}
                placeholder="Qty"
                className="ds-field w-full text-right tabular-nums"
              />
              <NumberInput
                value={line.rate}
                onChange={(v) => setLine(line.id, { rate: v })}
                placeholder="Rate ₹"
                className="ds-field w-full text-right tabular-nums"
              />
              <button
                type="button"
                data-flow-skip
                aria-label="Remove line"
                onClick={() => setLines((rows) => (rows.length === 1 ? [blankLine()] : rows.filter((r) => r.id !== line.id)))}
                className="inline-flex h-11 w-11 items-center justify-center rounded-control text-slate-400 hover:bg-rose-50 hover:text-rose-600 sm:h-9 sm:w-8"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            data-flow-skip
            onClick={() => setLines((rows) => [...rows, blankLine()])}
            className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-mint-dark lg:min-h-0"
          >
            <Plus className="h-4 w-4" /> Add line
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={gstEnabled}
              onChange={(e) => setGstEnabled(e.target.checked)}
            />
            GST
          </label>
          {gstEnabled && (
            <select
              value={gstRate}
              onChange={(e) => setGstRate(Number(e.target.value))}
              className="ds-field"
            >
              {GST_SLABS.filter((s) => s > 0).map((s) => (
                <option key={s} value={s}>{s}%</option>
              ))}
            </select>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-ink">Cash paid</span>
            <NumberInput value={cash} onChange={setCash} className="ds-field w-full text-right tabular-nums" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-ink">Online paid</span>
            <NumberInput value={online} onChange={setOnline} className="ds-field w-full text-right tabular-nums" />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-control bg-canvas px-3 py-2 text-sm tabular-nums">
          <div>
            <div className="text-xs text-slate-500">Bill</div>
            <div className="font-semibold">{totals.grandTotal.toLocaleString("en-IN")}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Paid</div>
            <div className="font-semibold">{totals.amountPaid.toLocaleString("en-IN")}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Baaki</div>
            <div className="font-semibold">{Math.max(0, balance).toLocaleString("en-IN")}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Jo cash/online yahan likha, aaj ke drawer se katega. Baaki supplier ke udhaar mein rahega.
          </p>
          <button
            type="button"
            data-flow-skip
            disabled={saving}
            onClick={save}
            className="ds-press inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-mint px-4 py-2.5 text-sm font-semibold text-white hover:bg-mint-dark disabled:opacity-60 sm:w-auto"
          >
            Save purchase <Kbd keys={KEYS.save} tone="dark" />
          </button>
        </div>
      </div>

      {recent.length > 0 && (
        <div className="rounded-card border border-border bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-ink">Recent purchases</h2>
          <ul className="divide-y divide-border text-sm">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="font-medium text-ink">{p.customerName || "Supplier"}</div>
                  <div className="text-xs text-slate-500">
                    {p.invoiceNo}
                    {p.siteNote ? ` · ${p.siteNote}` : ""}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold">{Number(p.grandTotal || 0).toLocaleString("en-IN")}</div>
                  <div className="text-xs text-slate-500">paid {Number(p.amountPaid || 0).toLocaleString("en-IN")}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
