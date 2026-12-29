/**
 * Fakta analisis keuangan untuk kartu "AI analysis". Murni (tanpa I/O). SEMUA angka dihitung di sini (deterministik);
 * model hanya menulis laporan dari angka jadi ini. Memakai fungsi domain yang sudah ada (buildFinancialHealth, computeNetWorth,
 * accountBalance, billStatus) dan tidak menghitung ulang aturannya.
 */
import { totalOutstandingDebt, type DebtWithProgress } from "../domain/debts";
import { accountBalance, activeAccounts, billStatus, loanTotals, moneyRole, sumByKind } from "../domain/finance";
import { buildFinancialHealth, resolveThresholds, type FinancialHealthThresholds, type HealthReport } from "../domain/financial-health";
import { computeNetWorth } from "../domain/networth";
import { diffDays, prevMonth } from "../domain/time";
import type { Account, Bill, Budget, Category, Transaction } from "../domain/types";
import { percent1, rupiah } from "./format";
import { sanitizeLabel, sanitizeNote } from "./sanitize";

export type AnalysisPeriod = "month" | "quarter";
export type AnalysisScope = "summary" | "with_notes";

/** Bahasa laporan (konstanta tunggal). Ubah di sini bila pemilik ingin bahasa lain. */
export const AI_REPORT_LANGUAGE = "Indonesian";
export const ANALYSIS_MAX_CHARS = 30_000;
export const ANALYSIS_MAX_PAGES: Record<AnalysisPeriod, number> = { month: 3, quarter: 6 };
/** Jumlah bulan kalender yang dibaca (termasuk bulan ini) dan yang tampil di tabel tren. */
export const ANALYSIS_READ_MONTHS: Record<AnalysisPeriod, number> = { month: 6, quarter: 12 };
export const ANALYSIS_TREND_MONTHS: Record<AnalysisPeriod, number> = { month: 6, quarter: 12 };
const TOP_CATS = 8, TOP_TX = 10, MAX_LIST = 15;

export interface AnalysisInput {
  today: string;
  timezone: string;
  period: AnalysisPeriod;
  scope: AnalysisScope;
  /** Akun dengan saldo awal terkoreksi terhadap `balanceTxs` (window(today)). */
  accounts: readonly Account[];
  balanceTxs: readonly Transaction[];
  /** Transaksi dalam jendela baca, terbaru dulu. */
  txs: readonly Transaction[];
  readTruncated: boolean;
  categories: readonly Category[];
  budgets: readonly Budget[];
  bills: readonly Bill[];
  /** null = gagal dibaca (tidak diketahui, bukan nol). */
  debts: readonly DebtWithProgress[] | null;
  thresholds?: Partial<FinancialHealthThresholds> | null;
}
export interface AnalysisFacts { text: string; chars: number; rows: number; truncated: boolean; limits: string[] }

const rpn = rupiah;
const pct1 = percent1;

/** Selisih persen; null bila pembanding 0 (tidak dapat dihitung). */
export function changePct(cur: number, prev: number): number | null {
  return prev === 0 ? null : ((cur - prev) * 100) / Math.abs(prev);
}
/** Savings rate = (income − expense) / income; null bila income 0. */
export function savingsRate(income: number, expense: number): number | null {
  return income <= 0 ? null : ((income - expense) * 100) / income;
}
const fmtChange = (cur: number, prev: number) => {
  const p = changePct(cur, prev);
  return p === null ? (cur === 0 ? "no change" : "new (nothing before)") : `${p >= 0 ? "+" : ""}${pct1(p)}`;
};

export function monthKeysBack(month: string, n: number): string[] {
  const out: string[] = []; let m = month;
  for (let i = 0; i < n; i++) { out.unshift(m); m = prevMonth(m); }
  return out;
}

interface Totals { inc: number; exp: number }
function totalsFor(txs: readonly Transaction[], from: string, to: string): Totals {
  return { inc: sumByKind(txs, "income", [from, to]), exp: sumByKind(txs, "expense", [from, to]) };
}
function expenseByCategory(txs: readonly Transaction[], from: string, to: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of txs) {
    if (moneyRole(x) !== "expense" || x.date < from || x.date > to) continue;
    const k = sanitizeLabel(x.category || "Uncategorized");
    m.set(k, (m.get(k) ?? 0) + x.amount);
  }
  return m;
}

