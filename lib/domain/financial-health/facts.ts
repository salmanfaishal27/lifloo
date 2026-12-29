import { accountBalance, activeAccounts, loanTotals, moneyRole, sumByKind } from "../finance";
import { totalOutstandingDebt, type DebtWithProgress } from "../debts";
import { addDays, diffDays, parseDate, toIso } from "../time";
import type { Account, Bill, Budget, Category, Goal, HistoryMeta, Transaction } from "../types";
import type { AccountFacts, BillFacts, CategoryFacts, HealthFacts, HealthPeriod } from "./types";

/** Data mentah yang dibaca aturan (bentuk sama dengan sebagian `Snapshot`). */
export interface HealthSource {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  categories: readonly Category[];
  budgets: readonly Budget[];
  bills: readonly Bill[];
  goals?: readonly Goal[];
  /** Tanpa daftar ini, atau bila `modules.debts` false, sisa utang dianggap tidak diketahui. */
  debts?: readonly Pick<DebtWithProgress, "principal" | "paid" | "settled">[];
  modules?: { debts?: boolean };
  /** Snapshot berjendela: tanggal transaksi tertua yang sebenarnya (riwayat penuh) dipakai untuk historyDays & cakupan bulan. */
  history?: Pick<HistoryMeta, "firstTxDate">;
}

export function daysInMonthOf(date: string): number {
  const d = parseDate(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function healthPeriod(today: string): HealthPeriod {
  const monthStart = `${today.slice(0, 7)}-01`;
  const daysInMonth = daysInMonthOf(today);
  const daysElapsed = diffDays(today, monthStart) + 1;
  return {
    today, monthStart, daysInMonth, daysElapsed,
    monthEnd: addDays(monthStart, daysInMonth - 1),
    daysLeft: daysInMonth - daysElapsed,
    rollingStart: addDays(today, -29),
  };
}

function shiftMonth(monthStart: string, delta: number): string {
  const d = parseDate(monthStart);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1)));
}

const sum = (xs: readonly Transaction[]) => xs.reduce((s, t) => s + t.amount, 0);

/**
 * Mengagregasi data mentah menjadi `HealthFacts` untuk satu "hari ini".
 * - `historyDays`: hari sejak transaksi pertama (inklusif).
 * - Pemasukan/pengeluaran mengikuti `sumByKind`: transfer dan pinjaman tidak dihitung, patungan yang diganti mengurangi total pengeluaran.
 * - Rata-rata pengeluaran bulanan: sampai 3 bulan kalender penuh sebelum bulan ini, hanya bulan
 *   yang seluruhnya tercakup riwayat (transaksi pertama jatuh pada atau sebelum tanggal 1 bulan itu).
 */
export function buildHealthFacts(src: HealthSource, today: string): HealthFacts {
  const p = healthPeriod(today);
  const txs = src.transactions.filter((t) => t.date <= today);
  const firstInData = txs.reduce<string | null>((m, t) => (m === null || t.date < m ? t.date : m), null);
  const known = src.history?.firstTxDate;
  const first = known && known <= today && (firstInData === null || known < firstInData) ? known : firstInData;
  const historyDays = first ? diffDays(today, first) + 1 : 0;

  const inRange = (t: Transaction, a: string, b: string) => t.date >= a && t.date <= b;
  const expenses = txs.filter((t) => moneyRole(t) === "expense");
  const income30 = sumByKind(txs, "income", [p.rollingStart, today]);

  const prevStart = shiftMonth(p.monthStart, -1);
  const prevEnd = addDays(p.monthStart, -1);
  const prevSame = addDays(prevStart, p.daysElapsed - 1);
  const prevTo = prevSame < prevEnd ? prevSame : prevEnd;

  const bydCat = (name: string, a: string, b: string) => sum(expenses.filter((t) => t.category === name && inRange(t, a, b)));
  const budgets = src.budgets.filter((b) => b.month === today.slice(0, 7));
  const categories: CategoryFacts[] = src.categories
    .filter((c) => c.kind === "expense")
    .map((c) => ({
      name: c.name, essential: c.essential, fixed: c.fixed, debt: c.debt,
      budget: budgets.find((b) => b.category === c.name)?.amount ?? 0,
      mtd: bydCat(c.name, p.monthStart, today),
      prev: bydCat(c.name, prevStart, prevTo),
      r30: bydCat(c.name, p.rollingStart, today),
    }));

  const monthTotals: number[] = [];
  for (let i = 1; i <= 3; i++) {
    const ms = shiftMonth(p.monthStart, -i);
    if (!first || first > ms) continue;
    const me = addDays(shiftMonth(ms, 1), -1);
    monthTotals.push(sumByKind(txs, "expense", [ms, me]));
  }
  // Rata-rata <= 0 (penggantian patungan melebihi belanja) tidak bisa menjadi pembagi: dianggap belum ada.
  const avg = monthTotals.length ? Math.round(monthTotals.reduce((a, b) => a + b, 0) / monthTotals.length) : 0;
  const avgMonthlyExpense = avg > 0 ? avg : null;

  const accounts: AccountFacts[] = activeAccounts([...src.accounts]).map((a) => ({
    name: a.name, purpose: a.purpose, balance: accountBalance(a, txs),
  }));
  const unpaid = src.bills.filter((b) => !b.paid);
  const bills: BillFacts[] = unpaid.map((b) => ({ name: b.name, amount: b.amount, dueDate: b.dueDate, category: b.category }));
  const emergencyIds = new Set(src.accounts.filter((a) => a.purpose === "emergency" && !a.archived).map((a) => a.id));
  const goal = (src.goals ?? []).find((g) => g.status === "Active" && g.linkedAccountId && emergencyIds.has(g.linkedAccountId));

  return {
    today, historyDays, income30, loans30: loanTotals(txs, [p.rollingStart, today]), avgMonthlyExpense, categories, accounts, bills,
    debts: src.debts && src.modules?.debts !== false ? totalOutstandingDebt(src.debts) : null,
    counts: { transactions: txs.length, budgets: budgets.length, bills: unpaid.length, goals: (src.goals ?? []).filter((g) => g.status === "Active" && !!g.linkedAccountId).length },
    goalName: goal?.name ?? null,
  };
}
