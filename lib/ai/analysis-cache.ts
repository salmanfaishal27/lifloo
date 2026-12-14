/**
 * Hasil analisis terakhir HANYA di browser (localStorage). Tidak ada penyimpanan di server. Logika murni: `storage` disuntikkan agar dapat diuji.
 */
export const ANALYSIS_CACHE_KEY = "lifloo.ai.analysis.v1";
export const ANALYSIS_CACHE_MAX_CHARS = 20_000;
export const ANALYSIS_SECTIONS = ["Overall condition", "What changed", "Watch out for", "Suggestions", "Data limits"] as const;

/** Judul tampilan (UI) untuk token bagian; token Inggris tetap dipakai untuk pemecahan mesin. */
export const SECTION_TITLE_ID: Record<(typeof ANALYSIS_SECTIONS)[number], string> = {
  "Overall condition": "Kondisi umum", "What changed": "Perubahan", "Watch out for": "Perlu diwaspadai", "Suggestions": "Saran", "Data limits": "Batas data",
};
export const sectionTitle = (token: string): string => (SECTION_TITLE_ID as Record<string, string>)[token] ?? token;

export interface CachedAnalysis { /** true bila laporan terpotong/tidak lengkap (tampilkan pemberitahuan). */ truncated?: boolean; report: string; scope: "summary" | "with_notes"; period: "month" | "quarter"; generatedAt: string }
export interface KvStorage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export function parseCached(raw: string | null): CachedAnalysis | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<CachedAnalysis> | null;
    if (!j || typeof j !== "object") return null;
    if (typeof j.report !== "string" || !j.report || j.report.length > ANALYSIS_CACHE_MAX_CHARS) return null;
    if (j.scope !== "summary" && j.scope !== "with_notes") return null;
    if (j.period !== "month" && j.period !== "quarter") return null;
    if (typeof j.generatedAt !== "string" || Number.isNaN(Date.parse(j.generatedAt))) return null;
    return { report: j.report, scope: j.scope, period: j.period, generatedAt: j.generatedAt, ...(j.truncated === true ? { truncated: true } : {}) };
  } catch { return null; }
}
export function loadAnalysis(s: KvStorage | null | undefined): CachedAnalysis | null {
  try { return s ? parseCached(s.getItem(ANALYSIS_CACHE_KEY)) : null; } catch { return null; }
}
/** false bila penyimpanan penuh/diblokir (hasil tetap tampil di layar). */
export function saveAnalysis(s: KvStorage | null | undefined, a: CachedAnalysis): boolean {
  try { if (!s) return false; s.setItem(ANALYSIS_CACHE_KEY, JSON.stringify(a)); return true; } catch { return false; }
}
export function clearAnalysis(s: KvStorage | null | undefined): void {
  try { s?.removeItem(ANALYSIS_CACHE_KEY); } catch { /* diabaikan */ }
}

/** Pecah laporan menjadi bagian berjudul tetap. Teks di luar judul dikumpulkan ke bagian sebelumnya (atau `intro`). Hasil selalu teks biasa. */
export function splitReport(text: string): { intro: string; sections: { title: string; body: string }[] } {
  const re = new RegExp(`^\\s*(?:#+\\s*)?\\**(${ANALYSIS_SECTIONS.join("|")})\\**\\s*:?\\**\\s*(.*)$`, "i");
  const sections: { title: string; body: string }[] = [];
  let intro = "";
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const m = re.exec(line);
    if (m) {
      const title = ANALYSIS_SECTIONS.find((t) => t.toLowerCase() === m[1].toLowerCase())!;
      sections.push({ title, body: m[2].trim() });
    } else if (sections.length) {
      const last = sections[sections.length - 1];
      last.body = last.body ? `${last.body}\n${line}` : line;
    } else intro += (intro ? "\n" : "") + line;
  }
  for (const s of sections) s.body = s.body.replace(/\*\*/g, "").trim();
  return { intro: intro.replace(/\*\*/g, "").trim(), sections };
}

/** Pemeriksaan deterministik: lima token bagian harus ada, berurutan. Mengembalikan token yang hilang. */
export function missingSections(text: string): string[] {
  const found = splitReport(text).sections.map((s) => s.title);
  return ANALYSIS_SECTIONS.filter((t) => !found.includes(t));
}
