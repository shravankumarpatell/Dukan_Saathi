"use client";

import { useEffect, useState } from "react";
import { Download, FileText } from "lucide-react";
import { getSharedBill } from "@/services/api";
import { billPdfFilename, generateBillPDF } from "@/services/billPdf";
import { money } from "@/lib/calc";

/**
 * Customer page for a bill link. Rebuilds the PDF in the browser from the saved bill.
 */
export default function PublicBill({ token }) {
  const [status, setStatus] = useState(token ? "loading" : "error");
  const [message, setMessage] = useState(token ? "" : "This invoice link is not valid.");
  const [pdfUrl, setPdfUrl] = useState("");
  const [filename, setFilename] = useState("invoice.pdf");
  const [heading, setHeading] = useState("Invoice");
  const [total, setTotal] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const prev = document.title;
    document.title = heading || "Invoice";
    return () => {
      document.title = prev;
    };
  }, [heading]);

  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    const prev = meta.getAttribute("content");
    meta.setAttribute("content", "noindex, nofollow");
    return () => {
      if (created) meta.remove();
      else if (prev == null) meta.removeAttribute("content");
      else meta.setAttribute("content", prev);
    };
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    let blobUrl = "";
    setStatus("loading");
    setMessage("");
    setPdfUrl("");

    (async () => {
      try {
        const data = await getSharedBill(token);
        const invoice = data?.invoice || {};
        const shop = data?.shop || {};
        const customer = {
          name: invoice.customerName || "",
          phone: invoice.customerPhone || "",
          isContractor: !!invoice.isContractor,
          siteNote: invoice.siteNote || "",
        };
        const blob = generateBillPDF({ shop, invoice, customer }, "blob");
        blobUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        const file = billPdfFilename({ invoice, customer });
        setFilename(file);
        setPdfUrl(blobUrl);
        setHeading(invoice.invoiceNo ? `${shop.name || "Invoice"} · ${invoice.invoiceNo}` : (shop.name || "Invoice"));
        const amount = invoice.type === "return" ? invoice.refundTotal : invoice.grandTotal;
        setTotal(money(amount));
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setMessage(
          err?.isNetwork
            ? "Could not load this invoice. Check the internet and try again."
            : "This invoice link is not valid.",
        );
      }
    })();

    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [token, attempt]);

  const download = () => {
    if (!pdfUrl) return;
    const a = document.createElement("a");
    a.href = pdfUrl;
    a.download = filename || "invoice.pdf";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-canvas text-ink" data-testid="public-bill">
      <header className="ds-glass sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint text-white">
            <FileText className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold text-ink">{heading}</p>
            {total ? <p className="text-sm font-semibold text-mint-dark">Total {total}</p> : null}
          </div>
        </div>
        {status === "ready" ? (
          <button
            type="button"
            onClick={download}
            data-testid="public-bill-download"
            className="ds-press inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-control bg-mint px-4 py-2 text-sm font-semibold text-white hover:bg-mint-dark max-sm:hidden"
          >
            <Download className="h-4 w-4" />
            Download
          </button>
        ) : null}
      </header>

      {status === "loading" ? (
        <div className="mx-auto w-full max-w-md flex-1 space-y-3 px-4 py-8" role="status" aria-label="Opening invoice">
          <div className="ds-skeleton h-6 w-1/2" />
          <div className="ds-skeleton h-64 w-full" />
          <div className="ds-skeleton h-4 w-2/3" />
          <p className="pt-2 text-center text-sm text-ink-muted">Opening invoice…</p>
        </div>
      ) : null}

      {status === "error" ? (
        <div className="flex flex-1 items-center justify-center px-4">
          <div className="ds-panel w-full max-w-md p-6 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-600">
              <FileText className="h-6 w-6" />
            </span>
            <p className="font-display text-lg font-bold text-ink">{message}</p>
            {token ? (
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="ds-press mt-4 min-h-[44px] rounded-control bg-mint px-5 py-2 text-sm font-semibold text-white hover:bg-mint-dark"
              >
                Try again
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {status === "ready" && pdfUrl ? (
        <>
          <iframe
            title={filename}
            src={pdfUrl}
            data-testid="public-bill-frame"
            className="min-h-[70dvh] w-full flex-1 border-0 bg-white pb-24 sm:pb-0"
          />
          {/* Phones often render only page 1 of an inline PDF, so the download button stays in thumb reach. */}
          <div className="ds-glass fixed inset-x-0 bottom-0 z-20 border-t border-border px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 sm:hidden">
            <button
              type="button"
              onClick={download}
              data-testid="public-bill-download-mobile"
              className="ds-press flex h-12 w-full items-center justify-center gap-2 rounded-control bg-mint font-semibold text-white shadow-md"
            >
              <Download className="h-5 w-5" /> Download PDF
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
