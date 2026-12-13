/** Pengingat "Last export": nilai disimpan di localStorage perangkat ini (bukan di database). Logika tanggal murni agar mudah diuji. */
export const LAST_EXPORT_KEY = "lifloo_last_export";
export const STALE_AFTER_DAYS = 7;

export type KeyValueStore = Pick<Storage, "getItem" | "setItem">;
export interface LastExportStatus { state: "never" | "fresh" | "stale"; at?: Date; days?: number }

export function recordExport(store: KeyValueStore | null | undefined, now: Date): void {
  try { store?.setItem(LAST_EXPORT_KEY, now.toISOString()); } catch { /* penyimpanan diblokir: abaikan */ }
}

export function readLastExport(store: KeyValueStore | null | undefined): Date | null {
  try {
    const raw = store?.getItem(LAST_EXPORT_KEY);
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  } catch { return null; }
}

export function lastExportStatus(at: Date | null, now: Date): LastExportStatus {
  if (!at) return { state: "never" };
  const days = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));
  return { state: now.getTime() - at.getTime() > STALE_AFTER_DAYS * 86_400_000 ? "stale" : "fresh", at, days };
}
