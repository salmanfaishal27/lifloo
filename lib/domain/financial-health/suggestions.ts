import { diffDays, addDays, MONTHS_SHORT } from "../time";
import { healthPeriod } from "./facts";
import { fill, pc, percentOf, roundTo, rp, rpr } from "./format";
import type { FinancialHealthThresholds as T } from "./thresholds";
import { dataStateOf } from "./indicators";
import type {
  HealthFacts, Indicators, Overall, Suggestion, SuggestionPriority, SuggestionRuleId, SuggestionTarget,
} from "./types";

export interface SuggestionRule {
  id: SuggestionRuleId;
  /** Teks prioritas untuk tabel spesifikasi. */
  priorityLabel: string;
  trigger: string;
  title: string;
  why: string;
  impact: string;
  target: SuggestionTarget;
  targetLabel: string;
}

const L = (target: SuggestionTarget): string => ({
  commitments: "Commitments", accounts: "Accounts", transactions: "Transactions", budgets: "Budgets",
  categories: "Categories", goals: "Goals", settings: "Settings",
})[target];
const R = (id: SuggestionRuleId, priorityLabel: string, target: SuggestionTarget, trigger: string, title: string, why: string, impact: string): SuggestionRule =>
  ({ id, priorityLabel, trigger, title, why, impact, target, targetLabel: L(target) });

/**
 * Daftar aturan, urutan = urutan penyortiran sekunder (aturan paling mendesak waktu lebih dulu).
 * Placeholder `{...}` diisi dengan angka pengguna sendiri. Sumber kebenaran: spesifikasi mockup yang disetujui.
 */
