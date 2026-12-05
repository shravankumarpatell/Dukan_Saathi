"use client";

import React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import AppLink from "@/components/AppLink";
import ThemeToggle from "@/components/ThemeToggle";
import { useApp } from "@/context/AppContext";
import { usePathname } from "@/context/AppHistoryContext";
import { NAV_ITEMS, NAV_BOTTOM } from "@/lib/keymap";

/** Routes that live behind the phone's "More" tab (everything not on the bar). */
export const MORE_ROUTES = [
  "/history",
  "/returns",
  "/slab",
  "/bulk",
  "/purchase",
  "/analytics",
  "/chat",
  "/settings",
];

const MORE_ORDER = ["/history", "/returns", "/slab", "/bulk", "/purchase", "/analytics", "/chat"];

const TILE_LABEL = {
  "/history": "History",
  "/returns": "Returns",
  "/slab": "Slab",
  "/bulk": "Add Stock",
  "/purchase": "Purchase",
  "/analytics": "Analytics",
  "/chat": "AI Saathi",
  "/settings": "Settings",
};

const TILE_TONE = {
  "/history": "bg-sky-500/15 text-sky-600 dark:text-sky-300",
  "/returns": "bg-rose-500/15 text-rose-600 dark:text-rose-300",
  "/slab": "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  "/bulk": "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  "/purchase": "bg-violet-500/15 text-violet-600 dark:text-violet-300",
  "/analytics": "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
  "/chat": "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300",
  "/settings": "bg-slate-500/15 text-slate-600 dark:text-slate-300",
};

/**
 * Phone-only bottom sheet that holds every screen not on the bottom bar.
 * Big 3-column tiles, profile row on top, search + theme at the bottom.
 */
export default function MoreSheet({ open, onOpenChange, onSearch }) {
  const { shop, user } = useApp();
  const pathname = usePathname();

  const all = [...NAV_ITEMS, ...NAV_BOTTOM];
  const tiles = [...MORE_ORDER, "/settings"]
    .map((to) => all.find((n) => n.to === to))
    .filter(Boolean);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="more-sheet"
          aria-describedby={undefined}
          className="ds-sheet-up fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-b-0 border-border bg-panel pb-safe text-ink shadow-2xl outline-none md:hidden"
        >
          <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-border" aria-hidden />
          <div className="flex items-center justify-between px-5 pb-1 pt-3">
            <DialogPrimitive.Title className="font-display text-lg font-semibold tracking-tight">
              Menu
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close menu"
              className="ds-tap flex items-center justify-center rounded-full text-ink-muted hover:bg-canvas/60"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>

          <div className="overflow-y-auto px-4 pb-4">
            <AppLink
              href="/settings"
              onClick={() => onOpenChange(false)}
              className="mb-4 flex items-center gap-3 rounded-2xl border border-border bg-canvas/50 p-3"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-mint font-display text-base font-semibold text-white">
                {(user?.name || shop?.name || "S").charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{user?.name || user?.email || "Profile"}</p>
                <p className="truncate text-xs text-ink-muted">{shop?.name || user?.email || ""}</p>
              </div>
              <span className="text-xs font-semibold text-mint-dark">Profile</span>
            </AppLink>

            <div className="grid grid-cols-3 gap-3">
              {tiles.map((n) => {
                const active = pathname === n.to;
                return (
                  <AppLink
                    key={n.to}
                    href={n.to}
                    data-testid={`more-${n.to.replace("/", "")}`}
                    onClick={() => onOpenChange(false)}
                    className={`ds-press flex flex-col items-center gap-2 rounded-2xl border p-3 text-center ${
                      active ? "border-mint bg-mint-soft" : "border-border bg-card"
                    }`}
                  >
                    <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${TILE_TONE[n.to]}`}>
                      <n.icon className="h-6 w-6" />
                    </span>
                    <span className="text-[12px] font-semibold leading-tight">{TILE_LABEL[n.to] || n.label}</span>
                  </AppLink>
                );
              })}
            </div>

            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                data-testid="more-search-btn"
                onClick={() => {
                  onOpenChange(false);
                  onSearch?.();
                }}
                className="ds-tap flex flex-1 items-center gap-2 rounded-control border border-border bg-canvas/50 px-4 text-sm text-ink-muted"
              >
                <Search className="h-4 w-4" /> Search bills, items, customers
              </button>
              <ThemeToggle className="ds-tap !h-11 !w-11" />
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
