"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyAppUpdate, updateAvailable } from "@/lib/appUpdate";

export function useAppUpdateReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    updateAvailable().then((yes) => {
      if (live) setReady(yes);
    });
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

export function AppUpdateButton({ className, testId = "app-update-btn", label = "Update app" }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await applyAppUpdate();
      }}
      className={className}
    >
      <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
      {busy ? "Updating…" : label}
    </button>
  );
}

export function AppUpdateBanner() {
  const ready = useAppUpdateReady();
  if (!ready) return null;
  return (
    <div
      data-testid="app-update-banner"
      className="mb-4 flex items-center justify-between gap-3 rounded-control border border-mint/30 bg-mint-soft px-3 py-2.5"
    >
      <p className="min-w-0 text-sm font-medium text-ink">A newer version is ready.</p>
      <AppUpdateButton
        testId="app-update-banner-btn"
        label="Update"
        className="ds-press flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-control bg-mint px-3 py-2 text-sm font-semibold text-white"
      />
    </div>
  );
}
