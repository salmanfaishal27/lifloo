import { describe, expect, it } from "vitest";
import { buildAnalysisFacts } from "../ai/analysis";
import { buildContext } from "../ai/context";
import { buildSummary } from "../export/build";
import { createMemoryRepositories } from "../adapters/memory";
import { loadLoans } from "../loans";
import { createShowcaseSeed } from "../showcase/seed";
import {
  accountBalance, buildFinancialHealth, buildHealthFacts, buildReview, DEFAULT_THRESHOLDS, expenseByCategory, loanTotals, monthRange, moneyRole, netCashFlow,
  reviewPeriod, spentInCategory, sumByKind, windowStartFor, type Account, type Category, type Snapshot, type Transaction,
} from "./index";

const today = "2026-12-30", DEC = monthRange("2026-12"), NOV = monthRange("2026-11");
const acc: Account = { id: "a", name: "Bank", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 };
let n = 0;
const tx = (date: string, kind: Transaction["kind"], amount: number, category = ""): Transaction =>
  ({ id: `x${++n}`, date, kind, amount, accountId: "a", category, subcategory: "", note: "" });
const cat = (name: string, kind: Category["kind"]): Category => ({ name, kind, subcategories: [], essential: false, fixed: false, debt: false });
const categories = [cat("Food", "expense"), cat("Loans given", "expense"), cat("Salary", "income"), cat("Loans repaid", "income"), cat("Shared costs repaid", "income")];

const pay = tx("2026-12-05", "income", 10_000, "Salary"), food = tx("2026-12-06", "expense", 4_000, "Food");
const lent = tx("2026-12-07", "expense", 3_000, "Loans given"), repaid = tx("2026-12-08", "income", 1_000, "Loans repaid");
const shared = (amount: number, date = "2026-12-09") => tx(date, "income", amount, "Shared costs repaid");

const review = (txs: Transaction[], day = today) => {
  const r = buildReview(reviewPeriod("monthly", day, day), {
    transactions: txs, tasks: [], habits: [], checkinSet: new Set(), budgets: [], bills: [], journal: [], goals: [], agenda: [],
    coverage: { txFrom: null, doneTasksFrom: null, checkinsFrom: null, activities: true, agenda: true },
  }, day);
  if (!r.money.available) throw new Error("money unavailable");
  return r.money;
};
const totals = (txs: Transaction[], r = DEC) => [sumByKind(txs, "income", r), sumByKind(txs, "expense", r)];
const facts = (txs: Transaction[], day = today) => buildHealthFacts({ accounts: [acc], transactions: txs, categories, budgets: [], bills: [] }, day);

