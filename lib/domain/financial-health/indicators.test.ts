import { describe, expect, it } from "vitest";
import { evaluateFinancialHealth } from ".";
import { cat, healthy, makeFacts, needsAttention, noIncome, notEnoughData, TODAY } from "./fixtures";
import { computeIndicators, categoryBudgetState } from "./indicators";
import { healthPeriod } from "./facts";
import { DEFAULT_THRESHOLDS as T } from "./thresholds";
import type { HealthFacts } from "./types";

const ind = (f: HealthFacts, t = T) => computeIndicators(f, { ...t });
const MISC = (r30: number, over: Partial<ReturnType<typeof cat>> = {}) => ({ ...cat("Misc", false, false, 0, 0, 0, r30), ...over });
/** Income 1,000,000 and one category with the given 30-day spending. */
const inc1m = (cats: ReturnType<typeof cat>[], extra: Partial<HealthFacts> = {}) => makeFacts({ income30: 1_000_000, categories: cats, ...extra });

describe("Total balance = (all balances − debts − upcoming bills) ÷ average monthly expenses", () => {
  /** Average 1,000,000 a month; one account of each purpose. */
  const b = (balance: number, extra: Partial<HealthFacts> = {}) => ind(makeFacts({
    avgMonthlyExpense: 1_000_000, bills: [],
    accounts: [{ name: "S", purpose: "spendable", balance }, { name: "E", purpose: "emergency", balance: 0 }, { name: "O", purpose: "other", balance: 0 }], ...extra,
  })).balance;
  it("counts every active account, whatever its purpose", () => {
    const accounts: HealthFacts["accounts"] = [{ name: "S", purpose: "spendable", balance: 1_000_000 }, { name: "E", purpose: "emergency", balance: 2_000_000 }, { name: "O", purpose: "other", balance: 4_000_000 }];
    expect(b(0, { accounts, debts: 1_000_000 })).toMatchObject({ status: "ok", total: 7_000_000, debts: 1_000_000, bills: 0, real: 6_000_000, months: 6 });
  });
  it("just below, at and above 1 and 3 months", () => {
    expect(b(999_999).status).toBe("risk");
    expect(b(1_000_000).status).toBe("attention");
    expect(b(2_999_999).status).toBe("attention");
    expect(b(3_000_000).status).toBe("ok");
  });
  it("uses the custom limits", () => {
    const f = makeFacts({ avgMonthlyExpense: 1_000_000, bills: [], accounts: [{ name: "S", purpose: "spendable", balance: 3_000_000 }] });
    expect(ind(f, { ...T, balGood: 4 }).balance.status).toBe("attention");
    expect(ind(f, { ...T, balGood: 6, balRisk: 4 }).balance.status).toBe("risk");
  });
  it("zero or negative is At risk, with or without a monthly average and even with a 0-month limit", () => {
    for (const avgMonthlyExpense of [1_000_000, null]) {
      expect(b(5, { debts: 5, avgMonthlyExpense })).toMatchObject({ status: "risk", real: 0 });
      expect(b(5, { debts: 9, avgMonthlyExpense })).toMatchObject({ status: "risk", real: -4 });
    }
    expect(ind(makeFacts({ debts: 999_000_000 }), { ...T, balRisk: 0 }).balance.status).toBe("risk");
  });
  it("no accounts, or a positive balance without an average, is no data with a reason", () => {
    expect(b(0, { accounts: [], debts: 5 })).toEqual({ status: "no-data", reason: "No active accounts yet." });
    expect(b(5, { avgMonthlyExpense: null })).toEqual({ status: "no-data", reason: "Needs one full month of expenses to average." });
  });
  const bills = [
    { name: "Overdue", amount: 10, dueDate: "2026-12-01" },
    { name: "Installment", amount: 200, dueDate: "2026-12-20", category: "Loan" },
    { name: "Last day", amount: 3_000, dueDate: "2026-12-26", category: "Food" },
    { name: "Later", amount: 40_000, dueDate: "2026-12-27" },
  ];
  const categories = [cat("Loan", true, true, 0, 0, 0, 0, true), cat("Food", true, false, 0, 0, 0, 0)];
  it("subtracts bills due within the window, overdue included", () => {
    expect(b(9_000_000, { bills, categories })).toMatchObject({ bills: 3_210, skippedBills: 0, real: 8_996_790 });
  });
  it("does not subtract an installment twice when debts are subtracted", () => {
    expect(b(9_000_000, { bills, categories, debts: 1_000_000 })).toMatchObject({ bills: 3_010, skippedBills: 200, real: 7_996_990 });
  });
  it("unavailable debts stay unknown (null), and debt bills are then subtracted", () => {
    expect(b(9_000_000, { bills, categories, debts: null })).toMatchObject({ status: "ok", debts: null, bills: 3_210, skippedBills: 0 });
  });
});

