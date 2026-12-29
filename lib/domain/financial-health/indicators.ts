import { addDays } from "../time";
import { healthPeriod } from "./facts";
import { percentOf } from "./format";
import type { FinancialHealthThresholds as T } from "./thresholds";
import type {
  CategoryBudgetState, CategoryFacts, DataState, HealthFacts, HealthPeriod, Indicators, NoData, TrendRow,
} from "./types";

const noData = (reason: string): NoData => ({ status: "no-data", reason });

export function dataStateOf(f: HealthFacts, t: T): DataState {
  if (f.historyDays < t.minDays) return "short";
  if (f.income30 <= 0) return "no-income";
  return "ready";
}

/** Status anggaran satu kategori. Kategori tetap memakai belanja + tagihan jatuh tempo bulan ini. */
export function categoryBudgetState(c: CategoryFacts, f: HealthFacts, p: HealthPeriod, t: T): CategoryBudgetState {
  const upcoming = c.fixed
    ? f.bills.filter((b) => b.category === c.name && b.dueDate <= p.monthEnd).reduce((s, b) => s + b.amount, 0)
    : 0;
  const projected = c.fixed ? c.mtd + upcoming : Math.round((c.mtd * p.daysInMonth) / p.daysElapsed);
  let status: CategoryBudgetState["status"] = "safe";
  if (c.budget > 0) {
    if (c.mtd > c.budget) status = "over";
    else if (c.fixed) { if (projected > c.budget) status = "near"; }
    else if (c.mtd * 100 >= c.budget * t.budNear) status = "near";
  }
  const pace = !c.fixed && c.budget > 0 && status === "safe" && p.daysElapsed >= 7 && projected * 100 > c.budget * t.budPace;
  return {
    name: c.name, fixed: c.fixed, budget: c.budget, mtd: c.mtd, upcoming, projected,
    pct: percentOf(c.mtd, c.budget), projectedPct: percentOf(projected, c.budget), status, pace,
  };
}

