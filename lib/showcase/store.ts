/** Perubahan pengunjung demo: hanya di localStorage browsernya, tidak pernah dikirim ke mana pun. */
import { addDays } from "../domain/time";
import type { Snapshot } from "../domain/types";

export const SHOWCASE_KEY = "lifloo_showcase_v1";
/** Setelah ini tanggal data tersimpan sudah basi; demo mulai lagi dari data awal. */
export const KEEP_DAYS = 7;

/** null = tidak ada, basi, rusak, atau dari versi lama dengan bentuk berbeda. */
export function loadShowcase(today: string, fresh: Snapshot, storage: Pick<Storage, "getItem"> = localStorage): Snapshot | null {
  try {
    const s = JSON.parse(storage.getItem(SHOWCASE_KEY) ?? "null") as { since: string; data: Snapshot } | null;
    if (!s || s.since > today || s.since < addDays(today, -KEEP_DAYS)) return null;
    const same = (Object.keys(fresh) as (keyof Snapshot)[]).every((k) => typeof s.data[k] === typeof fresh[k] && Array.isArray(s.data[k]) === Array.isArray(fresh[k]));
    return same ? s.data : null;
  } catch { return null; }
}

/** `since` = hari perubahan pertama, supaya data tidak bertahan selamanya hanya karena sering dibuka. */
export function saveShowcase(data: Snapshot, today: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): void {
  try {
    const since = loadShowcase(today, data, storage) ? (JSON.parse(storage.getItem(SHOWCASE_KEY)!) as { since: string }).since : today;
    storage.setItem(SHOWCASE_KEY, JSON.stringify({ since, data }));
  } catch { /* penyimpanan penuh/diblokir: perubahan tetap berlaku sampai tab ditutup */ }
}

/** Hapus semua yang disimpan demo di browser ini (data, tata letak, saran yang disembunyikan), lalu muat ulang. */
export function resetShowcase(): void {
  try { localStorage.clear(); } catch { /* diblokir: tidak ada yang tersimpan */ }
  window.location.assign("/overview");
}
