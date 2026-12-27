import { describe, expect, it } from "vitest";
import { buildFinancialHealth, buildHealthFacts, daysInMonthOf, healthPeriod } from ".";
import { createSeed } from "../../adapters/memory/seed";
import type { Account, Bill, Budget, Category, Transaction } from "../types";
import type { HealthSource } from "./facts";

const acc = (id: string, openingBalance: number, purpose: Account["purpose"] = "spendable", archived = false): Account =>
  ({ id, name: id, type: "Bank", purpose, openingBalance, archived });
const cat = (name: string, kind: Category["kind"] = "expense", flags: Partial<Category> = {}): Category =>
  ({ name, kind, subcategories: [], essential: false, fixed: false, debt: false, ...flags });
let n = 0;
const tx = (date: string, kind: Transaction["kind"], amount: number, category = "Food", accountId = "a1", toAccountId?: string): Transaction =>
  ({ id: `t${++n}`, date, kind, amount, accountId, toAccountId, category: kind === "transfer" ? "" : category, subcategory: "", note: "" });
const src = (txs: Transaction[], extra: Partial<HealthSource> = {}): HealthSource => ({
  accounts: [acc("a1", 0)], transactions: txs, categories: [cat("Food"), cat("Salary", "income")], budgets: [], bills: [], ...extra,
});
const TODAY = "2026-12-12";

describe("healthPeriod", () => {
  it("computes month boundaries and counters", () => {
    expect(healthPeriod(TODAY)).toEqual({
      today: TODAY, monthStart: "2026-12-01", monthEnd: "2026-12-31", daysInMonth: 31, daysElapsed: 12, daysLeft: 19, rollingStart: "2026-11-13",
    });
  });
  it("handles February, leap years and the first/last day", () => {
    expect(daysInMonthOf("2027-02-10")).toBe(28);
    expect(daysInMonthOf("2028-02-10")).toBe(29);
    expect(healthPeriod("2026-12-01")).toMatchObject({ daysElapsed: 1, daysLeft: 30 });
    expect(healthPeriod("2026-12-31")).toMatchObject({ daysElapsed: 31, daysLeft: 0 });
  });
});

