import type { Transaction } from "./types";

export const UNCATEGORIZED = "Uncategorized";
export const RULES_MAX = 30;
export const RULE_TEXT_MIN = 2;
export const RULE_TEXT_MAX = 60;
export const RECATEGORIZE_CHUNK = 200;

/** "Catatan mengandung <text>" -> kategori (+ subkategori opsional). Urutan menentukan prioritas: aturan pertama yang cocok menang. */
export interface CategoryRule { id: string; text: string; category: string; subcategory?: string }

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function validateCategoryRules(v: unknown): Result<CategoryRule[]> {
  if (!Array.isArray(v) || v.length > RULES_MAX) return bad(`Rules must be a list of at most ${RULES_MAX} items.`);
  const out: CategoryRule[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return bad("Each rule must be an object.");
    const o = x as Record<string, unknown>;
    const extra = Object.keys(o).filter((k) => !["id", "text", "category", "subcategory"].includes(k));
    if (extra.length) return bad(`Unknown rule fields: ${extra.join(", ")}.`);
    if (typeof o.id !== "string" || o.id.length < 1 || o.id.length > 64) return bad("Rule id must be 1–64 characters.");
    if (typeof o.text !== "string") return bad("Rule text is required.");
    const text = o.text.trim();
    if (text.length < RULE_TEXT_MIN || text.length > RULE_TEXT_MAX) return bad(`Rule text must be ${RULE_TEXT_MIN}–${RULE_TEXT_MAX} characters.`);
    if (typeof o.category !== "string" || o.category.trim().length < 1 || o.category.length > 80) return bad("Rule category must be 1–80 characters.");
    if (o.category.trim().toLowerCase() === UNCATEGORIZED.toLowerCase()) return bad("A rule cannot target Uncategorized.");
    if (o.subcategory !== undefined && (typeof o.subcategory !== "string" || o.subcategory.length > 80)) return bad("Rule subcategory must be at most 80 characters.");
    if (out.some((r) => r.id === o.id)) return bad("Rule ids must be unique.");
    out.push({ id: o.id, text, category: o.category.trim(), ...(o.subcategory ? { subcategory: o.subcategory.trim() } : {}) });
  }
  return { ok: true, value: out };
}
/** Baca defensif dari database: bentuk salah -> `undefined`. */
export const readCategoryRules = (v: unknown): CategoryRule[] | undefined => { const r = validateCategoryRules(v); return r.ok ? r.value : undefined; };

/** Hanya pengeluaran biasa yang kini berkategori Uncategorized (bukan subkategori, bukan transfer/pemasukan) yang boleh dipindah. */
export const isUncategorizedExpense = (t: Transaction): boolean => t.kind === "expense" && t.category === UNCATEGORIZED && !t.subcategory;

/** Aturan pertama (urutan daftar) yang teksnya ada di catatan (tidak peka huruf besar/kecil), atau undefined. */
export function matchRule(rules: readonly CategoryRule[], note: string): CategoryRule | undefined {
  const n = note.toLowerCase();
  return rules.find((r) => r.text.trim().length >= RULE_TEXT_MIN && n.includes(r.text.trim().toLowerCase()));
}

export interface RulePreview {
  /** Per aturan: transaksi yang akan dipindah (aturan pertama menang; satu transaksi hanya di satu aturan). */
  groups: { rule: CategoryRule; matches: Transaction[] }[];
  /** Pengeluaran Uncategorized yang diperiksa. */
  considered: number;
  /** Tidak cocok aturan apa pun (tetap Uncategorized). */
  unmatched: number;
  totalMatched: number;
}

export function previewRules(rules: readonly CategoryRule[], txs: readonly Transaction[]): RulePreview {
  const groups = rules.map((rule) => ({ rule, matches: [] as Transaction[] }));
  let considered = 0, matched = 0;
  for (const t of txs) {
    if (!isUncategorizedExpense(t)) continue;
    considered++;
    const r = matchRule(rules, t.note);
    if (!r) continue;
    groups.find((g) => g.rule.id === r.id)!.matches.push(t);
    matched++;
  }
  return { groups: groups.filter((g) => g.matches.length > 0), considered, unmatched: considered - matched, totalMatched: matched };
}

export function chunk<T>(items: readonly T[], size = RECATEGORIZE_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