describe("1. Savings rate = (income − expenses) ÷ income × 100, last 30 days", () => {
  const s = (exp: number) => ind(inc1m([MISC(exp)])).savings;
  it("normal case from the needs-attention sample", () => {
    const x = ind(needsAttention()).savings;
    expect(x).toMatchObject({ status: "ok", income: 21_250_000, expenses: 15_325_000, saved: 5_925_000 });
    expect(x.status === "ok" && x.rate).toBeCloseTo(27.88, 2);
  });
  it("exactly at the on-track threshold (20%) is OK; one rupiah more spending is Needs attention", () => {
    expect(s(800_000).status).toBe("ok");
    expect(s(800_001).status).toBe("attention");
  });
  it("exactly at the risk threshold (5%) is Needs attention; one rupiah more is At risk", () => {
    expect(s(950_000).status).toBe("attention");
    expect(s(950_001).status).toBe("risk");
  });
  it("negative savings rate is At risk", () => {
    const x = s(1_250_000);
    expect(x).toMatchObject({ status: "risk", saved: -250_000 });
    expect(x.status === "risk" && x.rate).toBe(-25);
  });
  it("no income → no data; too few days → no data", () => {
    expect(ind(noIncome()).savings).toEqual({ status: "no-data", reason: "Needs income recorded in the last 30 days." });
    expect(ind(notEnoughData()).savings).toEqual({ status: "no-data", reason: "Needs 14 days of records (5 so far)." });
  });
  it("respects custom thresholds", () => {
    expect(ind(inc1m([MISC(800_000)]), { ...T, saveGood: 25 }).savings.status).toBe("attention");
  });
});

describe("2. Emergency fund coverage = emergency balance ÷ average monthly expenses", () => {
  const e = (balance: number, avg: number | null = 1_000_000) =>
    ind(makeFacts({ avgMonthlyExpense: avg, accounts: [{ name: "EF", purpose: "emergency", balance }] })).emergency;
  it("normal case from the sample: 23,000,000 ÷ 15,100,000 ≈ 1.5 months → Needs attention", () => {
    const x = ind(needsAttention()).emergency;
    expect(x.status).toBe("attention");
    expect(x.status === "attention" && x.months).toBeCloseTo(1.523, 3);
  });
  it("exactly at target (6 months) is OK; one rupiah less is Needs attention", () => {
    expect(e(6_000_000).status).toBe("ok");
    expect(e(5_999_999).status).toBe("attention");
  });
  it("exactly 1 month is Needs attention; below 1 month is At risk", () => {
    expect(e(1_000_000).status).toBe("attention");
    expect(e(999_999).status).toBe("risk");
    expect(e(0).status).toBe("risk");
  });
  it("sums several emergency accounts and ignores spendable ones", () => {
    const x = ind(makeFacts({ avgMonthlyExpense: 1_000_000, accounts: [
      { name: "A", purpose: "emergency", balance: 3_000_000 }, { name: "B", purpose: "emergency", balance: 3_000_000 },
      { name: "C", purpose: "spendable", balance: 99_000_000 }] })).emergency;
    expect(x).toMatchObject({ status: "ok", balance: 6_000_000 });
  });
  it("no emergency account → no data", () => {
    expect(ind(notEnoughData()).emergency).toEqual({ status: "no-data", reason: "No account is marked as Emergency fund." });
  });
  it("no full month of expenses (null or 0) → no data", () => {
    expect(e(5_000_000, null)).toEqual({ status: "no-data", reason: "Needs one full month of expenses to average." });
    expect(e(5_000_000, 0).status).toBe("no-data");
  });
  it("respects a custom target", () => {
    expect(ind(makeFacts({ avgMonthlyExpense: 1_000_000, accounts: [{ name: "EF", purpose: "emergency", balance: 3_000_000 }] }), { ...T, emTarget: 3 }).emergency.status).toBe("ok");
  });
});

