"use client";

import React, { useState } from "react";
import { useSearchParams } from "@/context/AppHistoryContext";
import { useNavigate } from "@/hooks/useNavigate";
import { signInGoogle } from "@/services/auth";
import { usePWA } from "@/hooks/usePWA";
import { toast } from "sonner";
import { Download, ShieldCheck } from "lucide-react";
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
    <div className="text-center">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-mint-soft">
        <Download className="h-8 w-8 text-mint" />
      </div>
      <h2 className="font-display text-2xl font-bold text-ink">Install DukanSaathi</h2>
      <p className="mt-2 text-sm text-ink-muted">
        Add it to your home screen for instant access and a full-screen, app-like experience.
      </p>
      <div className="mt-6 space-y-3">
        <button
          onClick={handleInstallClick}
          className="ds-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-mint px-4 font-semibold text-white shadow-lg"
        >
          <Download className="h-5 w-5" /> Install App to Continue
        </button>
        <button onClick={() => navigate("/")} className="ds-tap text-sm font-semibold text-ink-muted hover:text-ink">
          Skip for now
        </button>
      </div>
    </div>
  ) : (
    <div>
      <h2 className="font-display text-[1.65rem] font-bold leading-tight tracking-tight text-ink">
        Apni dukaan kholiye
      </h2>
      <p className="mt-1.5 text-sm text-ink-muted">Ek tap mein sign in. Koi password yaad rakhne ki zaroorat nahi.</p>
      <div className="mt-6">
        <GoogleButton onClick={doGoogle} disabled={busy} />
      </div>
      <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-mint" />
        Aapka data private rehta hai. Hum sirf aapka naam aur email dekhte hain.
      </p>
    </div>
  );

  return <AuthLayout>{card}</AuthLayout>;
}