describe("buildHealthFacts", () => {
  it("debts: outstanding total, settled debts are 0, unknown when missing or the module is unavailable", () => {
    const debts = [{ principal: 1_000, paid: 400, settled: false }, { principal: 9_000, paid: 0, settled: true }];
    expect(buildHealthFacts(src([], { debts }), TODAY).debts).toBe(600);
    expect(buildHealthFacts(src([], { debts: [] }), TODAY).debts).toBe(0);
    expect(buildHealthFacts(src([], { debts: [], modules: { debts: false } }), TODAY).debts).toBeNull();
    expect(buildHealthFacts(src([]), TODAY).debts).toBeNull();
  });
  it("total balance leaves archived accounts out", () => {
    const x = buildFinancialHealth(src([], { accounts: [acc("a1", -5), acc("a2", 900, "other", true)], debts: [] }), TODAY).indicators.balance;
    expect(x).toMatchObject({ status: "risk", total: -5, real: -5 });
  });
  it("historyDays counts from the first transaction, inclusive", () => {
    expect(buildHealthFacts(src([tx("2026-12-12", "expense", 1)]), TODAY).historyDays).toBe(1);
    expect(buildHealthFacts(src([tx("2026-12-01", "expense", 1)]), TODAY).historyDays).toBe(12);
    expect(buildHealthFacts(src([]), TODAY).historyDays).toBe(0);
  });
  it("ignores transactions dated after today", () => {
    const f = buildHealthFacts(src([tx("2026-12-20", "income", 5_000_000), tx("2026-12-02", "expense", 100)]), TODAY);
    expect(f.income30).toBe(0);
    expect(f.counts.transactions).toBe(1);
  });
  it("income30 uses the rolling 30-day window (today − 29 … today), inclusive, transfers excluded", () => {
    const f = buildHealthFacts(src([
      tx("2026-11-12", "income", 1_000_000, "Salary"), // 31 days back: outside
      tx("2026-11-13", "income", 2_000_000, "Salary"), // first day inside
      tx("2026-12-12", "income", 4_000_000, "Salary"),
      tx("2026-12-05", "transfer", 9_000_000, "", "a1", "a2"),
    ]), TODAY);
    expect(f.income30).toBe(6_000_000);
  });
  it("category figures: month-to-date, same days last month, rolling 30 days; income categories excluded", () => {
    const f = buildHealthFacts(src([
      tx("2026-12-03", "expense", 100), tx("2026-12-12", "expense", 50),
      tx("2026-11-12", "expense", 70), // in last month's first 12 days
      tx("2026-11-13", "expense", 30), // after the same-days cut-off, but inside the rolling window
      tx("2026-11-01", "expense", 10), // before the rolling window
      tx("2026-12-01", "income", 999, "Salary"),
    ]), TODAY);
    expect(f.categories.map((c) => c.name)).toEqual(["Food"]);
    expect(f.categories[0]).toMatchObject({ mtd: 150, prev: 80, r30: 180 });
  });
  it("same-days comparison is clipped to the length of a shorter previous month", () => {
    const f = buildHealthFacts(src([tx("2027-02-28", "expense", 40), tx("2027-03-02", "expense", 5)]), "2027-03-31");
    expect(f.categories[0]).toMatchObject({ prev: 40, mtd: 5 });
  });
  it("budgets and flags come from the current month's budget and the category", () => {
    const f = buildHealthFacts(src([tx("2026-12-02", "expense", 1)], {
      categories: [cat("Food", "expense", { essential: true, fixed: true, debt: true })],
      budgets: [{ month: "2026-12", category: "Food", amount: 500 }, { month: "2026-11", category: "Food", amount: 999 }] as Budget[],
    }), TODAY);
    expect(f.categories[0]).toMatchObject({ budget: 500, essential: true, fixed: true, debt: true });
    expect(f.counts.budgets).toBe(1);
  });
  describe("average monthly expense (last 3 full months covered by history)", () => {
    const hist = [tx("2026-09-01", "expense", 3_000_000), tx("2026-10-15", "expense", 6_000_000), tx("2026-11-20", "expense", 9_000_000), tx("2026-12-02", "expense", 77)];
    it("averages Sep, Oct and Nov; the current month is excluded", () => {
      expect(buildHealthFacts(src(hist), TODAY).avgMonthlyExpense).toBe(6_000_000);
    });
    it("a month only partly covered by history is skipped", () => {
      const f = buildHealthFacts(src([tx("2026-10-15", "expense", 6_000_000), tx("2026-11-20", "expense", 9_000_000)]), TODAY);
      expect(f.avgMonthlyExpense).toBe(9_000_000); // October began before the first record
    });
    it("null when no full month exists", () => {
      expect(buildHealthFacts(src([tx("2026-12-02", "expense", 77)]), TODAY).avgMonthlyExpense).toBeNull();
      expect(buildHealthFacts(src([]), TODAY).avgMonthlyExpense).toBeNull();
    });
    it("transfers and income never count as spending; result is a whole rupiah", () => {
      const f = buildHealthFacts(src([tx("2026-10-01", "expense", 100), tx("2026-10-02", "transfer", 5_000, "", "a1", "a2"), tx("2026-11-05", "expense", 101), tx("2026-10-03", "income", 9_999, "Salary")]), TODAY);
      expect(f.avgMonthlyExpense).toBe(101); // (100 + 101) ÷ 2 = 100.5 → 101
    });
    it("only looks back three months", () => {
      const f = buildHealthFacts(src([tx("2026-06-01", "expense", 600_000_000), tx("2026-09-01", "expense", 3_000_000), tx("2026-10-01", "expense", 3_000_000), tx("2026-11-01", "expense", 3_000_000)]), TODAY);
      expect(f.avgMonthlyExpense).toBe(3_000_000);
    });
  });
  it("accounts: balances include transfers; archived accounts are excluded; purposes carried over", () => {
    const f = buildHealthFacts(src([tx("2026-12-02", "transfer", 3_000, "", "a1", "a2")], {
      accounts: [acc("a1", 10_000), acc("a2", 0, "emergency"), acc("a3", 5_000, "spendable", true)],
    }), TODAY);
    expect(f.accounts).toEqual([
      { name: "a1", purpose: "spendable", balance: 7_000 },
      { name: "a2", purpose: "emergency", balance: 3_000 },
    ]);
  });
  it("bills: only unpaid ones, with their category", () => {
    const bills: Bill[] = [
      { id: "b1", name: "Paid", amount: 1, dueDate: "2026-12-01", frequency: "Monthly", paid: true, paidOn: "2026-12-01" },
      { id: "b2", name: "Open", amount: 2, dueDate: "2026-12-20", frequency: "Monthly", paid: false, category: "Food" },
    ];
    const f = buildHealthFacts(src([], { bills }), TODAY);
    expect(f.bills).toEqual([{ name: "Open", amount: 2, dueDate: "2026-12-20", category: "Food" }]);
    expect(f.counts.bills).toBe(1);
  });
});

describe("end to end with the app's sample data (today = 2026-12-12)", () => {
  const s = createSeed();
  const r = buildFinancialHealth(s, "2026-12-12");
  it("is deterministic", () => {
    expect(buildFinancialHealth(s, "2026-12-12")).toEqual(r);
  });
  it("derives income, history and the overdue phone installment from the sample", () => {
    expect(r.dataState).toBe("ready");
    expect(r.historyDays).toBe(42);
    expect(r.indicators.savings).toMatchObject({ income: 21_250_000, expenses: 4_904_000 });
    expect(r.suggestions.map((x) => x.key)).toContain("BILL_OVERDUE:Phone installment (7/12)");
  });
  it("sample emergency fund is 23,000,000 ÷ the November average", () => {
    expect(r.indicators.emergency).toMatchObject({ balance: 23_000_000, avgMonthly: 5_040_000 });
  });
  it("the same data a day earlier than any record yields not-enough-data", () => {
    const early = buildFinancialHealth({ ...s, transactions: s.transactions.filter((t) => t.date >= "2026-12-05") }, "2026-12-12");
    expect(early.overall.key).toBe("no-data");
    expect(early.suggestions.map((x) => x.id)).toContain("FEW_DAYS");
  });
});