describe("loans and shared costs in totals", () => {
  it.each([["loan only", [lent]], ["repayment only", [repaid]], ["both in one period", [lent, repaid]]])("%s: no total changes", (_, extra) => {
    expect(totals([pay, food, ...extra])).toEqual([10_000, 4_000]);
    expect(totals(extra)).toEqual([0, 0]);
    expect(expenseByCategory([food, ...extra], DEC)).toEqual([{ category: "Food", amount: 4_000 }]);
  });
  it("a loan and its repayment in different months leave both months alone", () => {
    const txs = [pay, food, tx("2026-11-07", "expense", 3_000, "Loans given"), repaid];
    expect(totals(txs, NOV)).toEqual([0, 0]);
    expect(totals(txs)).toEqual([10_000, 4_000]);
    expect(loanTotals(txs, NOV)).toEqual({ given: 3_000, repaid: 0, shared: 0 });
    expect(loanTotals(txs, DEC)).toEqual({ given: 0, repaid: 1_000, shared: 0 });
  });
  it("a shared-cost repayment lowers spending in the month it arrives and is not income", () => {
    const txs = [pay, tx("2026-11-20", "expense", 5_000, "Food"), food, shared(1_500)];
    expect(totals(txs, NOV)).toEqual([0, 5_000]);
    expect(totals(txs)).toEqual([10_000, 2_500]);
    expect(netCashFlow(txs, DEC)).toBe(7_500);
    expect(expenseByCategory(txs, DEC).reduce((s, c) => s + c.amount, 0) - loanTotals(txs, DEC).shared).toBe(2_500);
    expect(spentInCategory(txs, "Food", "2026-12")).toBe(4_000);
  });
  it("repayments above spending give a negative total, with finite shares and no average to divide by", () => {
    const txs = [pay, food, shared(6_000)];
    expect(totals(txs)).toEqual([10_000, -2_000]);
    expect(review(txs)).toMatchObject({ expense: -2_000, net: 12_000, topCategories: [{ category: "Food", sharePct: 100 }] });
    expect(review([shared(6_000)]).topCategories).toEqual([]);
    const over = [tx("2026-10-20", "income", 1, "Salary"), tx("2026-11-02", "expense", 100, "Food"), shared(500, "2026-11-03")];
    expect(facts(over).avgMonthlyExpense).toBeNull();
    expect(JSON.stringify(buildFinancialHealth({ accounts: [acc], transactions: [...txs, ...over], categories, budgets: [], bills: [] }, today, DEFAULT_THRESHOLDS))).not.toMatch(/NaN/);
  });
  it("matches names in any case with outer spaces, only with the right kind", () => {
    const role = (kind: Transaction["kind"], category: string) => moneyRole({ kind, category });
    expect([role("expense", "  LOANS given "), role("income", "loans REPAID"), role("income", " shared Costs Repaid")]).toEqual(["lent", "repaid", "shared"]);
    expect([role("income", "Loans given"), role("expense", "Loans repaid"), role("expense", "Shared costs repaid"), role("transfer", "Loans given"), role("expense", "Loans")])
      .toEqual(["income", "expense", "expense", "transfer", "expense"]);
  });
  it("balances still move by every record", () => {
    expect(accountBalance(acc, [pay, food, lent, repaid, shared(1_500)])).toBe(1_000_000 + 10_000 - 4_000 - 3_000 + 1_000 + 1_500);
  });
  it("Financial Health: monthly average, savings rate and the no-income state follow the rule", () => {
    const txs = [tx("2026-10-01", "income", 1, "Salary"), tx("2026-11-05", "expense", 9_000, "Food"), tx("2026-11-06", "expense", 5_000, "Loans given"), shared(1_000, "2026-11-07")];
    expect(facts(txs).avgMonthlyExpense).toBe(4_000); // (0 + 8.000) / 2 bulan penuh
    expect(facts([repaid, shared(500)]).income30).toBe(0);
    expect(buildFinancialHealth({ accounts: [acc], transactions: [...txs, repaid], categories, budgets: [], bills: [] }, today, DEFAULT_THRESHOLDS).dataState).toBe("no-income");
  });
});

describe("money owed per person", () => {
  const loan = (date: string, amount: number, subcategory: string) => ({ ...tx(date, "expense", amount, "Loans given"), subcategory });
  const back = (date: string, amount: number, subcategory: string) => ({ ...tx(date, "income", amount, "Loans repaid"), subcategory });
  const txs = [
    loan("2024-01-05", 11_000_000, "Person A"), back("2024-02-05", 6_000_000, "person a "), back("2026-12-05", 500_000, "Person A"),
    loan("2025-01-05", 100, "Person B"), back("2025-02-05", 100, "Person B"), loan("2025-01-06", 100, "Person C"), back("2025-02-06", 130, "Person C"),
    loan("2025-03-01", 700, ""), back("2026-12-06", 200, ""), food, pay,
  ];
  const expected = [
    { person: "Person A", given: 11_000_000, repaid: 6_500_000, remaining: 4_500_000, overpaid: 0 },
    { person: "", given: 700, repaid: 200, remaining: 500, overpaid: 0 },
    { person: "Person B", given: 100, repaid: 100, remaining: 0, overpaid: 0 },
    { person: "Person C", given: 100, repaid: 130, remaining: 0, overpaid: 30 },
  ];
  it("covers unnamed, settled and overpaid loans, and history before the snapshot window", async () => {
    const repo = createMemoryRepositories({ ...createShowcaseSeed(today), transactions: txs, categories }).transactions;
    const win = await repo.window(windowStartFor(today));
    expect(win.history.truncated).toBe(true);
    expect(await loadLoans(repo, win, categories)).toEqual(expected);
    expect(await loadLoans(repo, { transactions: txs }, categories)).toEqual(expected);
    expect(await loadLoans(repo, win, [cat("Food", "expense")])).toEqual([]);
  });
  it("reads every page and refuses a partial sum", async () => {
    const win = { transactions: [], history: { windowStart: "2026-08-02", truncated: true, firstTxDate: "2024-01-05" } };
    const pages = (last: number) => ({ page: async (q: { cursor?: string }) => ({ items: [loan("2024-01-05", 1, "Person A")], nextCursor: Number(q.cursor ?? 0) < last ? String(Number(q.cursor ?? 0) + 1) : null }) });
    expect(await loadLoans(pages(2), win, [cat("Loans given", "expense")])).toMatchObject([{ remaining: 3 }]);
    await expect(loadLoans(pages(99), win, [cat("Loans given", "expense")])).rejects.toThrow(/too many/);
  });
});