function lastDay(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
}

function healthLines(r: HealthReport): string[] {
  const out: string[] = [];
  out.push(`overall: ${r.overall.label}${r.overall.reason ? ` (${sanitizeLabel(r.overall.reason, 120)})` : ""}`);
  for (const c of r.overall.critical) out.push(`critical rule: ${c.key} - ${sanitizeLabel(c.text, 160)}`);
  const i = r.indicators;
  if (i.savings.status !== "no-data") out.push(`savings rate (rolling 30 days): ${pct1(i.savings.rate)} [${i.savings.status}]`);
  if (i.emergency.status !== "no-data") out.push(`emergency fund: ${percent1(i.emergency.months).replace("%", "")} months of average spending [${i.emergency.status}]`);
  if (i.budget.status !== "no-data") out.push(`budget: ${i.budget.over.length} over, ${i.budget.near.length} near limit, ${i.budget.safe} safe of ${i.budget.total}; used ${pct1(i.budget.usedPct)} [${i.budget.status}]${i.budget.over.length ? ` over: ${i.budget.over.map((c) => sanitizeLabel(c.name)).join(", ")}` : ""}`);
  out.push(`cash vs unpaid bills due soon: spendable ${rpn(i.cash.spendable)}, bills due ${rpn(i.cash.billsDue)}, left after bills ${rpn(i.cash.left)} [${i.cash.status}]`);
  if (i.balance.status !== "no-data") out.push(`total balance after ${i.balance.debts === null ? "bills due soon (debts not included)" : "debts and bills due soon"}: ${rpn(i.balance.real)}${i.balance.months === null ? "" : `, ${percent1(i.balance.months).replace("%", "")} months of average spending`} [${i.balance.status}]`);
  if (i.debt.status !== "no-data") out.push(`debt payments vs income: ${pct1(i.debt.pct)} [${i.debt.status}]`);
  if (i.essential.status !== "no-data") out.push(`essential spending share: ${pct1(i.essential.pct)} of income [${i.essential.status}]`);
  if (i.projection.status !== "no-data") out.push(`month-end projection: ${pct1(i.projection.pct)} of budget, projected ${rpn(i.projection.projected)} vs budget ${rpn(i.projection.budget)} [${i.projection.status}]`);
  return out;
}

