import type { SuggestionDismissal } from "../../domain/financial-health/dismissals";
import type { DismissalRepository } from "../../repositories";
import { createDismissalStore } from "../memory/dismissals";

export const DISMISSALS_KEY = "lifloo_fh_dismissals";

/** Subset `Storage` yang dipakai; memudahkan uji dengan penyimpanan palsu. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

function parse(raw: string | null): SuggestionDismissal[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((d): d is SuggestionDismissal =>
      !!d && typeof d === "object" && typeof (d as SuggestionDismissal).key === "string"
      && (((d as SuggestionDismissal).until === undefined) || typeof (d as SuggestionDismissal).until === "string"));
  } catch {
    return []; // data rusak diabaikan
  }
}

/**
 * Dismissal per perangkat di localStorage. Aman dipanggil tanpa `storage` (SSR/diblokir):
 * jatuh kembali ke memori sehingga UI tetap berfungsi.
 */
export function createLocalStorageDismissals(storage?: KeyValueStorage | null): DismissalRepository {
  let fallback: SuggestionDismissal[] = [];
  const st = storage === undefined ? (typeof localStorage === "undefined" ? null : localStorage) : storage;
  return createDismissalStore(
    () => {
      if (!st) return fallback;
      try { return parse(st.getItem(DISMISSALS_KEY)); } catch { return fallback; }
    },
    (list) => {
      fallback = list;
      if (!st) return;
      try { st.setItem(DISMISSALS_KEY, JSON.stringify(list)); } catch { /* penyimpanan penuh/diblokir */ }
    },
  );
}
