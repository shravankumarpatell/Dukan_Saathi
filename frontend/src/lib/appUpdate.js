export const APP_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || "dev";

export function buildsDiffer(localId, remoteId) {
  if (!localId || localId === "dev" || !remoteId) return false;
  return localId !== remoteId;
}

export async function updateAvailable() {
  try {
    const res = await fetch(`/version?ts=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    return buildsDiffer(APP_BUILD_ID, data?.buildId);
  } catch {
    return false;
  }
}

/** Drop the saved site copy and reload. Does not touch the login. */
export async function applyAppUpdate() {
  try {
    if (typeof navigator !== "undefined" && navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // Reload anyway. The session stays in local storage.
  }
  window.location.reload();
}
