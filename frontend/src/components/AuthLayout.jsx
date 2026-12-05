import React from "react";
import { Zap, ScanLine, ReceiptIndianRupee, Users, Smartphone, Loader2, Store } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";

const FEATURES = [
  { icon: ReceiptIndianRupee, t: "GST-ready bills", d: "Clean PDFs, split payments, share on WhatsApp." },
  { icon: Users, t: "Udhari, tracked", d: "Who owes what — never lost in a notebook." },
  { icon: ScanLine, t: "Stock from a photo", d: "Supplier sheet in, catalog out." },
  { icon: Zap, t: "Fast at the counter", d: "Keyboard on desktop, thumb-friendly on phone." },
  { icon: Smartphone, t: "Install like an app", d: "Works from your home screen." },
];

/** Hard-coded colours on purpose: this mock must look the same in light and dark. */
function BillMock() {
  const rows = [
    ["R-Black tile", "140.5 sq.ft", "₹ 9,835"],
    ["Basin 18\"", "1 pc", "₹ 2,450"],
    ["Tile adhesive", "6 bag", "₹ 2,100"],
  ];
  return (
    <div className="relative mx-auto w-full max-w-[18rem] select-none" aria-hidden="true">
      <div className="ds-float rounded-2xl bg-[#ffffff] p-4 text-[#1b365d] shadow-[0_30px_60px_-15px_rgba(0,0,0,0.55)] ring-1 ring-black/5 [--r:-3deg]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563eb] text-[#ffffff]">
              <Store className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="text-[11px] font-bold">Sharma Tiles</p>
              <p className="text-[9px] text-[#64748b]">Bill #1042 · Aaj</p>
            </div>
          </div>
          <span className="rounded-full bg-[#dbeafe] px-2 py-0.5 text-[9px] font-bold text-[#1d4ed8]">GST</span>
        </div>
        <div className="mt-3 space-y-1.5 border-t border-dashed border-[#cbd5e1] pt-3">
          {rows.map(([n, q, a]) => (
            <div key={n} className="flex items-baseline justify-between gap-2 text-[10.5px]">
              <span className="min-w-0 flex-1 truncate font-medium">{n}</span>
              <span className="text-[#64748b]">{q}</span>
              <span className="w-[4.2rem] text-right font-semibold tabular-nums">{a}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between rounded-xl bg-[#eff6ff] px-3 py-2">
          <span className="text-[10px] font-semibold text-[#64748b]">Total</span>
          <span className="font-display text-base font-bold tabular-nums">₹ 14,385</span>
        </div>
      </div>
      <div className="ds-float-slow absolute -right-5 -top-4 rounded-full bg-[#10b981] px-3 py-1 text-[11px] font-bold text-[#ffffff] shadow-lg [--r:6deg]">
        Paid ✓
      </div>
      <div className="ds-float absolute -bottom-4 -left-5 rounded-xl bg-[#fbbf24] px-3 py-1.5 text-[11px] font-bold text-[#451a03] shadow-lg [--r:-5deg]">
        Udhari ₹ 4,200
      </div>
    </div>
  );
}

function BrandMark({ className = "" }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] text-[#ffffff] shadow-lg shadow-blue-900/40 ring-1 ring-white/20">
        <Store className="h-6 w-6" />
      </span>
      <span className="font-display text-xl font-semibold tracking-tight text-white">DukanSaathi</span>
    </div>
  );
}

/**
 * Immersive auth shell. Phone: hero on top, card rises from the bottom.
 * Tablet/desktop: hero left (bill mock + features), glass card right.
 * The hero is always navy (brand), whatever the theme.
 */
export default function AuthLayout({ children }) {
  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-[#0a1730] text-white md:flex-row">
      {/* Background: drifting colour blobs + faint grid */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="ds-aurora absolute -left-24 -top-24 h-[26rem] w-[26rem] rounded-full bg-[#2563eb]/45 blur-[90px]" />
        <div className="ds-aurora absolute -bottom-32 right-[-6rem] h-[28rem] w-[28rem] rounded-full bg-[#06b6d4]/25 blur-[100px] [animation-delay:-6s]" />
        <div className="ds-aurora absolute left-1/3 top-1/2 h-72 w-72 rounded-full bg-[#7c3aed]/25 blur-[100px] [animation-delay:-11s]" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            maskImage: "radial-gradient(ellipse at center, #000 30%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(ellipse at center, #000 30%, transparent 75%)",
          }}
        />
      </div>

      <div className="absolute right-4 top-[calc(1rem+env(safe-area-inset-top,0px))] z-20">
        <ThemeToggle tone="chrome" className="ds-tap" />
      </div>

      {/* Hero */}
      <section className="relative z-10 flex flex-1 flex-col justify-between px-6 pb-6 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] md:justify-center md:gap-10 md:px-10 md:py-12 lg:px-16">
        <BrandMark />

        <div className="mt-6 md:mt-0">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-[#93c5fd]">
            Tile · Sanitary · Hardware
          </p>
          <h1 className="mt-3 font-display text-[1.85rem] font-semibold leading-[1.12] tracking-tight sm:text-4xl lg:text-5xl">
            Poori dukaan,
            <br />
            <span className="bg-gradient-to-r from-[#93c5fd] to-[#67e8f9] bg-clip-text text-transparent">ek screen par.</span>
          </h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-white/65">
            Bill banao, stock dekho, udhari vasool karo — bina hisaab ki copy ke.
          </p>
        </div>

        {/* Bill mock: tall screens and up */}
        <div className="my-6 hidden [@media(min-height:720px)]:block md:my-0 md:block md:py-4">
          <BillMock />
        </div>

        {/* Feature chips: scroll sideways on phones, list on desktop */}
        <div className="ds-hscroll -mx-6 px-6 pb-1 md:hidden">
          {FEATURES.map((f) => (
            <span
              key={f.t}
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 backdrop-blur"
            >
              <f.icon className="h-3.5 w-3.5 text-[#93c5fd]" /> {f.t}
            </span>
          ))}
        </div>
        <ul className="hidden max-w-md space-y-3.5 md:block">
          {FEATURES.slice(0, 3).map((f) => (
            <li key={f.t} className="flex items-start gap-3">
              <span className="rounded-xl bg-white/10 p-2 text-[#93c5fd] ring-1 ring-white/10">
                <f.icon className="h-4 w-4" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{f.t}</span>
                <span className="block text-sm text-white/55">{f.d}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Sign-in card */}
      <section className="relative z-10 flex items-end justify-center md:w-[44%] md:max-w-xl md:items-center md:p-8 lg:p-12">
        <div className="ds-sheet-up w-full rounded-t-[1.75rem] border border-b-0 border-white/10 bg-panel/95 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] text-ink shadow-[0_-20px_60px_-20px_rgba(0,0,0,0.6)] backdrop-blur-xl md:max-w-md md:rounded-3xl md:border-b md:p-8 md:shadow-2xl">
          {children}
        </div>
      </section>
    </div>
  );
}

export function GoogleButton({ onClick, disabled, label = "Continue with Google" }) {
  return (
    <button
      type="button"
      data-testid="google-login-btn"
      onClick={onClick}
      disabled={disabled}
      className="ds-press group relative flex h-14 w-full items-center justify-center gap-3 rounded-2xl border border-[#dadce0] bg-[#ffffff] px-4 text-[15px] font-semibold text-[#1f1f1f] shadow-[0_6px_20px_-6px_rgba(37,99,235,0.45)] transition-shadow hover:shadow-[0_10px_28px_-6px_rgba(37,99,235,0.6)] disabled:opacity-70"
    >
      {disabled ? (
        <Loader2 className="h-5 w-5 animate-spin text-[#2563eb]" />
      ) : (
        <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
      )}
      {disabled ? "Opening Google…" : label}
    </button>
  );
}