export const SUGGESTION_RULES: readonly SuggestionRule[] = [
  R("BILL_OVERDUE", "1 Critical", "commitments", "Any unpaid bill/installment with due date before today.",
    "Pay overdue bill: {name}", "{name} ({amt}) was due {due}, {days} days ago and is still unpaid.",
    "Avoids late fees and keeps your payment record on time."),
  R("CASH_SHORT", "1 Critical", "accounts", "Spendable balance < unpaid bills due within {billDays} days (cash cover < {cashRisk}×).",
    "Cover a {gap} shortfall for bills due by {until}", "Bills due in the next {billDays} days total {bills}, but your spendable accounts hold {cash}.",
    "Options: move {gap} from savings, reschedule a bill, or pause discretionary spending. Avoids late fees on {n} bill(s)."),
  R("NO_INCOME", "1 Critical", "transactions", "≥ {minDays} days of records but no income transaction in the last 30 days.",
    "Record your income to complete this picture", "No income was recorded in the last 30 days, so savings rate, debt share and essential share cannot be calculated.",
    "Unlocks 3 more indicators and an overall status."),
  R("FEW_DAYS", "1 Critical", "transactions", "Days with records < {minDays}.",
    "Keep recording for {need} more days", "You have {have} days of records. At least {min} are needed for a reliable status.",
    "A full status can appear on {date} if you record every day."),
  R("OVERSPEND", "1 Critical", "budgets", "Expenses > income over the last 30 days (savings rate < 0%).",
    "Close the {gap} gap between spending and income", "In the last 30 days you spent {exp} against {inc} of income (savings rate {rate}).",
    "Cutting about {perDay} a day from variable spending brings you back to break-even."),
  R("BUDGET_OVER", "2 High", "budgets", "Category spent > its budget this month.",
    "Stop the {cat} overspend: {over} over budget", "{cat} is at {pct} of its {budget} budget with {left} days left.",
    "Pausing {cat} for the rest of the month stops the overage growing, about {daily} a day at the current pace."),
  R("BUDGET_NEAR", "3 Medium", "budgets", "Variable category ≥ {budNear}% of budget and not over.",
    "Slow down on {cat}: about {perDay} a day left", "{cat} is at {pct} of its {budget} budget with {left} days left. {remain} remains.",
    "Staying within {perDay} a day keeps {cat} inside its budget."),
  R("BUDGET_FIXED", "3 Medium", "budgets", "Fixed category (bills) where spent + unpaid bills due this month > budget.",
    "Plan for {cat}: upcoming bills push it {over} over budget", "{cat} is {spent} so far, with {up} of bills still due this month (projected {proj} vs {budget} budget).",
    "Raise the budget deliberately or reschedule a bill to stay on plan."),
  R("BUDGET_PACE", "3 Medium", "budgets", "Variable category, below near-limit, projected at daily pace > {budPace}% of budget (needs ≥ 7 days into the month).",
    "Reduce {cat} to about {allowed} a day to stay within budget", "{cat} averages {daily} a day. At this pace it ends the month at {proj} ({projPct} of its {budget} budget).",
    "Saves about {over} this month."),
  R("PROJECTION", "3 Medium (2 High if at risk)", "budgets", "Projected month-end spending > {projWatch}% of total budget.",
    "Trim about {perDay} a day to finish the month within budget", "Projected month-end spending is {proj} against a {budget} budget ({pct}).",
    "Closes a projected gap of {gap}. Biggest drivers: {drivers}."),
  R("SAVINGS_LOW", "3 Medium (2 High if at risk)", "budgets", "0% ≤ savings rate < {saveGood}%.",
    "Raise your savings rate from {rate} to {target}", "You kept {saved} of {inc} income in the last 30 days.",
    "Reaching {target} adds about {extra} a month. Start with {topDisc}."),
  R("DEBT_HIGH", "3 Medium (2 High if at risk)", "commitments", "Debt payments ÷ income > {debtWatch}%.",
    "Hold off on new installments until payments are below {watch}", "Debt and installment payments are {debt} a month, {pct} of your income.",
    "Every {step} of installments cleared frees about {free} of income."),
  R("BALANCE_LOW", "3 Medium (2 High if at risk)", "budgets", "All balances − debts − bills due within {billDays} days < {balGood} months of average spending.",
    "Build {gap} more to have {goal} after debts and bills", "All your accounts hold {total}. After {minus}, {real} is left{cov}.",
    "Paying off a debt lowers your balance and the debt equally, so this only improves when you spend less than you earn."),
  R("EMERGENCY", "3 Medium (2 High if at risk)", "goals", "Emergency coverage < target months ({emTarget}).",
    "Build your emergency fund toward {next} months", "Your emergency fund covers {cov} of spending (target {target}) at an average {avg} a month.",
    "Setting aside {contrib} a month (10% of income) gets you to {next} months in about {n} months."),
  R("ESSENTIAL", "3 Medium (2 High if at risk)", "categories", "Essential spending ÷ income > {essWatch}%.",
    "Review your largest essential costs", "Essential spending is {pct} of income (guideline: {watch} or less). Largest: {top}.",
    "Trimming 5% of essential costs frees about {free} a month."),
  R("TREND", "4 Low", "transactions", "Top category up ≥ {trendPct}% and ≥ {trendMin} versus the same days last month, with no budget suggestion of its own (max 1).",
    "Check what pushed {cat} up {chg}", "{cat} is {mtd} so far, up {diff} ({chg}) versus the same days last month.",
    "If this repeats, it adds about {month} a month. If it was one-off, no action is needed."),
  R("ALL_GOOD", "4 Low", "settings", "Status is ready and no other suggestion applies.",
    "No action needed right now", "All {n} scored indicators are within your thresholds.",
    "Keep recording transactions so the picture stays current. You can tune thresholds in Settings."),
];

const RULE = Object.fromEntries(SUGGESTION_RULES.map((r) => [r.id, r])) as Record<SuggestionRuleId, SuggestionRule>;
const ORDER = SUGGESTION_RULES.map((r) => r.id);

