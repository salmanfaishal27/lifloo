/**
 * Angka terhitung untuk MCP. Tidak ada rumus di sini: semuanya fungsi domain yang sama dengan layar aplikasi,
 * dari jendela data yang sama (`transactions.window` = saldo dari view database, jadi benar untuk riwayat penuh).
 */
import {
  CHECKIN_WINDOW_DAYS, accountBalance, addDays, buildFinancialHealth, buildReview, computeNetWorth, expenseByCategory, loanTotals,
  monthEndOf, monthOf, resolveThresholds, reviewPeriod, sumByKind, todayInJakarta, windowStartFor, type ReviewKind, type Snapshot, type Transaction,
} from "../domain";
import { loadLoans } from "../loans";
import { TX_PAGE_MAX, type FinanceRepositories } from "../repositories";
import { InvalidInputError } from "../repositories/errors";
import { REVIEW_TX_MAX_PAGES, findReflection, loadReviewInput } from "../review/load";
import type { ApiContext } from "./router";

/** Semua akun (termasuk arsip) dengan saldo sekarang dari view `v_account_balances`. */
export async function accountsWithBalance(finance: FinanceRepositories) {
  const w = await finance.transactions.window(todayInJakarta());
  return w.accounts.map((a) => ({
    id: a.id, name: a.name, type: a.type, purpose: a.purpose, archived: !!a.archived,
    balance: accountBalance(a, w.transactions), openingBalance: a.trueOpeningBalance ?? a.openingBalance,
  }));
}

/** Seluruh transaksi pada rentang. Melewati batas = ditolak, tidak pernah dijumlahkan sebagian. */
async function allTransactions(finance: FinanceRepositories, from: string, to: string): Promise<Transaction[]> {
  const out: Transaction[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < REVIEW_TX_MAX_PAGES; i++) {
    const page = await finance.transactions.page({ from, to, limit: TX_PAGE_MAX, cursor });
    out.push(...page.items);
    if (!page.nextCursor) return out;
    cursor = page.nextCursor;
  }
  throw new InvalidInputError(`That period has more than ${REVIEW_TX_MAX_PAGES * TX_PAGE_MAX} transactions. Ask for a shorter period.`);
}

export async function financeSummary(ctx: ApiContext, o: { from?: string; to?: string }) {
  const { finance, life } = ctx;
  const today = todayInJakarta();
  const from = o.from ?? `${monthOf(o.to ?? today)}-01`, to = o.to ?? monthEndOf(monthOf(from));
  if (from > to) throw new InvalidInputError("The end date must not be before the start date.");
  const [txs, win, categories, budgets, bills, debts, goals, assets, settings] = await Promise.all([
    allTransactions(finance, from, to), finance.transactions.window(windowStartFor(today)), finance.categories.list(), finance.budgets.list(),
    finance.bills.list(), finance.debts.list(), life.goals.list(), life.assets.list(), ctx.settings.get(),
  ]);
  const income = sumByKind(txs, "income"), expenses = sumByKind(txs, "expense"), loans = loanTotals(txs);
  const now = { accounts: win.accounts, transactions: win.transactions, history: win.history, debts };
  const health = buildFinancialHealth({ ...now, categories, budgets, bills, goals }, today, resolveThresholds(settings.financeHealth));
  const loansByPersonAllTime = await loadLoans(finance.transactions, win, categories);
  return {
    period: { from, to, transactions: txs.length },
    income, expenses, net: income - expenses,
    loansGiven: loans.given, loansRepaid: loans.repaid, sharedCostsRepaid: loans.shared, loansByPersonAllTime,
    expensesByCategory: expenseByCategory(txs, [from, to]),
    netWorthToday: computeNetWorth({ ...now, assets, today }),
    financialHealthToday: {
      overall: health.overall, historyDays: health.historyDays, indicators: health.indicators,
      suggestions: health.suggestions.map(({ priority, title, why, impact }) => ({ priority, title, why, impact })),
    },
  };
}

export async function periodReview(ctx: ApiContext, kind: ReviewKind, date?: string) {
  const { finance, life, activities } = ctx;
  const today = todayInJakarta();
  const period = reviewPeriod(kind, date ?? today, today);
  const [win, budgets, bills, tasks, agenda, habits, checkins, goals, journal] = await Promise.all([
    finance.transactions.window(windowStartFor(today)), finance.budgets.list(), finance.bills.list(), activities.tasks.list(), activities.agenda.list(),
    life.habits.list(), life.checkins.list(addDays(today, -CHECKIN_WINDOW_DAYS)), life.goals.list(), life.journal.list(),
  ]);
  const modules = { activities: activities.tasks.available?.() ?? true, agenda: activities.agenda.available?.() ?? true };
  // Hanya bagian Snapshot yang dibaca loadReviewInput.
  const snap = { ...win, budgets, bills, tasks, agenda, habits, checkins, goals, journal, modules } as unknown as Snapshot;
  const input = await loadReviewInput({ transactions: finance.transactions, agenda: activities.agenda }, snap, period, today);
  return { ...buildReview(period, input, today), reflection: findReflection(journal, period) ?? null };
}