export function buildAnalysisFacts(i: AnalysisInput): AnalysisFacts {
  const limits: string[] = [];
  const nowMonth = i.today.slice(0, 7);
  const monthStart = `${nowMonth}-01`;
  const daysElapsed = diffDays(i.today, monthStart) + 1;
  const daysInMonth = Number(lastDay(nowMonth).slice(8));
  const q = i.period === "quarter";

  // Jendela bandingan.
  const curTo = i.today;
  let curFrom: string, prevFrom: string, prevTo: string, curLabel: string, prevLabel: string;
  if (!q) {
    const pm = prevMonth(nowMonth);
    curFrom = monthStart; prevFrom = `${pm}-01`; prevTo = lastDay(pm);
    curLabel = `${nowMonth} (month to date: day ${daysElapsed} of ${daysInMonth})`; prevLabel = `${pm} (full month)`;
  } else {
    const ks = monthKeysBack(nowMonth, 6);   // 6 bulan: 3 sebelumnya + 3 terakhir (termasuk bulan ini)
    curFrom = `${ks[3]}-01`; prevFrom = `${ks[0]}-01`; prevTo = lastDay(ks[2]);
    curLabel = `${ks[3]} to ${nowMonth} (3 months, current month to date)`; prevLabel = `${ks[0]} to ${ks[2]} (3 full months)`;
  }
  const cur = totalsFor(i.txs, curFrom, curTo), prev = totalsFor(i.txs, prevFrom, prevTo);

  const out: string[] = [];
  out.push(`CURRENCY: rupiah, already formatted as Rp with dot thousands separators | TIMEZONE: ${sanitizeLabel(i.timezone, 40)} | TODAY: ${i.today} | PERIOD MODE: ${i.period}`);
  out.push("All figures below were computed by code from the owner's records. Transfers between accounts and loans (given or repaid) are excluded from income and expense. Shared costs repaid by others are not income; they are already subtracted from expense.");

  out.push("", `[COMPARISON] current = ${curLabel}; previous = ${prevLabel}`);
  out.push("metric | current | previous | change");
  const sr = (t: Totals) => { const r = savingsRate(t.inc, t.exp); return r === null ? "n/a (no income)" : pct1(r); };
  out.push(`income | ${rpn(cur.inc)} | ${rpn(prev.inc)} | ${fmtChange(cur.inc, prev.inc)}`);
  out.push(`expense | ${rpn(cur.exp)} | ${rpn(prev.exp)} | ${fmtChange(cur.exp, prev.exp)}`);
  out.push(`net (income - expense) | ${rpn(cur.inc - cur.exp)} | ${rpn(prev.inc - prev.exp)} | ${rpn(cur.inc - cur.exp - (prev.inc - prev.exp))} absolute difference`);
  out.push(`savings rate | ${sr(cur)} | ${sr(prev)} |`);
  const cl = loanTotals(i.txs, [curFrom, curTo]), pl = loanTotals(i.txs, [prevFrom, prevTo]);
  for (const [label, k] of [["loans given (not counted above)", "given"], ["loans repaid (not counted above)", "repaid"], ["shared costs repaid (already subtracted from expense, not from any category)", "shared"]] as const) {
    if (cl[k] || pl[k]) out.push(`${label} | ${rpn(cl[k])} | ${rpn(pl[k])} | ${fmtChange(cl[k], pl[k])}`);
  }
  if (!q) out.push(`NOTE: the current month is only ${daysElapsed} of ${daysInMonth} days old, so compare totals with that in mind; the previous month is complete.`);
  const none = (from: string, to: string) => !i.txs.some((t) => t.kind !== "transfer" && t.date >= from && t.date <= to);
  if (none(prevFrom, prevTo)) limits.push("no records in the comparison period");
  if (none(curFrom, curTo)) limits.push("no records in the current period");

  // Tren.
  const months = monthKeysBack(nowMonth, ANALYSIS_TREND_MONTHS[i.period]);
  out.push("", "[TREND] month | income | expense | net | savings rate");
  for (const m of months) {
    const t = totalsFor(i.txs, `${m}-01`, lastDay(m));
    const r = savingsRate(t.inc, t.exp);
    out.push(`${m}${m === nowMonth ? " (to date)" : ""} | ${rpn(t.inc)} | ${rpn(t.exp)} | ${rpn(t.inc - t.exp)} | ${r === null ? "n/a" : pct1(r)}`);
  }
  const first = i.txs.reduce<string | null>((m, t) => (m === null || t.date < m ? t.date : m), null);
  if (i.readTruncated) limits.push("older months may be partial because the read was capped");
  else if (first && first > `${months[0]}-01`) limits.push(`records start ${first.slice(0, 7)}, so earlier months show zero`);
  if (!first) limits.push("no transactions found");
  const monthsWithData = new Set(i.txs.filter((t) => t.kind !== "transfer").map((t) => t.date.slice(0, 7))).size;
  if (monthsWithData === 1) limits.push("only one month of history");

  // Kategori.
  const cc = expenseByCategory(i.txs, curFrom, curTo), pc = expenseByCategory(i.txs, prevFrom, prevTo);
  const names = [...new Set([...cc.keys(), ...pc.keys()])].sort((a, b) => Math.max(cc.get(b) ?? 0, pc.get(b) ?? 0) - Math.max(cc.get(a) ?? 0, pc.get(a) ?? 0) || a.localeCompare(b)).slice(0, TOP_CATS);
  out.push("", "[TOP_EXPENSE_CATEGORIES] category | current | previous | change amount | change %");
  if (!names.length) out.push("(none)");
  for (const n of names) { const c = cc.get(n) ?? 0, p = pc.get(n) ?? 0; out.push(`${n} | ${rpn(c)} | ${rpn(p)} | ${rpn(c - p)} | ${fmtChange(c, p)}`); }

  // Anggaran (bulan berjalan).
  const bud = i.budgets.filter((b) => b.month === nowMonth && b.amount > 0);
  if (bud.length) {
    out.push("", `[BUDGETS ${nowMonth}] category | budget | spent so far | used`);
    const spent = expenseByCategory(i.txs, monthStart, i.today);
    for (const b of bud.slice(0, 20)) { const k = sanitizeLabel(b.category); const s = spent.get(k) ?? 0; out.push(`${k} | ${rpn(b.amount)} | ${rpn(s)} | ${pct1((s * 100) / b.amount)}`); }
  } else out.push("", `[BUDGETS ${nowMonth}] none set`);

  // Tagihan belum dibayar.
  const unpaid = i.bills.filter((b) => !b.paid).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  out.push("", `[UNPAID_BILLS] count ${unpaid.length}, total ${rpn(unpaid.reduce((s, b) => s + b.amount, 0))}; name | amount | due | status`);
  for (const b of unpaid.slice(0, MAX_LIST)) out.push(`${sanitizeLabel(b.name)} | ${rpn(b.amount)} | ${b.dueDate} | ${billStatus(b, i.today)}`);
  if (unpaid.length > MAX_LIST) out.push(`(+${unpaid.length - MAX_LIST} more not listed)`);

  // Utang + net worth.
  const nw = computeNetWorth({ accounts: i.accounts, transactions: i.balanceTxs, debts: i.debts ?? [], today: i.today, months: 1 });
  const activeDebts = (i.debts ?? []).filter((d) => totalOutstandingDebt([d]) > 0);
  if (activeDebts.length) {
    out.push("", `[DEBTS] count ${activeDebts.length}, total outstanding ${rpn(nw.debtsTotal)}; name | amount owed | paid | outstanding | monthly payment`);
    for (const d of activeDebts.slice(0, MAX_LIST)) out.push(`${sanitizeLabel(d.name)} | ${rpn(d.principal)} | ${rpn(d.paid)} | ${rpn(totalOutstandingDebt([d]))} | ${rpn(d.monthlyPayment ?? 0)}`);
  } else out.push("", i.debts ? "[DEBTS] none recorded" : "[DEBTS] could not be read");
  if (!i.debts) limits.push("debts could not be read, so they are not subtracted anywhere");
  out.push("", `[NET_WORTH] accounts total ${rpn(nw.accountsTotal)} | debts outstanding ${rpn(nw.debtsTotal)} | net worth ${rpn(nw.netWorth)} (estimated assets are not included)`);

  out.push("", "[ACCOUNT_BALANCES] name | type | purpose | balance");
  for (const a of activeAccounts([...i.accounts]).slice(0, 40)) out.push(`${sanitizeLabel(a.name)} | ${a.type} | ${a.purpose} | ${rpn(accountBalance(a, i.balanceTxs))}`);

  // Financial Health (fungsi domain yang ada). Akun dibasiskan ulang agar saldo benar untuk transaksi jendela baca.
  const rebased = i.accounts.map((a) => ({ ...a, openingBalance: accountBalance(a, i.balanceTxs) - accountBalance({ ...a, openingBalance: 0 }, i.txs) }));
  const report = buildFinancialHealth({ accounts: rebased, transactions: i.txs.filter((t) => t.date <= i.today), categories: i.categories, budgets: i.budgets, bills: i.bills, debts: i.debts ?? undefined }, i.today, resolveThresholds(i.thresholds));
  out.push("", "[FINANCIAL_HEALTH] results of LIFLOO's own rules (do not recompute)");
  for (const l of healthLines(report)) out.push(l);

  // Transaksi terbesar (hanya with_notes).
  let rows = 0;
  if (i.scope === "with_notes") {
    const big = i.txs.filter((t) => moneyRole(t) === "expense" && t.date >= curFrom && t.date <= curTo).sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date)).slice(0, TOP_TX);
    const names2 = new Map(i.accounts.map((a) => [a.id, sanitizeLabel(a.name)]));
    out.push("", "[LARGEST_EXPENSES_CURRENT_PERIOD] date | amount | category | account | note");
    if (!big.length) out.push("(none)");
    for (const t of big) { out.push(`${t.date} | ${rpn(t.amount)} | ${sanitizeLabel(t.category || "Uncategorized")} | ${names2.get(t.accountId) ?? "?"} | ${sanitizeNote(t.note)}`); rows++; }
  }

  if (limits.length) out.push("", `DATA LIMITS FOUND BY CODE: ${limits.join("; ")}.`);
  let text = out.join("\n");
  let truncated = false;
  if (text.length > ANALYSIS_MAX_CHARS) { text = text.slice(0, ANALYSIS_MAX_CHARS); truncated = true; limits.push("data was cut to fit the size cap"); }
  return { text, chars: text.length, rows, truncated, limits };
}
