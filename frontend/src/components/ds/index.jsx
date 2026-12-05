"use client";

/**
 * Shared layout primitives. Every screen composes these so spacing, type and
 * empty/loading states feel the same from phone to desktop.
 */
import React from "react";
import { cn } from "@/lib/utils";

/* ─── PageHeader ─────────────────────────────────────────────────────────
   Title row for a screen. On phones the top bar already shows the page name,
   so the heading is optional there (`hideOnPhone`). */
export function PageHeader({ title, subtitle, icon: Icon, actions, hideOnPhone = false, className }) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-center justify-between gap-3", hideOnPhone && "max-md:hidden", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint-soft text-mint-dark">
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>
          {subtitle && <p className="truncate text-sm text-ink-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ─── SectionCard ──────────────────────────────────────────────────────── */
export function SectionCard({ title, icon: Icon, action, children, className, bodyClassName, ...rest }) {
  return (
    <section className={cn("ds-panel p-3.5 sm:p-4", className)} {...rest}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && (
            <h3 className="flex min-w-0 items-center gap-2 font-display text-[15px] font-bold text-ink">
              {Icon && <Icon className="h-4 w-4 shrink-0 text-mint-dark" />}
              <span className="truncate">{title}</span>
            </h3>
          )}
          {action}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/* ─── StatCard ─────────────────────────────────────────────────────────── */
const TONES = {
  mint: "bg-mint-soft text-mint-dark",
  green: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  rose: "bg-rose-500/15 text-rose-600 dark:text-rose-300",
  amber: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  violet: "bg-violet-500/15 text-violet-600 dark:text-violet-300",
  slate: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
};

export function StatCard({ label, value, hint, icon: Icon, tone = "mint", onClick, className, valueClassName, ...rest }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "ds-panel min-w-0 p-3.5 text-left sm:p-4",
        onClick && "ds-press cursor-pointer hover:border-mint/40",
        className,
      )}
      {...rest}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{label}</p>
        {Icon && (
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", TONES[tone] || TONES.mint)}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={cn("mt-2 truncate font-display text-xl font-bold tabular-nums text-ink sm:text-2xl", valueClassName)}>
        {value}
      </p>
      {hint && <p className="mt-0.5 truncate text-xs text-ink-muted">{hint}</p>}
    </Tag>
  );
}

/* ─── EmptyState ───────────────────────────────────────────────────────── */
export function EmptyState({ icon: Icon, title, hint, action, className, ...rest }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-10 text-center", className)} {...rest}>
      {Icon && (
        <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-mint-soft text-mint-dark">
          <Icon className="h-7 w-7" />
        </span>
      )}
      <p className="font-display text-base font-semibold text-ink">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-sm text-ink-muted">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ─── Skeletons ────────────────────────────────────────────────────────── */
export function SkeletonLine({ className }) {
  return <div className={cn("ds-skeleton h-3.5 w-full", className)} aria-hidden="true" />;
}

export function SkeletonCard({ className }) {
  return (
    <div className={cn("ds-panel space-y-3 p-4", className)} aria-hidden="true">
      <SkeletonLine className="w-1/3" />
      <SkeletonLine className="h-6 w-2/3" />
      <SkeletonLine className="w-1/2" />
    </div>
  );
}

export function SkeletonStats({ count = 4, className }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)} role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 6, className }) {
  return (
    <div className={cn("space-y-2.5", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ds-panel flex items-center gap-3 p-3" aria-hidden="true">
          <div className="ds-skeleton h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonLine className="w-2/3" />
            <SkeletonLine className="h-3 w-1/3" />
          </div>
          <SkeletonLine className="h-5 w-16" />
        </div>
      ))}
    </div>
  );
}

/* ─── ResponsiveList ────────────────────────────────────────────────────
   One data set, two layouts: cards below `md`, a real table from `md` up.
   columns: [{ key, header, cell(row), className, headerClassName, align }]
   renderCard(row) draws the phone card. */
export function ResponsiveList({
  rows,
  rowKey,
  columns,
  renderCard,
  onRowClick,
  empty,
  className,
  tableClassName,
  testId,
}) {
  if (!rows || rows.length === 0) return empty || null;
  return (
    <div className={className} data-testid={testId}>
      <div className="space-y-2.5 md:hidden">
        {rows.map((row, i) => (
          <div
            key={rowKey ? rowKey(row, i) : i}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={cn("ds-panel p-3", onRowClick && "ds-press cursor-pointer")}
          >
            {renderCard(row, i)}
          </div>
        ))}
      </div>
      <div className="ds-panel hidden overflow-x-auto md:block">
        <table className={cn("w-full text-sm", tableClassName)}>
          <thead>
            <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn("px-3 py-2.5", c.align === "right" && "text-right", c.headerClassName)}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr
                key={rowKey ? rowKey(row, i) : i}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn("border-b border-border/60 last:border-0", onRowClick && "cursor-pointer hover:bg-mint-soft/50")}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-2.5", c.align === "right" && "text-right tabular-nums", c.className)}>
                    {c.cell(row, i)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─── StickyActionBar ───────────────────────────────────────────────────
   Primary actions pinned above the phone bottom nav. Hidden from `lg` up
   (desktop screens keep their inline buttons) unless `always` is set. */
export function StickyActionBar({ children, always = false, className, ...rest }) {
  return (
    <div
      className={cn(
        "ds-glass bottom-above-nav fixed inset-x-0 z-30 border-t border-border px-3 py-2.5 md:bottom-0 md:left-[72px]",
        !always && "lg:hidden",
        always && "lg:left-[260px]",
        className,
      )}
      {...rest}
    >
      <div className="mx-auto flex max-w-3xl items-center gap-2.5">{children}</div>
    </div>
  );
}

/* ─── Chip row: horizontal scroller with comfy tap targets ───────────── */
export function ChipRow({ children, className }) {
  return <div className={cn("ds-hscroll -mx-1 px-1 pb-1", className)}>{children}</div>;
}

export function Chip({ active, children, className, ...rest }) {
  return (
    <button
      type="button"
      className={cn(
        "ds-press inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold transition-colors lg:min-h-0 lg:py-1.5",
        active
          ? "border-mint bg-mint text-white"
          : "border-border bg-card text-ink-muted hover:border-mint/40 hover:text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