describe("every screen agrees on the demo month", () => {
  const d: Snapshot = createShowcaseSeed(today);
  const inc = sumByKind(d.transactions, "income", DEC), exp = sumByKind(d.transactions, "expense", DEC), loans = loanTotals(d.transactions, DEC);
  it("the demo exercises the rule", () => {
    expect(loans).toEqual({ given: 0, repaid: 200_000, shared: 40_000 });
    expect(loanTotals(d.transactions, NOV)).toEqual({ given: 500_000, repaid: 0, shared: 0 });
  });
  it("Finance/Overview, Insights, Review and Financial Health give the same income and spending", () => {
    // 30 Desember: jendela 30 hari = 1-30 Desember, sama dengan bulan berjalan.
    const s = buildFinancialHealth(d, today, DEFAULT_THRESHOLDS).indicators;
    expect(s.savings).toMatchObject({ income: inc, expenses: exp, loans });
    expect(s.essential.status !== "no-data" && s.essential.essential + s.essential.discretionary - s.essential.shared).toBe(exp);
    expect(review(d.transactions)).toMatchObject({ income: inc, expense: exp, loans });
    expect(expenseByCategory(d.transactions, DEC).reduce((a, c) => a + c.amount, 0) - loans.shared).toBe(exp);
  });
  it("text for external analysis uses the same totals and states loans separately", () => {
    const base = { today, timezone: "Asia/Jakarta", accounts: d.accounts, balanceTxs: [], txs: d.transactions, readTruncated: false };
    const facts = buildAnalysisFacts({ ...base, period: "month", scope: "with_notes", categories: d.categories, budgets: d.budgets, bills: d.bills, debts: d.debts }).text;
    const id = (v: number) => `Rp ${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
    expect(facts).toContain(`income | ${id(inc)} |`);
    expect(facts).toContain(`expense | ${id(exp)} |`);
    expect(facts).toContain("loans given (not counted above) | Rp 0 | Rp 500.000 |");
    expect(facts).toContain("loans repaid (not counted above) | Rp 200.000 | Rp 0 |");
    expect(facts).not.toContain("Loans given |");
    const ctx = buildContext({ ...base, scope: "with_notes", question: "" }).text;
    expect(ctx).toContain(`2026-12 | ${inc} | ${exp} | ${inc - exp}`);
    expect(ctx).toContain("2026-12 | 0 | 200000 | 40000");
    expect(ctx).toContain("| 500000 | loan given (not expense) | Loans given |");
    expect(buildContext({ ...base, scope: "summary", question: "" }).text).not.toContain("Friend");
  });
  it("the export summary matches, while account movement stays raw", () => {
    const rows = buildSummary(d, { kind: "all" }, [], new Date("2026-12-30T00:00:00Z")).rows;
    const val = (k: string) => rows.find((r) => r[0] === k)?.[1];
    expect(val("Transactions: total income (IDR)")).toBe(sumByKind(d.transactions, "income"));
    expect(val("Transactions: total expense (IDR)")).toBe(sumByKind(d.transactions, "expense"));
    expect(val("Transactions: loans given, not in total expense (IDR)")).toBe(500_000);
    const a1 = d.accounts.find((a) => a.id === "a1")!;
    expect(val(`Account: ${a1.name}`)).toBe(accountBalance(a1, d.transactions));
  });
});
