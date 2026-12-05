"use client";

import React, { useCallback, useEffect, useState } from "react";
import AppLink from "@/components/AppLink";
import AppNavLink from "@/components/AppNavLink";
import { useNavigate } from "@/hooks/useNavigate";
import { usePathname } from "@/context/AppHistoryContext";
import { useApp } from "@/context/AppContext";
import DraftCard from "@/components/DraftCard";
import CommandPalette from "@/components/CommandPalette";
import ShortcutHelp from "@/components/ShortcutHelp";
import Kbd from "@/components/Kbd";
import { useGlobalHotkeys } from "@/hooks/useHotkeys";
import { useHotkeyContext } from "@/context/HotkeyContext";
import { NAV_ITEMS, KEYS } from "@/lib/keymap";
import { LayoutDashboard, Package, Plus, Keyboard, Search, Users, Menu } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import MoreSheet, { MORE_ROUTES } from "@/components/MoreSheet";
import { AppUpdateBanner } from "@/components/AppUpdateNotice";

/* ─── Phone bottom bar: Home · Stock · [New Bill] · Udhari · More ─── */
const MOBILE_LEFT = [
  { to: "/", label: "Home", icon: LayoutDashboard, end: true },
  { to: "/inventory", label: "Stock", icon: Package },
];
const MOBILE_RIGHT = [
  { to: "/customers", label: "Udhari", icon: Users },
];

const mobileNavCls = () =>
  "ds-press group flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold";

