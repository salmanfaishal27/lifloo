import type { WidgetPref } from "./types";

/**
 * Menggabungkan tata letak Overview tersimpan (localStorage) dengan daftar widget yang dikenal:
 * id yang sudah dihapus (mis. quote/vision/values) dibuang, id baru ditambahkan (aktif) di akhir,
 * duplikat dibuang, nilai `on` dipaksa boolean. Data bukan array / rusak -> null (pakai bawaan).
 */
export function mergeLayout(stored: unknown, knownIds: readonly string[]): WidgetPref[] | null {
  if (!Array.isArray(stored)) return null;
  const out: WidgetPref[] = [];
  for (const w of stored) {
    if (!w || typeof w !== "object") continue;
    const id = (w as { id?: unknown }).id;
    if (typeof id !== "string" || !knownIds.includes(id) || out.some((x) => x.id === id)) continue;
    out.push({ id, on: !!(w as { on?: unknown }).on });
  }
  for (const id of knownIds) if (!out.some((w) => w.id === id)) out.push({ id, on: true });
  return out;
}
