import React, { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import Kbd from "@/components/Kbd";
import { useHotkeyScope, useHotkeys } from "@/hooks/useHotkeys";
import { useFormFlow } from "@/hooks/useFormFlow";
import { usePageFocus } from "@/hooks/usePageFocus";
import { SCOPES, KEYS } from "@/lib/keymap";
import { validateGstin } from "@/lib/gstin";
import { toast } from "sonner";
import { errorMessage } from "@/services/apiError";
import { Store, Pencil, LogOut, Receipt, Boxes, UserRound, RefreshCw } from "lucide-react";
import { SectionCard } from "@/components/ds";
import { AppUpdateButton, useAppUpdateReady } from "@/components/AppUpdateNotice";

function shopToForm(shop) {
  return {
    name: shop?.name || "",
    ownerName: shop?.ownerName || "",
    phone: shop?.phone || "",
    address: shop?.address || "",
    gstEnabled: shop?.gstEnabled ?? true,
    gstin: shop?.gstin || "",
    allowNegativeStock: !!shop?.allowNegativeStock,
  };
}

export default function Settings({ isOnboarding = false }) {
  const { shop, saveShop, logout, user } = useApp();
  const updateReady = useAppUpdateReady();
  const [form, setForm] = useState(() => shopToForm(shop));
  const [editing, setEditing] = useState(!!isOnboarding);
  const editBtnRef = useRef(null);
  const cancelEditRef = useRef(() => {});

  const startEdit = useCallback(() => {
    setForm(shopToForm(shop));
    setEditing(true);
  }, [shop]);

  const cancelEdit = useCallback(() => {
    setForm(shopToForm(shop));
    setEditing(false);
    setTimeout(() => editBtnRef.current?.focus(), 60);
  }, [shop]);
  cancelEditRef.current = cancelEdit;

  const save = useCallback(async () => {
    if (!editing) return;
    if (!form.name.trim() || !form.phone.trim()) {
      return toast.error("Please enter your shop name and phone number");
    }
    const gstCheck = validateGstin(form.gstin, { required: !!form.gstEnabled });
    if (!gstCheck.ok) return toast.error(gstCheck.error);

    try {
      await saveShop({
        ...form,
        gstin: form.gstEnabled ? gstCheck.gstin : gstCheck.gstin,
      });
    } catch (err) {
      // Keep the form open with the user's edits so they can retry.
      toast.error(errorMessage(err, "Shop details save nahi hue. Dobara try karein."));
      return;
    }
    toast.success(isOnboarding ? "Shop setup complete!" : "Shop details saved");
    if (!isOnboarding) {
      setEditing(false);
      setTimeout(() => editBtnRef.current?.focus(), 60);
    }
  }, [form, saveShop, isOnboarding, editing]);

  const flow = useFormFlow({
    onCancel: editing && !isOnboarding ? () => cancelEditRef.current() : undefined,
  });

  const focusStart = useCallback(() => {
    if (editing || isOnboarding) flow.focusFirst();
    else editBtnRef.current?.focus();
  }, [editing, isOnboarding, flow]);

  usePageFocus(focusStart);

  useEffect(() => {
    if (!(editing || isOnboarding)) return undefined;
    const t = setTimeout(() => flow.focusFirst(), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, isOnboarding]);

  useHotkeyScope(SCOPES.SETTINGS);
  useHotkeys(SCOPES.SETTINGS, [
    { keys: KEYS.save, label: "Shop details save karein", handler: save, disabled: !editing },
    { keys: KEYS.saveAlt, label: "Shop details save karein", handler: save, disabled: !editing, hidden: true },
    { keys: KEYS.cancel, label: "Edit cancel", handler: cancelEdit, disabled: !editing || isOnboarding },
    { keys: KEYS.focusSearch, label: "Start field par jaayein", handler: () => focusStart() },
  ]);

  const gstinRequired = !!form.gstEnabled;
  const gstinEditable = editing && form.gstEnabled;

  const fieldCls = (on) =>
    `w-full rounded-control border px-3 py-2 text-sm ${on ? "border-border bg-white" : "border-border bg-canvas text-ink-muted"}`;

  return (
    <div className={`mx-auto max-w-xl space-y-4 ds-fade ${editing ? "pb-20 lg:pb-0" : ""}`} data-testid="settings-page">
      <div className={`flex items-center gap-2 ${isOnboarding ? "justify-between" : "justify-end"}`}>
        {isOnboarding && (
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-ink" />
            <h2 className="font-display text-2xl font-bold text-slate-900">Welcome! Setup your shop</h2>
          </div>
        )}
        {!isOnboarding && !editing && (
          <button
            ref={editBtnRef}
            type="button"
            data-testid="edit-settings-btn"
            onClick={startEdit}
            className="ds-press flex min-h-[44px] items-center gap-1.5 rounded-control border border-mint/30 bg-mint-soft px-4 py-2 text-sm font-semibold text-mint-dark lg:min-h-0 lg:px-3"
          >
            <Pencil className="h-4 w-4" /> Edit
          </button>
        )}
      </div>

      <div ref={flow.containerRef} onKeyDown={flow.handleKeyDown} className="space-y-4">
        <SectionCard title="Shop details" icon={Store} bodyClassName="space-y-3">
          {[
            ["name", "Shop name *"],
            ["ownerName", "Owner name"],
            ["phone", "Phone *"],
            ["address", "Address"],
          ].map(([k, l]) => (
            <div key={k}>
              <label className="text-xs font-semibold text-slate-600">{l}</label>
              <input
                data-testid={`set-${k}`}
                value={form[k]}
                readOnly={!editing}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                className={fieldCls(editing)}
                placeholder={k === "phone" ? "e.g. 9876543210" : ""}
              />
            </div>
          ))}
        </SectionCard>

        <SectionCard title="Billing & tax" icon={Receipt} bodyClassName="space-y-3">
          <SwitchRow
            testId="set-gst"
            checked={form.gstEnabled}
            disabled={!editing}
            onChange={(v) => setForm({ ...form, gstEnabled: v })}
            title="GST invoicing"
            desc="Add GST (default 18%) to every bill."
            kbd={editing ? <Kbd keys={KEYS.toggleCheckbox} /> : null}
          />
          <div>
            <label className={`text-xs font-semibold ${gstinEditable ? "text-slate-600" : "text-slate-400"}`}>
              GSTIN{gstinRequired ? " *" : ""}
            </label>
            <input
              data-testid="set-gstin"
              value={form.gstin}
              disabled={!gstinEditable}
              readOnly={!gstinEditable}
              required={gstinRequired}
              aria-required={gstinRequired}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              className={`w-full rounded-control border px-3 py-2 text-sm uppercase tracking-wide ${
                gstinEditable
                  ? "border-border bg-white text-ink"
                  : "cursor-not-allowed border-border bg-canvas text-ink-muted"
              }`}
              placeholder={gstinRequired ? "15-character GSTIN required" : "GST off — GSTIN locked"}
              maxLength={15}
            />
          </div>
        </SectionCard>

        <SectionCard title="Stock" icon={Boxes} bodyClassName="space-y-2">
          <SwitchRow
            testId="set-negative-stock"
            checked={!!form.allowNegativeStock}
            disabled={!editing}
            onChange={(v) => setForm({ ...form, allowNegativeStock: v })}
            title="Allow negative stock"
            desc="Off: a bill cannot sell more than what is in stock. On: stock can go below zero."
            kbd={editing ? <Kbd keys={KEYS.toggleCheckbox} /> : null}
          />
        </SectionCard>

        {editing ? (
          <div className={`${isOnboarding ? "max-lg:bottom-0 max-lg:pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))]" : "bottom-above-nav"} flex gap-2 max-lg:fixed max-lg:inset-x-0 max-lg:z-30 max-lg:border-t max-lg:border-border max-lg:bg-panel/95 max-lg:px-3 max-lg:py-2.5 max-lg:backdrop-blur md:max-lg:bottom-0 md:max-lg:left-[72px] lg:bottom-auto`}>
            {!isOnboarding && (
              <button
                type="button"
                data-flow-skip
                data-testid="cancel-settings-btn"
                onClick={cancelEdit}
                className="ds-press min-h-[48px] flex-1 rounded-control border border-border bg-panel px-4 py-3 font-semibold text-ink"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              data-flow-skip
              data-testid="save-settings-btn"
              onClick={save}
              className="ds-press flex min-h-[48px] flex-[2] items-center justify-center gap-2 rounded-control bg-mint px-4 py-3 font-semibold text-white hover:bg-mint-dark"
            >
              {isOnboarding ? "Continue to Dashboard" : "Save"} <Kbd keys={KEYS.save} tone="dark" />
            </button>
          </div>
        ) : null}
      </div>

      {!isOnboarding && (
        <SectionCard title="App" icon={RefreshCw} bodyClassName="space-y-2">
          <p className="text-sm text-ink">
            {updateReady
              ? "A newer version is ready. This reloads the app on this phone. You stay signed in."
              : "Reload the latest version on this phone. You stay signed in."}
          </p>
          <AppUpdateButton className="ds-press flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-mint px-4 py-3 font-semibold text-white hover:bg-mint-dark" />
        </SectionCard>
      )}

      <SectionCard title="Account" icon={UserRound} bodyClassName="space-y-3">
        {(user?.phone || user?.email) && (
          <p className="truncate text-sm text-ink">{user.phone || user.email}</p>
        )}
        <button
          type="button"
          data-testid="logout-settings-btn"
          onClick={logout}
          className="ds-press flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control border border-border px-4 py-3 font-semibold text-ink hover:border-rose-300 hover:text-rose-700"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </SectionCard>
    </div>
  );
}

/** iOS-style switch. The real checkbox stays in the DOM (focus, keyboard, tests). */
function SwitchRow({ testId, checked, disabled, onChange, title, desc, kbd }) {
  return (
    <label
      className={`flex items-start justify-between gap-3 rounded-xl p-1 ${
        disabled ? "opacity-70" : "cursor-pointer hover:bg-mint-soft/40"
      }`}
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">{title} {kbd}</span>
        <span className="mt-0.5 block text-xs text-ink-muted">{desc}</span>
      </span>
      <input
        data-testid={testId}
        type="checkbox"
        className="peer sr-only"
        checked={!!checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-border transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-6 after:w-6 after:rounded-full after:bg-[#ffffff] after:shadow after:transition-transform peer-checked:bg-mint peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-mint peer-focus-visible:ring-offset-2"
      />
    </label>
  );
}