/** Sembilan indikator (delapan terskor + tren). Fungsi murni: tanpa I/O, tanpa jam sistem. */
export function computeIndicators(f: HealthFacts, t: T): Indicators {
  const p = healthPeriod(f.today);
  const state = dataStateOf(f, t);
  const income = f.income30;
  const needDays = `Needs ${t.minDays} days of records (${f.historyDays} so far).`;
  const needIncome = "Needs income recorded in the last 30 days.";
  const cats = f.categories;
  const spent30 = cats.reduce((s, c) => s + c.r30, 0);
  const expenses30 = spent30 - f.loans30.shared;
  const budgeted = cats.filter((c) => c.budget > 0).map((c) => categoryBudgetState(c, f, p, t));

  // 1. Savings rate
  let savings: Indicators["savings"];
  if (state === "short") savings = noData(needDays);
  else if (income <= 0) savings = noData(needIncome);
  else {
    const saved = income - expenses30;
    const rate = percentOf(saved, income);
    const status = rate >= t.saveGood ? "ok" : rate >= t.saveRisk ? "attention" : "risk";
    savings = { status, rate, income, expenses: expenses30, saved, loans: f.loans30 };
  }

  // 2. Emergency fund coverage
  const emAccounts = f.accounts.filter((a) => a.purpose === "emergency");
  let emergency: Indicators["emergency"];
  if (!emAccounts.length) emergency = noData("No account is marked as Emergency fund.");
  else if (!f.avgMonthlyExpense) emergency = noData("Needs one full month of expenses to average.");
  else {
    const balance = emAccounts.reduce((s, a) => s + a.balance, 0);
    const months = balance / f.avgMonthlyExpense;
    emergency = { status: months >= t.emTarget ? "ok" : months >= t.emRisk ? "attention" : "risk", months, balance, avgMonthly: f.avgMonthlyExpense };
  }

  // 3. Budget adherence
  let budget: Indicators["budget"];
  if (!budgeted.length) budget = noData("Set budgets for your main categories.");
  else {
    const over = budgeted.filter((c) => c.status === "over");
    const near = budgeted.filter((c) => c.status === "near");
    const pace = budgeted.filter((c) => c.pace);
    const totalBudget = budgeted.reduce((s, c) => s + c.budget, 0);
    const totalSpent = budgeted.reduce((s, c) => s + c.mtd, 0);
    budget = {
      status: over.length ? "risk" : near.length || pace.length ? "attention" : "ok",
      categories: budgeted, over, near, pace,
      safe: budgeted.length - over.length - near.length - pace.length,
      total: budgeted.length, totalBudget, totalSpent, usedPct: percentOf(totalSpent, totalBudget),
    };
  }

  // 4. Cash vs upcoming bills (tagihan lewat jatuh tempo ikut dihitung)
  const spendable = f.accounts.filter((a) => a.purpose === "spendable").reduce((s, a) => s + a.balance, 0);
  const horizon = addDays(f.today, t.billDays);
  const dueBills = f.bills.filter((b) => b.dueDate <= horizon);
  const billsDue = dueBills.reduce((s, b) => s + b.amount, 0);
  const laterTotal = f.bills.filter((b) => b.dueDate > horizon).reduce((s, b) => s + b.amount, 0);
  const variableDaily = cats.filter((c) => !c.fixed).reduce((s, c) => s + c.mtd, 0) / p.daysElapsed;
  const ratio = billsDue > 0 ? spendable / billsDue : Infinity;
  const cashStatus = billsDue === 0 || spendable >= billsDue * t.cashGood ? "ok" : spendable >= billsDue * t.cashRisk ? "attention" : "risk";
  const cash: Indicators["cash"] = {
    status: cashStatus, spendable, billsDue, ratio, left: spendable - billsDue,
    daysOfSpending: variableDaily > 0 ? (spendable - billsDue) / variableDaily : null,
    dueBills, laterTotal, horizon,
  };

  // 5. Total balance: semua saldo − sisa utang − tagihan jatuh tempo (aset perkiraan tidak ikut)
  const debtCats = new Set(cats.filter((c) => c.debt).map((c) => c.name));
  // Cicilan sudah termasuk dalam sisa utang; jangan dikurangkan dua kali.
  const skippedBills = f.debts ? dueBills.filter((b) => b.category && debtCats.has(b.category)).reduce((s, b) => s + b.amount, 0) : 0;
  const total = f.accounts.reduce((s, a) => s + a.balance, 0);
  const real = total - (f.debts ?? 0) - (billsDue - skippedBills);
  let balance: Indicators["balance"];
  if (!f.accounts.length) balance = noData("No active accounts yet.");
  else if (real > 0 && !f.avgMonthlyExpense) balance = noData("Needs one full month of expenses to average.");
  else {
    const months = f.avgMonthlyExpense ? real / f.avgMonthlyExpense : null;
    balance = {
      status: real <= 0 || months === null || months < t.balRisk ? "risk" : months >= t.balGood ? "ok" : "attention",
      total, debts: f.debts, bills: billsDue - skippedBills, skippedBills, real, months, avgMonthly: f.avgMonthlyExpense,
    };
  }

  // 6. Debt payments vs income
  let debt: Indicators["debt"];
  if (state === "short") debt = noData(`Needs ${t.minDays} days of records.`);
  else if (income <= 0) debt = noData(needIncome);
  else {
    const paid = cats.filter((c) => c.debt).reduce((s, c) => s + c.r30, 0);
    const pct = percentOf(paid, income);
    debt = { status: pct <= t.debtWatch ? "ok" : pct <= t.debtRisk ? "attention" : "risk", pct, debt: paid, income };
  }

  // 7. Essential vs discretionary
  let essential: Indicators["essential"];
  if (state === "short") essential = noData(`Needs ${t.minDays} days of records.`);
  else if (income <= 0) essential = noData(needIncome);
  else {
    const e = cats.filter((c) => c.essential).reduce((s, c) => s + c.r30, 0);
    const pct = percentOf(e, income);
    essential = {
      status: pct <= t.essWatch ? "ok" : pct <= t.essRisk ? "attention" : "risk",
      pct, essential: e, discretionary: spent30 - e, total: spent30, shared: f.loans30.shared, income,
      top: cats.filter((c) => c.essential).sort((a, b) => b.r30 - a.r30).slice(0, 2).map((c) => ({ name: c.name, amount: c.r30 })),
    };
  }

  // 8. Projected month-end spending
  let projection: Indicators["projection"];
  if (state === "short") projection = noData(`Needs ${t.minDays} days of records.`);
  else if (!budgeted.length) projection = noData("Set budgets to compare against.");
  else if (p.daysElapsed < 7) projection = noData("Needs at least 7 days into the month.");
  else {
    const projected = budgeted.reduce((s, c) => s + c.projected, 0);
    const totalBudget = budgeted.reduce((s, c) => s + c.budget, 0);
    const pct = percentOf(projected, totalBudget);
    projection = {
      status: pct <= t.projWatch ? "ok" : pct <= t.projRisk ? "attention" : "risk",
      pct, projected, budget: totalBudget, gap: projected - totalBudget,
      drivers: budgeted.filter((c) => c.projected > c.budget).sort((a, b) => (b.projected - b.budget) - (a.projected - a.budget))
        .slice(0, 2).map((c) => ({ name: c.name, over: c.projected - c.budget })),
    };
  }

  // 9. Trend (informasi saja; tidak memengaruhi label)
  let trend: Indicators["trend"];
  if (state === "short" || !cats.some((c) => c.prev > 0)) trend = noData("Needs a previous month to compare.");
  else {
    const rows: TrendRow[] = cats.filter((c) => !c.fixed && c.mtd + c.prev > 0).map((c) => {
      const diff = c.mtd - c.prev;
      const changePct = c.prev > 0 ? percentOf(diff, c.prev) : null;
      const kind: TrendRow["kind"] = c.prev === 0 ? (c.mtd >= t.trendMin ? "new" : "flat")
        : changePct! >= t.trendPct && diff >= t.trendMin ? "up" : changePct! <= -10 ? "down" : "flat";
      return { name: c.name, mtd: c.mtd, prev: c.prev, diff, changePct, kind };
    }).sort((a, b) => b.diff - a.diff);
    trend = { status: "info", rows, anyUp: rows.some((r) => r.kind === "up") };
  }

  return { savings, emergency, budget, cash, balance, debt, essential, projection, trend };
}
