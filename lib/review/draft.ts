/**
 * Draf refleksi yang belum disimpan: HANYA di browser ini, per periode. Satu kunci untuk semua periode supaya sign-out
 * cukup menghapus satu kunci. Demo memakai `browserStorage(true)` (awalan `demo:`), jadi terpisah dari milik pemilik.
 */
import type { ReviewPeriod } from "../domain";
import type { KV } from "../showcase/store";
import type { Reflection } from "./load";

export const DRAFTS_KEY = "lifloo.review.drafts.v1";
const FIELDS = ["wentWell", "learned", "focusNext"] as const;
type PeriodId = Pick<ReviewPeriod, "kind" | "key">;

/** Spasi tepi diabaikan: `reflectionToText` memangkasnya saat menyimpan. */
export const sameReflection = (a: Reflection, b: Reflection): boolean => FIELDS.every((k) => a[k].trim() === b[k].trim());

function readAll(s: KV | null): Record<string, Reflection> {
  try {
    const j: unknown = JSON.parse(s?.getItem(DRAFTS_KEY) ?? "null");
    if (!j || typeof j !== "object") return {};
    return Object.fromEntries(Object.entries(j).filter(([, r]) => r && FIELDS.every((k) => typeof r[k] === "string")));
  } catch { return {}; }
}

export const loadDraft = (s: KV | null, p: PeriodId): Reflection | null => readAll(s)[`${p.kind}-${p.key}`] ?? null;

/** `r` null = hapus draf periode ini saja. */
export function storeDraft(s: KV | null, p: PeriodId, r: Reflection | null): void {
  const all = readAll(s);
  if (r) all[`${p.kind}-${p.key}`] = r; else delete all[`${p.kind}-${p.key}`];
  try {
    if (Object.keys(all).length) s?.setItem(DRAFTS_KEY, JSON.stringify(all)); else s?.removeItem(DRAFTS_KEY);
  } catch { /* penyimpanan penuh/diblokir: teks tetap ada di layar */ }
}

export function clearDrafts(s: KV | null): void {
  try { s?.removeItem(DRAFTS_KEY); } catch { /* diblokir: tidak ada yang tersimpan */ }
}