function NavPill({ icon: Icon, label, active }) {
  return (
    <>
      <span
        className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
          active ? "bg-mint-soft text-mint-dark" : "text-ink-muted"
        }`}
      >
        <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.4 : 2} />
      </span>
      <span className={active ? "text-ink" : "text-ink-muted"}>{label}</span>
    </>
  );
}

/* Tablet icon rail (768–1023px) */
const railCls = ({ isActive }) =>
  `group relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
    isActive ? "bg-white/15 text-white" : "text-white/55 hover:bg-white/10 hover:text-white"
  }`;

const sidebarNavCls = ({ isActive }) =>
  `ds-sidebar-link flex items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium tracking-tight transition-all border-l-[3px] ${
    isActive
      ? "border-mint bg-white/10 text-white"
      : "border-transparent text-white/55 hover:bg-white/[0.06] hover:text-white"
  }`;

export default function Layout({ children }) {
  const { shop, user } = useApp();
  const pathname = usePathname();
  const navigate = useNavigate();
  const { getActiveBindings } = useHotkeyContext();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpBindings, setHelpBindings] = useState([]);
  const [moreOpen, setMoreOpen] = useState(false);

  // Flag "keyboard is open" on <html> so the bottom nav can step aside (phones only).
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let maxH = window.innerHeight;
    const check = () => {
      maxH = Math.max(maxH, window.innerHeight);
      const vv = window.visualViewport;
      const h = Math.min(window.innerHeight, vv ? vv.height : window.innerHeight);
      const open = window.innerWidth < 768 && maxH - h > 150;
      document.documentElement.classList.toggle("kb-open", open);
    };
    const vv = window.visualViewport;
    window.addEventListener("resize", check);
    vv?.addEventListener("resize", check);
    return () => {
      window.removeEventListener("resize", check);
      vv?.removeEventListener("resize", check);
      document.documentElement.classList.remove("kb-open");
    };
  }, []);
  const moreActive = MORE_ROUTES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // Snapshot the live stack before the help dialog pushes its own scope on top.
  const openHelp = useCallback(() => {
    setHelpBindings(getActiveBindings());
    setHelpOpen(true);
  }, [getActiveBindings]);

  useGlobalHotkeys([
    { keys: KEYS.palette, label: "Search anywhere", handler: () => setPaletteOpen(true), allowInInput: true },
    { keys: KEYS.help, label: "Shortcut help", handler: openHelp },

    { keys: KEYS.gotoDashboard, label: "Dashboard", handler: () => navigate("/") },
    { keys: KEYS.gotoBill, label: "New bill", handler: () => navigate("/bill") },
    { keys: KEYS.gotoSlab, label: "Slab estimate", handler: () => navigate("/slab") },
    { keys: KEYS.gotoStock, label: "Stock", handler: () => navigate("/inventory") },
    { keys: KEYS.gotoHistory, label: "Bill history", handler: () => navigate("/history") },
    { keys: KEYS.gotoReturns, label: "Returns", handler: () => navigate("/returns") },
    { keys: KEYS.gotoBulk, label: "Add stock", handler: () => navigate("/bulk") },
    { keys: KEYS.gotoPurchase, label: "Purchase bill", handler: () => navigate("/purchase") },
    { keys: KEYS.gotoCustomers, label: "Udhari & Customers", handler: () => navigate("/customers") },
    { keys: KEYS.gotoChat, label: "AI Saathi", handler: () => navigate("/chat") },
    { keys: KEYS.gotoAnalytics, label: "Analytics", handler: () => navigate("/analytics") },

    { keys: KEYS.gotoExpense, label: "Add expense", handler: () => navigate("/?focus=expense"), allowInInput: true },
    { keys: KEYS.sqftCalc, label: "Sq-ft calculator", handler: () => navigate("/?focus=sqft"), allowInInput: true },
    { keys: KEYS.gotoUdhari, label: "Record udhari payment", handler: () => navigate("/customers?tab=udhari&focus=payment") },
    { keys: KEYS.gotoSettings, label: "Settings", handler: () => navigate("/settings") },
  ]);

  return (
    <div className="relative min-h-screen ds-mesh">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-mint focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      {/* ════════════════════════════════════════════════════════════
          DESKTOP SIDEBAR — only visible at lg: (≥1024px)
         ════════════════════════════════════════════════════════════ */}
      <aside className="ds-glass-dark fixed inset-y-0 left-0 z-30 hidden w-[260px] flex-col lg:flex" aria-label="Primary">
        {/* Shop branding */}
        <div className="border-b border-white/10 px-5 py-5">
          <AppLink href="/" className="block">
            <h1 className="font-display text-lg font-semibold tracking-tight text-white truncate">
              {shop?.name || "DukanSaathi"}
            </h1>
            <p className="mt-1 text-[11px] font-medium uppercase tracking-widest text-white/40">Ledger · Stock · Udhari</p>
          </AppLink>
        </div>

        {/* Main nav links — each shows its own key, Tally style */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
          {NAV_ITEMS.map((n) => (
            <AppNavLink key={n.to} href={n.to} end={n.end} className={sidebarNavCls}>
              {({ isActive }) => (
                <>
                  <n.icon className="h-4 w-4 shrink-0 opacity-80" />
                  <span className="flex-1">{n.label}</span>
                  <Kbd keys={n.keys} tone="dark" />
                </>
              )}
            </AppNavLink>
          ))}
        </nav>

        {/* Profile opens Settings. Sign out lives on that page. */}
        <div className="border-t border-white/10 px-3 py-3">
          <AppLink
            href="/settings"
            data-testid="settings-link"
            className={`flex items-center gap-3 rounded-control px-3 py-2.5 transition-colors ${
              pathname === "/settings"
                ? "bg-white/10 text-white"
                : "text-white/80 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white">
              {(user?.name || "S").charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user?.name || user?.email || "User"}</p>
              <p className="truncate text-[11px] text-white/40">{user?.phone || user?.email || ""}</p>
            </div>
            <Kbd keys={KEYS.gotoSettings} tone="dark" />
          </AppLink>
        </div>
      </aside>

      {/* ════════════════════════════════════════════════════════════
          TABLET ICON RAIL — 768–1023px
         ════════════════════════════════════════════════════════════ */}
      <aside className="ds-glass-dark fixed inset-y-0 left-0 z-30 hidden w-[72px] flex-col items-center py-3 md:flex lg:hidden" aria-label="Primary">
        <AppLink
          href="/"
          aria-label={shop?.name || "DukanSaathi"}
          title={shop?.name || "DukanSaathi"}
          className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-mint font-display text-lg font-bold text-white"
        >
          {(shop?.name || "D").charAt(0).toUpperCase()}
        </AppLink>
        <nav className="flex flex-1 flex-col items-center gap-1 overflow-y-auto py-1">
          {NAV_ITEMS.map((n) => (
            <AppNavLink key={n.to} href={n.to} end={n.end} title={n.label} aria-label={n.label} className={railCls}>
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute -left-3 h-6 w-1 rounded-r-full bg-mint" />}
                  <n.icon className="h-5 w-5" />
                </>
              )}
            </AppNavLink>
          ))}
        </nav>
        <AppLink
          href="/settings"
          title="Settings"
          aria-label="Settings"
          className={`flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white ${
            pathname === "/settings" ? "bg-mint" : "bg-white/15 hover:bg-white/25"
          }`}
        >
          {(user?.name || "S").charAt(0).toUpperCase()}
        </AppLink>
      </aside>

      {/* ════════════════════════════════════════════════════════════
          MAIN CONTENT AREA
         ════════════════════════════════════════════════════════════ */}
      <div
        className={
          pathname === "/chat"
            ? "flex h-[100dvh] flex-col overflow-hidden md:ml-[72px] lg:ml-[260px]"
            : "md:ml-[72px] lg:ml-[260px]"
        }
      >
        {/* ── Phone sticky header ── */}
        <header className="ds-glass sticky top-0 z-20 flex items-center justify-between gap-3 px-4 pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] md:hidden">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <AppLink href="/" data-testid="shop-name-header" className="hover:text-ink">
                {shop?.name || "DukanSaathi"}
              </AppLink>
            </p>
            <p className="truncate font-display text-[19px] font-semibold leading-tight tracking-tight text-ink">
              {getPageTitle(pathname)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="open-palette-mobile-btn"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search"
              className="ds-tap flex items-center justify-center rounded-full border border-border bg-card text-ink-muted hover:text-ink"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <ThemeToggle className="ds-tap" />
          </div>
        </header>

        {/* ── Tablet + desktop top bar ── */}
        <header className="ds-glass sticky top-0 z-20 hidden items-center justify-between px-6 py-3.5 md:flex lg:px-8">
          <p className="font-display text-[15px] font-semibold tracking-tight text-ink capitalize">
            {getPageTitle(pathname)}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid="open-palette-header-btn"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 rounded-control border border-border bg-canvas/40 px-3 py-1.5 text-sm text-ink-muted transition-colors hover:border-mint/40 hover:text-ink"
            >
              <Search className="h-3.5 w-3.5" />
              Search
              <Kbd keys={KEYS.palette} />
            </button>
            <ThemeToggle />
            <button
              onClick={openHelp}
              className="hidden items-center gap-1.5 rounded-control px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink lg:flex"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-4 w-4" /> <Kbd keys={KEYS.help} />
            </button>
          </div>
        </header>

        {/* ── Page content ── */}
        <main
          id="main-content"
          className={
            pathname === "/chat"
              ? "mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden px-3 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] pt-2 md:px-6 md:pb-4 lg:max-w-none lg:px-8 lg:pt-4"
              : "mx-auto w-full max-w-3xl px-4 pb-nav pt-4 md:px-6 md:pb-10 lg:max-w-none lg:px-8 lg:pt-7"
          }
        >
          {pathname !== "/settings" && <AppUpdateBanner />}
          {children}
        </main>
      </div>

      {/* ════════════════════════════════════════════════════════════
          PHONE BOTTOM NAV — below md (768px)
         ════════════════════════════════════════════════════════════ */}
      <nav data-kb-hide className="ds-glass fixed inset-x-0 bottom-0 z-40 pb-safe md:hidden" aria-label="Mobile">
        <div className="mx-auto flex max-w-lg items-end justify-around px-2 pt-1.5 pb-1.5">
          {MOBILE_LEFT.map((n) => (
            <AppNavLink key={n.to} href={n.to} end={n.end} data-testid={`mnav-${n.label.toLowerCase()}`} className={mobileNavCls}>
              {({ isActive }) => <NavPill icon={n.icon} label={n.label} active={isActive} />}
            </AppNavLink>
          ))}

          {/* Centre raised + button → New Bill */}
          <div className="flex flex-1 justify-center">
            <AppNavLink
              href="/bill"
              data-testid="new-bill-fab"
              aria-label="New Bill"
              className="ds-press -mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-mint text-white shadow-lg ring-4 ring-canvas hover:bg-mint-dark"
            >
              <Plus className="h-7 w-7" />
            </AppNavLink>
          </div>

          {MOBILE_RIGHT.map((n) => (
            <AppNavLink key={n.to} href={n.to} data-testid={`mnav-${n.label.toLowerCase()}`} className={mobileNavCls}>
              {({ isActive }) => <NavPill icon={n.icon} label={n.label} active={isActive} />}
            </AppNavLink>
          ))}

          <button
            type="button"
            data-testid="mnav-more"
            aria-label="More"
            aria-haspopup="dialog"
            onClick={() => setMoreOpen(true)}
            className={mobileNavCls()}
          >
            <NavPill icon={Menu} label="More" active={moreActive || moreOpen} />
          </button>
        </div>
      </nav>
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} onSearch={() => setPaletteOpen(true)} />

      <DraftCard />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ShortcutHelp open={helpOpen} onOpenChange={setHelpOpen} pageBindings={helpBindings} />
    </div>
  );
}

/* Map pathname → page title for the desktop top bar */
function getPageTitle(pathname) {
  const map = {
    "/": "Dashboard",
    "/inventory": "Stock Management",
    "/bill": "New Bill",
    "/slab": "Slab Estimate",
    "/customers": "Udhari & Customers",
    "/returns": "Returns",
    "/chat": "AI Saathi",
    "/bulk": "Add Stock",
    "/purchase": "Purchase",
    "/analytics": "Reports & Analytics",
    "/history": "Bill History",
    "/settings": "Settings",
  };
  return map[pathname] || "DukanSaathi";
}