describe("3. Budget adherence (calendar month to date)", () => {
  const DEC31 = "2026-12-31"; // day 31 of 31: projection equals spent, so only the percent rules apply
  const one = (c: ReturnType<typeof cat>, over: Partial<HealthFacts> = {}) => makeFacts({ today: DEC31, categories: [c], bills: [], ...over });
  const status = (mtd: number, budget = 1_000_000) => categoryBudgetState(cat("X", false, false, budget, mtd, 0, 0), one(cat("X", false, false, budget, mtd, 0, 0)), healthPeriod(DEC31), T);
  it("below 80% is safe, exactly 80% is near limit", () => {
    expect(status(799_999).status).toBe("safe");
    expect(status(800_000).status).toBe("near");
  });
  it("exactly 100% is near limit (not over); above 100% is over", () => {
    expect(status(1_000_000).status).toBe("near");
    expect(status(1_000_001).status).toBe("over");
  });
  it("a category without a budget is never flagged and not counted", () => {
    const b = ind(makeFacts({ categories: [cat("X", false, false, 0, 9_999_999, 0, 0)] })).budget;
    expect(b).toEqual({ status: "no-data", reason: "Set budgets for your main categories." });
  });
  it("sample: Dining out near (92%), Groceries on pace to exceed, 8 of 10 safe → Needs attention", () => {
    const b = ind(needsAttention()).budget;
    expect(b.status).toBe("attention");
    if (b.status === "no-data") throw new Error();
    expect(b.near.map((c) => c.name)).toEqual(["Dining out"]);
    expect(b.pace.map((c) => c.name)).toEqual(["Groceries"]);
    expect(b.over).toEqual([]);
    expect([b.safe, b.total, b.totalBudget, b.totalSpent]).toEqual([8, 10, 14_575_000, 9_858_000]);
    expect(b.usedPct).toBeCloseTo(67.64, 2);
  });
  it("any category over budget makes the indicator At risk", () => {
    const b = ind(makeFacts({ categories: [cat("Dining out", false, false, 1_000_000, 1_000_001, 0, 0), cat("Y", false, false, 1_000_000, 0, 0, 0)] })).budget;
    expect(b.status).toBe("risk");
  });
  it("fixed category: spent plus unpaid bills due this month above budget → near; paid/later bills ignored", () => {
    const fixed = (bills: HealthFacts["bills"]) => ind(makeFacts({ categories: [cat("Bills", true, true, 1_000_000, 400_000, 0, 0)], bills })).budget;
    const near = fixed([{ name: "a", amount: 600_001, dueDate: "2026-12-28", category: "Bills" }]);
    expect(near.status === "attention" && near.near[0]).toMatchObject({ name: "Bills", upcoming: 600_001, projected: 1_000_001 });
    expect(fixed([{ name: "a", amount: 600_000, dueDate: "2026-12-28", category: "Bills" }]).status).toBe("ok");
    expect(fixed([{ name: "a", amount: 900_000, dueDate: "2027-01-05", category: "Bills" }]).status).toBe("ok");
    expect(fixed([{ name: "a", amount: 900_000, dueDate: "2026-12-28", category: "Other" }]).status).toBe("ok");
  });
  it("overdue unpaid bills still count toward the fixed category projection", () => {
    const b = ind(makeFacts({ categories: [cat("Bills", true, true, 1_000_000, 400_000, 0, 0)], bills: [{ name: "a", amount: 700_000, dueDate: "2026-12-01", category: "Bills" }] })).budget;
    expect(b.status).toBe("attention");
  });
  describe("pace flag (needs ≥ 7 days into the month, variable categories only)", () => {
    // 15 Nov: 15 of 30 days elapsed, so projection = 2 × spent.
    const pace = (mtd: number, today = "2026-11-15") =>
      ind(makeFacts({ today, categories: [cat("V", false, false, 1_000_000, mtd, 0, 0)], bills: [] })).budget;
    it("projected exactly 110% of budget is not flagged; one rupiah of spending more is", () => {
      expect(pace(550_000).status).toBe("ok");
      const b = pace(550_001);
      expect(b.status).toBe("attention");
      expect(b.status === "attention" && b.pace.map((c) => c.name)).toEqual(["V"]);
    });
    it("is not evaluated before day 7", () => {
      expect(pace(300_000, "2026-11-06").status).toBe("ok");
      expect(pace(300_000, "2026-11-07").status).toBe("attention");
    });
    it("fixed categories never get a pace flag", () => {
      const b = ind(makeFacts({ today: "2026-11-15", categories: [cat("F", true, true, 1_000_000, 700_000, 0, 0)], bills: [] })).budget;
      expect(b.status).toBe("ok");
    });
  });
  it("pace uses the custom pace threshold", () => {
    const f = makeFacts({ today: "2026-11-15", categories: [cat("V", false, false, 1_000_000, 550_001, 0, 0)], bills: [] });
    expect(ind(f, { ...T, budPace: 120 }).budget.status).toBe("ok");
  });
});

