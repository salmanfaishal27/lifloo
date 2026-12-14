/**
 * Konteks keuangan ringkas untuk satu pertanyaan. Murni (tanpa I/O): dipanggil dengan data yang sudah diambil
 * lewat panggilan berhalaman. Tidak pernah memuat id, owner id, nomor akun, atau pengaturan selain mata uang/zona waktu.
 */
import { accountBalance } from "../domain/finance";
import type { Account, Transaction } from "../domain/types";
import { sanitizeLabel, sanitizeNote } from "./sanitize";

export const AI_MAX_ROWS = 300;
export const AI_MAX_CHARS = 60_000;
/** Tinjauan agregat: 12 bulan kalender terakhir (bulan ini + 11 sebelumnya). */
export const AI_MONTHS = 12;
/** Batas baca dari database: 6 halaman x 500 baris. */
export const AI_PAGE_SIZE = 500;
export const AI_MAX_PAGES = 6;
const TOP_CATEGORIES_PER_MONTH = 12;

export type AiScope = "summary" | "with_notes";

export interface ContextInput {
  today: string;
  timezone: string;
  /** Akun dengan saldo awal sudah terkoreksi terhadap `balanceTxs` (window(today)). */
  accounts: readonly Account[];
  balanceTxs: readonly Transaction[];
  /** Transaksi 12 bulan terakhir, terbaru dulu. */
  txs: readonly Transaction[];
  /** true bila pembacaan dihentikan oleh batas halaman (bulan tertua mungkin parsial). */
  readTruncated: boolean;
  scope: AiScope;
  question: string;
}
export interface ContextResult { text: string; rows: number; chars: number; truncated: boolean }

export const monthsBack = (today: string, n = AI_MONTHS): string => {
  const [y, m] = today.split("-").map(Number);
  const idx = y * 12 + (m - 1) - (n - 1);
  return `${String(Math.floor(idx / 12)).padStart(4, "0")}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
};

const STOP = new Set(["the", "and", "for", "how", "much", "what", "did", "was", "were", "have", "has", "this", "that", "with", "from", "last", "month", "bulan", "yang", "apa", "berapa", "untuk", "dari", "dan", "saya", "aku", "ini", "itu", "pada", "ada", "total", "all", "any", "spend", "spent", "habis"]);
export function keywords(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)))].slice(0, 12);
}

export function buildContext(i: ContextInput): ContextResult {
  const names = new Map(i.accounts.map((a) => [a.id, sanitizeLabel(a.name)]));
  const money = (n: number) => String(Math.round(n));
  const out: string[] = [];
  out.push(`CURRENCY: IDR (whole rupiah) | TIMEZONE: ${sanitizeLabel(i.timezone, 40)} | TODAY: ${i.today}`);

  out.push("", "[ACCOUNT_BALANCES] name | type | current balance");
  for (const a of i.accounts.filter((x) => !x.archived).slice(0, 40)) {
    out.push(`${sanitizeLabel(a.name)} | ${a.type} | ${money(accountBalance(a, i.balanceTxs))}`);
  }

  // Agregat: hanya income/expense (transfer bukan pemasukan/pengeluaran).
  const monthly = new Map<string, { inc: number; exp: number }>();
  const byCat = new Map<string, Map<string, number>>();
  for (const t of i.txs) {
    if (t.kind === "transfer") continue;
    const m = t.date.slice(0, 7);
    const mm = monthly.get(m) ?? { inc: 0, exp: 0 };
    if (t.kind === "income") mm.inc += t.amount; else mm.exp += t.amount;
    monthly.set(m, mm);
    const key = `${t.kind} | ${sanitizeLabel(t.category || "Uncategorized")}`;
    const cm = byCat.get(m) ?? new Map<string, number>();
    cm.set(key, (cm.get(key) ?? 0) + t.amount);
    byCat.set(m, cm);
  }
  const months = [...monthly.keys()].sort().reverse();
  out.push("", `[MONTHLY_TOTALS] month | income | expense | net${i.readTruncated ? " (oldest months may be partial)" : ""}`);
  for (const m of months) { const v = monthly.get(m)!; out.push(`${m} | ${money(v.inc)} | ${money(v.exp)} | ${money(v.inc - v.exp)}`); }
  out.push("", "[CATEGORY_TOTALS] month | kind | category | total (top categories per month)");
  for (const m of months) {
    const top = [...byCat.get(m)!.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_CATEGORIES_PER_MONTH);
    for (const [k, v] of top) out.push(`${m} | ${k} | ${money(v)}`);
  }

  let rows = 0;
  let truncated = i.readTruncated;
  if (i.scope === "with_notes") {
    const kw = keywords(i.question);
    const score = (t: Transaction) => {
      const hay = `${t.note} ${t.category} ${t.subcategory}`.toLowerCase();
      let s = 0; for (const k of kw) if (hay.includes(k)) s++;
      return s;
    };
    const pool = i.txs.map((t, idx) => ({ t, idx, s: kw.length ? score(t) : 0 }));
    const matched = pool.filter((p) => p.s > 0).sort((a, b) => b.s - a.s || a.idx - b.idx);
    const picked = new Map<number, Transaction>();
    for (const p of matched) { if (picked.size >= AI_MAX_ROWS) break; picked.set(p.idx, p.t); }
    for (const p of pool) { if (picked.size >= AI_MAX_ROWS) break; if (!picked.has(p.idx)) picked.set(p.idx, p.t); }
    const chosen = [...picked.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t);   // terbaru dulu
    if (chosen.length < i.txs.length) truncated = true;
    out.push("", "[TRANSACTIONS] date | amount | kind | category | account | note (most relevant and most recent only)");
    let size = out.join("\n").length;
    for (const t of chosen) {
      const acc = names.get(t.accountId) ?? "?";
      const to = t.kind === "transfer" && t.toAccountId ? ` -> ${names.get(t.toAccountId) ?? "?"}` : "";
      const line = `${t.date} | ${money(t.amount)} | ${t.kind} | ${sanitizeLabel(t.category || (t.kind === "transfer" ? "-" : "Uncategorized"))} | ${acc}${to} | ${sanitizeNote(t.note)}`;
      if (size + line.length + 1 > AI_MAX_CHARS - 200) { truncated = true; break; }
      out.push(line); size += line.length + 1; rows++;
    }
  }
  if (truncated) out.push("", "NOTE: data was truncated to stay within size limits; say so if the answer may depend on missing rows.");
  let text = out.join("\n");
  if (text.length > AI_MAX_CHARS) text = text.slice(0, AI_MAX_CHARS);
  return { text, rows, chars: text.length, truncated };
}