export const shortDate = (s: string): string => {
  const [, m, d] = s.split("-").map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}`;
};

/** Urut: prioritas, lalu urutan aturan, lalu nominal terbesar. */
export function sortSuggestions(list: Suggestion[]): Suggestion[] {
  return [...list].sort((a, b) => a.priority - b.priority || ORDER.indexOf(a.id) - ORDER.indexOf(b.id) || b.amount - a.amount);
}

/**
 * Menghasilkan saran dari fakta dan indikator. Deterministik, tanpa AI.
 * Hanya satu saran anggaran per kategori (Over > Near/Fixed > Pace); saran Trend maksimal satu.
 */
export function computeSuggestions(f: HealthFacts, ind: Indicators, overall: Overall, t: T): Suggestion[] {
  const p = healthPeriod(f.today);
  const state = dataStateOf(f, t);
  const out: Suggestion[] = [];
  const left = Math.max(1, p.daysLeft); // pembagi aman pada hari terakhir bulan
  const base = { ...t } as unknown as Record<string, string | number>;

  const push = (id: SuggestionRuleId, key: string, priority: SuggestionPriority, v: Record<string, string | number>, amount: number, category?: string) => {
    const r = RULE[id];
    const vv = { ...base, ...v };
    out.push({
      key: key ? `${id}:${key}` : id, id, priority,
      title: fill(r.title, vv), why: fill(r.why, vv), impact: fill(r.impact, vv),
      target: r.target, targetLabel: r.targetLabel, category, amount, inputs: v,
    });
  };

  // Tagihan lewat jatuh tempo.
  for (const b of f.bills.filter((x) => x.dueDate < f.today)) {
    push("BILL_OVERDUE", b.name, 1, { name: b.name, amt: rp(b.amount), due: shortDate(b.dueDate), days: diffDays(f.today, b.dueDate) }, b.amount);
  }
  // Kas tidak cukup untuk tagihan.
  if (ind.cash.status === "risk") {
    const c = ind.cash;
    const gap = Math.max(0, c.billsDue - c.spendable);
    push("CASH_SHORT", "", 1, { gap: rp(gap), until: shortDate(c.horizon), bills: rp(c.billsDue), cash: rp(c.spendable), n: c.dueBills.length }, gap);
  }
  if (state === "short") {
    push("FEW_DAYS", "", 1, { need: t.minDays - f.historyDays, have: f.historyDays, min: t.minDays, date: shortDate(addDays(f.today, t.minDays - f.historyDays)) }, 0);
  }
  if (state === "no-income") push("NO_INCOME", "", 1, {}, 0);

  // Anggaran per kategori (maks. satu saran per kategori).
  const flagged = new Set<string>();
  if (ind.budget.status !== "no-data") {
    const b = ind.budget;
    for (const c of b.categories.filter((x) => x.status === "over")) {
      flagged.add(c.name);
      push("BUDGET_OVER", c.name, 2, { cat: c.name, over: rp(c.mtd - c.budget), pct: pc(c.pct), budget: rp(c.budget), left: p.daysLeft, daily: rpr(c.mtd / p.daysElapsed) }, c.mtd - c.budget, c.name);
    }
    for (const c of b.categories.filter((x) => x.status === "near" && !x.fixed)) {
      flagged.add(c.name);
      const remain = c.budget - c.mtd;
      push("BUDGET_NEAR", c.name, 3, { cat: c.name, perDay: rpr(remain / left), pct: pc(c.pct), budget: rp(c.budget), left: p.daysLeft, remain: rp(remain) }, c.projected > c.budget ? c.projected - c.budget : remain, c.name);
    }
    for (const c of b.categories.filter((x) => x.status === "near" && x.fixed)) {
      flagged.add(c.name);
      push("BUDGET_FIXED", c.name, 3, { cat: c.name, over: rp(c.projected - c.budget), spent: rp(c.mtd), up: rp(c.upcoming), proj: rp(c.projected), budget: rp(c.budget) }, c.projected - c.budget, c.name);
    }
    for (const c of b.categories.filter((x) => x.pace)) {
      flagged.add(c.name);
      push("BUDGET_PACE", c.name, 3, { cat: c.name, allowed: rpr((c.budget - c.mtd) / left), daily: rpr(c.mtd / p.daysElapsed), proj: rpr(c.projected), projPct: pc(c.projectedPct), budget: rp(c.budget), over: rpr(c.projected - c.budget) }, c.projected - c.budget, c.name);
    }
  }
  if (state === "short") return sortSuggestions(out);

  const pj = ind.projection;
  if (pj.status === "attention" || pj.status === "risk") {
    push("PROJECTION", "", pj.status === "risk" ? 2 : 3, {
      perDay: rpr(pj.gap / left), proj: rpr(pj.projected), budget: rp(pj.budget), pct: pc(pj.pct), gap: rpr(pj.gap),
      drivers: pj.drivers.map((d) => `${d.name} (+${rpr(d.over)})`).join(", ") || "none",
    }, pj.gap);
  }
  const bl = ind.balance;
  if (bl.status === "attention" || bl.status === "risk") {
    const goal = bl.avgMonthly ? Math.ceil(t.balGood * bl.avgMonthly) : 1;
    push("BALANCE_LOW", "", bl.status === "risk" ? 2 : 3, {
      gap: rp(goal - bl.real), goal: bl.avgMonthly ? `${t.balGood} months of spending` : "a positive balance", total: rp(bl.total), real: rp(bl.real),
      minus: bl.debts === null ? `${rp(bl.bills)} in upcoming bills (debts not included)` : `${rp(bl.debts)} in debts and ${rp(bl.bills)} in upcoming bills`,
      cov: bl.months !== null && bl.real > 0 ? `, about ${bl.months.toFixed(1)} months of average spending` : "",
    }, goal - bl.real);
  }
  const em = ind.emergency;
  if (em.status === "attention" || em.status === "risk") {
    const next = em.months < 3 ? 3 : t.emTarget;
    const contrib = roundTo(f.income30 / 10, 50_000);
    const need = Math.max(0, Math.round(next * em.avgMonthly - em.balance));
    const n = contrib > 0 ? Math.ceil(need / contrib) : 0;
    push("EMERGENCY", "", em.status === "risk" ? 2 : 3, {
      next, cov: `${em.months.toFixed(1)} months`, target: `${t.emTarget} months`, avg: rp(em.avgMonthly), contrib: rp(contrib), n: n || "many",
    }, need);
  }
  if (state === "no-income") return sortSuggestions(out);

  const sv = ind.savings;
  if (sv.status !== "no-data") {
    if (sv.rate < 0) {
      push("OVERSPEND", "", 1, { gap: rpr(sv.expenses - sv.income), exp: rp(sv.expenses), inc: rp(sv.income), rate: pc(sv.rate, 1), perDay: rpr((sv.expenses - sv.income) / 30) }, sv.expenses - sv.income);
    } else if (sv.status === "attention" || sv.status === "risk") {
      const disc = f.categories.filter((c) => !c.essential).sort((a, b) => b.r30 - a.r30)[0];
      const extra = Math.round((sv.income * t.saveGood) / 100) - sv.saved;
      push("SAVINGS_LOW", "", sv.status === "risk" ? 2 : 3, {
        rate: pc(sv.rate, 1), target: `${t.saveGood}%`, saved: rp(sv.saved), inc: rp(sv.income), extra: rpr(extra), topDisc: disc ? disc.name : "discretionary categories",
      }, extra);
    }
  }
  const db = ind.debt;
  if (db.status === "attention" || db.status === "risk") {
    push("DEBT_HIGH", "", db.status === "risk" ? 2 : 3, {
      watch: `${t.debtWatch}%`, debt: rp(db.debt), pct: pc(db.pct, 1), step: "Rp 1,000,000", free: pc(percentOf(1_000_000, db.income), 1),
    }, db.debt);
  }
  const es = ind.essential;
  if (es.status === "attention" || es.status === "risk") {
    push("ESSENTIAL", "", es.status === "risk" ? 2 : 3, {
      pct: pc(es.pct), watch: `${t.essWatch}%`, top: es.top.map((x) => `${x.name} ${rpr(x.amount)}`).join(", "), free: rpr(es.essential * 0.05),
    }, Math.round(es.essential * 0.05));
  }
  if (ind.trend.status === "info") {
    const row = ind.trend.rows.find((r) => r.kind === "up" && !flagged.has(r.name));
    if (row) {
      push("TREND", row.name, 4, {
        cat: row.name, chg: pc(row.changePct ?? 0), mtd: rpr(row.mtd), diff: rpr(row.diff), month: rpr((row.diff * p.daysInMonth) / p.daysElapsed),
      }, row.diff, row.name);
    }
  }
  if (!out.length) push("ALL_GOOD", "", 4, { n: overall.scored.length }, 0);
  return sortSuggestions(out);
}