describe("4. Cash vs upcoming bills = spendable ÷ unpaid bills due within 14 days", () => {
  const bill = (amount: number, dueDate = "2026-12-20") => ({ name: "B", amount, dueDate });
  const c = (spendable: number, bills: HealthFacts["bills"], extra: HealthFacts["accounts"] = []) =>
    ind(makeFacts({ bills, accounts: [{ name: "S", purpose: "spendable", balance: spendable }, ...extra] })).cash;
  it("sample: 10,080,000 spendable vs 536,000 due → OK; the 28 Dec premium is beyond the window", () => {
    const x = ind(needsAttention()).cash;
    expect(x).toMatchObject({ status: "ok", spendable: 10_080_000, billsDue: 536_000, left: 9_544_000, laterTotal: 1_450_000, horizon: "2026-12-26" });
    expect(x.ratio).toBeCloseTo(18.8, 1);
    expect(x.daysOfSpending).toBeCloseTo(9_544_000 / (1_200_000 / 12 * 0 + (820_000 + 1_100_000 + 295_000 + 90_000 + 298_000 + 240_000) / 12), 6);
  });
  it("no bills due → OK with infinite cover", () => {
    expect(c(0, [])).toMatchObject({ status: "ok", ratio: Infinity, billsDue: 0 });
  });
  it("exactly 1.5× is OK; one rupiah less is Needs attention", () => {
    expect(c(1_500_000, [bill(1_000_000)]).status).toBe("ok");
    expect(c(1_499_999, [bill(1_000_000)]).status).toBe("attention");
  });
  it("exactly 1.0× is Needs attention; one rupiah less is At risk (saldo tidak cukup untuk tagihan)", () => {
    expect(c(1_000_000, [bill(1_000_000)]).status).toBe("attention");
    expect(c(999_999, [bill(1_000_000)]).status).toBe("risk");
  });
  it("overdue bills count; bills exactly at the horizon count; one day later does not", () => {
    expect(c(500_000, [bill(1_000_000, "2026-12-01")]).status).toBe("risk");
    expect(c(500_000, [bill(1_000_000, "2026-12-26")]).status).toBe("risk");
    expect(c(500_000, [bill(1_000_000, "2026-12-27")])).toMatchObject({ status: "ok", laterTotal: 1_000_000 });
  });
  it("emergency and other accounts are excluded from spendable cash", () => {
    const x = c(100_000, [bill(1_000_000)], [{ name: "EF", purpose: "emergency", balance: 50_000_000 }, { name: "O", purpose: "other", balance: 9_000_000 }]);
    expect(x).toMatchObject({ status: "risk", spendable: 100_000 });
  });
  it("sums several bills; look-ahead window is configurable", () => {
    expect(c(1_000_000, [bill(600_000), bill(600_000)]).status).toBe("risk");
    const f = makeFacts({ bills: [bill(1_000_000, "2026-12-19")], accounts: [{ name: "S", purpose: "spendable", balance: 500_000 }] });
    expect(ind(f, { ...T, billDays: 5 }).cash.status).toBe("ok");
    expect(ind(f, { ...T, billDays: 7 }).cash.status).toBe("risk");
  });
  it("days of spending is null without variable spending", () => {
    expect(ind(makeFacts({ categories: [cat("F", true, true, 0, 5_000_000, 0, 0)] })).cash.daysOfSpending).toBeNull();
  });
  it("still computed when there is not enough data", () => {
    expect(ind(notEnoughData()).cash.status).toBe("ok");
  });
});

