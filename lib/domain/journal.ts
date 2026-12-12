import type { JournalEntry, Mood } from "./types";

/** Rata-rata mood (1-5) dari entri yang mengisi mood; `null` bila tidak ada. Mood 0 = tidak diisi. */
export function moodAverage(entries: readonly Pick<JournalEntry, "mood">[]): number | null {
  const m = entries.filter((e) => e.mood > 0);
  return m.length ? m.reduce((a, e) => a + e.mood, 0) / m.length : null;
}

/** Jumlah entri per mood 1-5 (mood 0 tidak dihitung). */
export function moodCounts(entries: readonly Pick<JournalEntry, "mood">[]): Record<1 | 2 | 3 | 4 | 5, number> {
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const e of entries) if (e.mood >= 1 && e.mood <= 5) out[e.mood as 1 | 2 | 3 | 4 | 5]++;
  return out;
}

export const isMood = (v: unknown): v is Mood => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 5;

/** Tag: huruf kecil, tanpa `#`, tanpa spasi tepi, unik, urutan asal dipertahankan. */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const t of tags) {
    const n = t.trim().toLowerCase().replace(/^#/, "").trim();
    if (n) seen.add(n);
  }
  return [...seen];
}

export interface JournalQuery { q?: string; tag?: string; mood?: string }

/** Cari/saring entri (judul + isi, tag, mood), terbaru dulu. Pencarian tidak peka huruf besar/kecil. */
export function searchEntries(entries: readonly JournalEntry[], f: JournalQuery): JournalEntry[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return entries
    .filter((j) => (!q || `${j.title} ${j.text}`.toLowerCase().includes(q)) && (!f.tag || j.tags.includes(f.tag)) && (!f.mood || String(j.mood) === f.mood))
    .sort((a, b) => b.date.localeCompare(a.date));
}
