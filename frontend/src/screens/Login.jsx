"use client";

import React, { useState } from "react";
import { useSearchParams } from "@/context/AppHistoryContext";
import { useNavigate } from "@/hooks/useNavigate";
import { signInGoogle } from "@/services/auth";
import { usePWA } from "@/hooks/usePWA";
import { toast } from "sonner";
import { Download } from "lucide-react";
import AuthLayout, { GoogleButton } from "@/components/AuthLayout";

export default function Login() {
  const [busy, setBusy] = useState(false);
  const params = useSearchParams();
  const navigate = useNavigate();
  const { isInstallable, installApp } = usePWA();

  const isInstallMode = params.get("install") === "true";

  const handleInstallClick = async () => {
    const installed = await installApp();
    if (installed) {
      toast.success("App installed successfully!");
      navigate("/");
    }
  };

  const doGoogle = async () => {
    setBusy(true);
    try {
      await signInGoogle();
    } catch (e) {
      toast.error(e?.message || "Google sign-in failed. Check Supabase redirect URLs.");
      setBusy(false);
    }
  };

  const card = isInstallMode && isInstallable ? (
    <div className="w-full max-w-sm ds-panel p-8 text-center">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-mint-soft">
        <Download className="h-8 w-8 text-mint" />
      </div>
      <h2 className="font-display text-2xl font-bold text-ink">Install DukanSaathi</h2>
      <p className="mt-2 text-sm text-ink-muted">
        Install the app to your home screen for instant access and a native experience before logging in.
      </p>
      <div className="mt-8 space-y-3">
        <button
          onClick={handleInstallClick}
          className="flex w-full items-center justify-center gap-2 rounded-control bg-mint px-4 py-3 font-semibold text-white transition-transform active:scale-95"
        >
          <Download className="h-5 w-5" /> Install App to Continue
        </button>
        <button onClick={() => navigate("/")} className="text-sm font-semibold text-ink-muted hover:text-ink">
          Skip for now
        </button>
      </div>
    </div>
  ) : (
    <div className="w-full max-w-sm ds-panel p-6">
      <h2 className="font-display text-2xl font-bold text-ink">Apni dukaan kholiye</h2>
      <p className="mt-2 text-sm text-ink-muted">Google se sign in karein.</p>
      <div className="mt-6">
        <GoogleButton onClick={doGoogle} disabled={busy} />
      </div>
    </div>
  );

  return <AuthLayout>{card}</AuthLayout>;
}
