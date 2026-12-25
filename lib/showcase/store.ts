/**
 * Penyimpanan browser. Demo dan data nyata berbagi satu alamat (satu localStorage), jadi semua milik demo berawalan
 * `demo:` dan demo tidak bisa membaca atau menghapus kunci milik aplikasi nyata.
 */
import { addDays } from "../domain/time";
import type { Snapshot } from "../domain/types";

export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const DEMO_PREFIX = "demo:";
export const SHOWCASE_KEY = "snapshot_v1";
/** Setelah ini tanggal data tersimpan sudah basi; demo mulai lagi dari data awal. */
export const KEEP_DAYS = 7;

export const demoStorage = (s: KV): KV => ({
  getItem: (k) => s.getItem(DEMO_PREFIX + k), setItem: (k, v) => s.setItem(DEMO_PREFIX + k, v), removeItem: (k) => s.removeItem(DEMO_PREFIX + k),
});

/** null saat SSR atau bila penyimpanan diblokir. */
export function browserStorage(demo: boolean): KV | null {
  try { return typeof window === "undefined" ? null : demo ? demoStorage(window.localStorage) : window.localStorage; } catch { return null; }
}

/** null = tidak ada, basi, rusak, atau dari versi lama dengan bentuk berbeda. */
export function loadShowcase(today: string, fresh: Snapshot, storage: KV | null = browserStorage(true)): Snapshot | null {
  try {
    const s = JSON.parse(storage?.getItem(SHOWCASE_KEY) ?? "null") as { since: string; data: Snapshot } | null;
    if (!s || s.since > today || s.since < addDays(today, -KEEP_DAYS)) return null;
    const same = (Object.keys(fresh) as (keyof Snapshot)[]).every((k) => typeof s.data[k] === typeof fresh[k] && Array.isArray(s.data[k]) === Array.isArray(fresh[k]));
    return same ? s.data : null;
  } catch { return null; }
}

/** `since` = hari perubahan pertama, supaya data tidak bertahan selamanya hanya karena sering dibuka. */
export function saveShowcase(data: Snapshot, today: string, storage: KV | null = browserStorage(true)): void {
  try {
    const since = loadShowcase(today, data, storage) ? (JSON.parse(storage!.getItem(SHOWCASE_KEY)!) as { since: string }).since : today;
    storage?.setItem(SHOWCASE_KEY, JSON.stringify({ since, data }));
  } catch { /* penyimpanan penuh/diblokir: perubahan tetap berlaku sampai tab ditutup */ }
}

/** Hapus hanya kunci milik demo; tata letak dan pengaturan aplikasi nyata di browser yang sama tidak tersentuh. */
export function clearDemo(s: Storage): void {
  for (const k of Array.from({ length: s.length }, (_, i) => s.key(i)!)) if (k.startsWith(DEMO_PREFIX)) s.removeItem(k);
}
export function resetShowcase(): void {
  try { clearDemo(localStorage); } catch { /* diblokir: tidak ada yang tersimpan */ }
  window.location.assign("/overview");
}
