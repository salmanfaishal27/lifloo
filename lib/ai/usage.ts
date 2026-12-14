/**
 * Pembatas pemakaian per pemilik. Disimpan di `app_settings` (key `aiUsage`): satu baris, satu baca + satu tulis per pertanyaan
 * (tulisan dibatasi oleh batas itu sendiri). Bukan atomik: dua pertanyaan serentak dalam milidetik yang sama bisa menghitung satu kali;
 * untuk satu pemilik ini diterima. Gagal tutup: bila penyimpanan error, pertanyaan ditolak (503) agar biaya tidak tak terbatas.
 */
export const AI_LIMIT_HOUR = 20;
export const AI_LIMIT_DAY = 100;

export interface AiUsage { h: string; hn: number; d: string; dn: number }
export interface AiUsageStore { get(): Promise<AiUsage | null>; put(u: AiUsage): Promise<void> }

export type Gate = { ok: true; remainingHour: number; remainingDay: number } | { ok: false; scope: "hour" | "day"; retryAfterSec: number };

/** Hitung + catat satu pertanyaan. `now` = Date; jam dan hari dalam UTC (hari = tanggal UTC; sederhana dan konsisten). */
export async function takeQuestion(store: AiUsageStore, now: Date = new Date()): Promise<Gate> {
  const iso = now.toISOString();
  const h = iso.slice(0, 13), d = iso.slice(0, 10);
  const cur = (await store.get()) ?? { h, hn: 0, d, dn: 0 };
  const hn = cur.h === h ? cur.hn : 0, dn = cur.d === d ? cur.dn : 0;
  if (dn >= AI_LIMIT_DAY) return { ok: false, scope: "day", retryAfterSec: Math.max(60, Math.ceil((Date.parse(`${d}T00:00:00Z`) + 86_400_000 - now.getTime()) / 1000)) };
  if (hn >= AI_LIMIT_HOUR) return { ok: false, scope: "hour", retryAfterSec: Math.max(60, Math.ceil((Date.parse(`${h}:00:00Z`) + 3_600_000 - now.getTime()) / 1000)) };
  await store.put({ h, hn: hn + 1, d, dn: dn + 1 });
  return { ok: true, remainingHour: AI_LIMIT_HOUR - hn - 1, remainingDay: AI_LIMIT_DAY - dn - 1 };
}

export function createMemoryUsageStore(initial: AiUsage | null = null): AiUsageStore & { value: AiUsage | null } {
  const s = { value: initial, async get() { return s.value; }, async put(u: AiUsage) { s.value = u; } };
  return s;
}