describe("5. Debt payments ÷ income × 100 (debt-flagged categories, last 30 days)", () => {
  const d = (debt: number, income = 1_000_000) =>
    ind(makeFacts({ income30: income, categories: [cat("Loan", true, true, 0, 0, 0, debt, true), MISC(100_000)] })).debt;
  it("sample: 725,000 of 21,250,000 = 3.4% → OK", () => {
    const x = ind(needsAttention()).debt;
    expect(x).toMatchObject({ status: "ok", debt: 725_000 });
    expect(x.status === "ok" && x.pct).toBeCloseTo(3.41, 2);
  });
  it("exactly 15% is OK; 15.0001% is Needs attention", () => {
    expect(d(150_000).status).toBe("ok");
    expect(d(150_001).status).toBe("attention");
  });
  it("exactly 35% is Needs attention; above is At risk", () => {
    expect(d(350_000).status).toBe("attention");
    expect(d(350_001).status).toBe("risk");
  });
  it("no debt recorded → OK at 0%", () => {
    expect(ind(inc1m([MISC(100_000)])).debt).toMatchObject({ status: "ok", pct: 0, debt: 0 });
  });
  it("non-debt categories are ignored; no income / short history → no data", () => {
    expect(ind(noIncome()).debt.status).toBe("no-data");
    expect(ind(notEnoughData()).debt).toEqual({ status: "no-data", reason: "Needs 14 days of records." });
  });
});

describe("6. Essential spending ÷ income × 100 (essential-flagged categories, last 30 days)", () => {
  const e = (essential: number, discretionary = 0) =>
    ind(inc1m([cat("Need", true, false, 0, 0, 0, essential), cat("Want", false, false, 0, 0, 0, discretionary)])).essential;
  it("sample: 12,035,000 ÷ 21,250,000 = 56.6% → OK, with the split of total spending", () => {
    const x = ind(needsAttention()).essential;
    expect(x).toMatchObject({ status: "ok", essential: 12_035_000, discretionary: 3_290_000, total: 15_325_000 });
    expect(x.status === "ok" && x.top).toEqual([{ name: "Housing", amount: 5_500_000 }, { name: "Groceries", amount: 2_300_000 }]);
  });
  it("exactly 60% is OK; above is Needs attention", () => {
    expect(e(600_000).status).toBe("ok");
    expect(e(600_001).status).toBe("attention");
  });
  it("exactly 75% is Needs attention; above is At risk", () => {
    expect(e(750_000).status).toBe("attention");
    expect(e(750_001).status).toBe("risk");
  });
  it("discretionary = total − essential", () => {
    expect(e(300_000, 200_000)).toMatchObject({ essential: 300_000, discretionary: 200_000, total: 500_000 });
  });
  it("no income / short history → no data", () => {
    expect(ind(noIncome()).essential.status).toBe("no-data");
    expect(ind(notEnoughData()).essential.status).toBe("no-data");
  });
});

describe("7. Projected month-end spending ÷ total budget (needs ≥ 7 days into the month)", () => {
  // Fixed category: projection = spent + unpaid bills due this month (exact numbers, no pace rounding).
  const p = (billAmount: number, today = TODAY) =>
    ind(makeFacts({ today, categories: [cat("Bills", true, true, 1_000_000, 500_000, 0, 0)], bills: [{ name: "x", amount: billAmount, dueDate: `${today.slice(0, 7)}-28`, category: "Bills" }] })).projection;
  it("sample: 16,345,416 projected vs 14,575,000 budget = 112% → Needs attention, drivers named", () => {
    const x = ind(needsAttention()).projection;
    expect(x).toMatchObject({ status: "attention", projected: 16_345_416, budget: 14_575_000, gap: 1_770_416 });
    expect(x.status === "attention" && x.pct).toBeCloseTo(112.15, 2);
    expect(x.status === "attention" && x.drivers.map((d) => d.name)).toEqual(["Dining out", "Groceries"]);
  });
  it("exactly 100% is OK; one rupiah above is Needs attention", () => {
    expect(p(500_000).status).toBe("ok");
    expect(p(500_001).status).toBe("attention");
  });
  it("exactly 125% is Needs attention; one rupiah above is At risk", () => {
    expect(p(750_000).status).toBe("attention");
    expect(p(750_001).status).toBe("risk");
  });
  it("needs at least 7 days into the month", () => {
    expect(p(100_000, "2026-12-06")).toEqual({ status: "no-data", reason: "Needs at least 7 days into the month." });
    expect(p(100_000, "2026-12-07").status).toBe("ok");
  });
  it("no budgets → no data; short history → no data", () => {
    expect(ind(makeFacts({ categories: [MISC(1)] })).projection).toEqual({ status: "no-data", reason: "Set budgets to compare against." });
    expect(ind(notEnoughData()).projection.status).toBe("no-data");
  });
  it("is computed even with no income", () => {
    expect(ind(noIncome()).projection.status).toBe("attention");
  });
  it("gap is negative when under budget", () => {
    const x = ind(healthy()).projection;
    expect(x.status === "ok" && x.gap).toBeLessThan(0);
    expect(x.status === "ok" && x.pct).toBeCloseTo(92.2, 1);
  });
});

describe("8. Spending trend vs same days last month (information only)", () => {
  const t = (mtd: number, prev: number) => {
    // A second category with last-month history keeps the indicator from being "no data".
    const x = ind(makeFacts({ categories: [cat("V", false, false, 0, mtd, prev, 0), cat("Anchor", false, false, 0, 1, 1, 0)] })).trend;
    if (x.status === "no-data") return x;
    return x.rows.find((r) => r.name === "V")!;
  };
  it("up needs both ≥ +25% and ≥ Rp 100,000", () => {
    expect(t(500_000, 400_000)).toMatchObject({ kind: "up", diff: 100_000, changePct: 25 });
    expect(t(499_999, 400_000)).toMatchObject({ kind: "flat" }); // 24.99%
    expect(t(299_999, 200_000)).toMatchObject({ kind: "flat" }); // +49.99% but only 99,999
  });
  it("down at −10% or lower, flat just above", () => {
    expect(t(900_000, 1_000_000)).toMatchObject({ kind: "down", changePct: -10 });
    expect(t(900_001, 1_000_000)).toMatchObject({ kind: "flat" });
  });
  it("a category new this month counts as new only from Rp 100,000", () => {
    expect(t(100_000, 0)).toMatchObject({ kind: "new", changePct: null });
    expect(t(99_999, 0)).toMatchObject({ kind: "flat" });
  });
  it("fixed categories are left out; rows sorted by increase; status is 'info' (never scored)", () => {
    const x = ind(needsAttention()).trend;
    if (x.status === "no-data") throw new Error();
    expect(x.status).toBe("info");
    expect(x.rows.map((r) => r.name)).not.toContain("Housing");
    expect(x.rows.map((r) => r.name)).toEqual(["Dining out", "Health", "Shopping", "Groceries", "Transport", "Entertainment"]);
    expect(x.rows.find((r) => r.name === "Entertainment")).toMatchObject({ kind: "down" });
    expect(x.anyUp).toBe(true);
  });
  it("no previous month at all → no data", () => {
    expect(ind(notEnoughData()).trend).toEqual({ status: "no-data", reason: "Needs a previous month to compare." });
    expect(ind(makeFacts({ categories: [cat("V", false, false, 0, 500_000, 0, 0)] })).trend.status).toBe("no-data");
  });
  it("custom trend thresholds apply", () => {
    const f = makeFacts({ categories: [cat("V", false, false, 0, 450_000, 400_000, 0)] });
    expect(ind(f, { ...T, trendPct: 10, trendMin: 50_000 }).trend.status === "info" && (ind(f, { ...T, trendPct: 10, trendMin: 50_000 }).trend as { rows: { kind: string }[] }).rows[0].kind).toBe("up");
  });
});

describe("pure and deterministic", () => {
  it("returns the same report for the same input regardless of the system clock", () => {
    const a = JSON.stringify(evaluateFinancialHealth(needsAttention()));
    const realNow = Date.now;
    try {
      Date.now = () => new Date("2031-05-05T00:00:00Z").getTime();
      expect(JSON.stringify(evaluateFinancialHealth(needsAttention()))).toBe(a);
    } finally {
      Date.now = realNow;
    }
  });
  it("does not mutate its input", () => {
    const f = needsAttention();
    const copy = structuredClone(f);
    evaluateFinancialHealth(f);
    expect(f).toEqual(copy);
  });
  it("all money results are whole rupiah", () => {
    const r = evaluateFinancialHealth(needsAttention());
    const b = r.indicators.budget;
    const c = r.indicators.cash;
    if (b.status === "no-data") throw new Error();
    for (const s of b.categories) expect(Number.isInteger(s.projected)).toBe(true);
    expect(Number.isInteger(c.left)).toBe(true);
  });
});
