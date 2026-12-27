import { describe, expect, it } from "vitest";
import { evaluateFinancialHealth } from ".";
import { atRisk, cat, healthy, makeFacts, needsAttention, noIncome, notEnoughData } from "./fixtures";
import { DEFAULT_THRESHOLDS as T } from "./thresholds";
import { SUGGESTION_RULES, sortSuggestions } from "./suggestions";
import type { HealthFacts, Suggestion, SuggestionRuleId } from "./types";

const sg = (f: HealthFacts, t = T): Suggestion[] => evaluateFinancialHealth(f, { ...t }).suggestions;
const find = (list: Suggestion[], id: SuggestionRuleId): Suggestion => {
  const s = list.find((x) => x.id === id);
  if (!s) throw new Error(`rule ${id} not triggered; got ${list.map((x) => x.key).join(", ")}`);
  return s;
};
const ids = (list: Suggestion[]) => list.map((s) => s.id);
/** One category, income 1,000,000: handy for threshold-edge cases of income-based rules. */
const inc = (cats: ReturnType<typeof cat>[], over: Partial<HealthFacts> = {}) =>
  makeFacts({ income30: 1_000_000, categories: cats, bills: [], accounts: [{ name: "S", purpose: "spendable", balance: 5_000_000 }, { name: "EF", purpose: "emergency", balance: 99_000_000 }], ...over });

describe("rule registry", () => {
  it("has the 17 specified rules, in the specified order", () => {
    expect(SUGGESTION_RULES.map((r) => r.id)).toEqual([
      "BILL_OVERDUE", "CASH_SHORT", "NO_INCOME", "FEW_DAYS", "OVERSPEND", "BUDGET_OVER", "BUDGET_NEAR", "BUDGET_FIXED",
      "BUDGET_PACE", "PROJECTION", "SAVINGS_LOW", "DEBT_HIGH", "BALANCE_LOW", "EMERGENCY", "ESSENTIAL", "TREND", "ALL_GOOD",
    ]);
  });
  it("every rule has a trigger, title, reason, impact and a target screen", () => {
    for (const r of SUGGESTION_RULES) {
      expect([r.trigger, r.title, r.why, r.impact, r.targetLabel].every((x) => x.length > 0)).toBe(true);
    }
  });
});

describe("BILL_OVERDUE (1 Critical)", () => {
  it("fires for each unpaid bill with a due date before today", () => {
    const s = find(sg(atRisk()), "BILL_OVERDUE");
    expect(s).toMatchObject({ key: "BILL_OVERDUE:Phone installment", priority: 1, target: "commitments", targetLabel: "Commitments" });
    expect(s.title).toBe("Pay overdue bill: Phone installment");
    expect(s.why).toBe("Phone installment (Rp 725,000) was due Dec 10, 2 days ago and is still unpaid.");
  });
  it("a bill due today is not overdue; yesterday is", () => {
    const f = (due: string) => makeFacts({ bills: [{ name: "B", amount: 1, dueDate: due }] });
    expect(ids(sg(f("2026-12-12")))).not.toContain("BILL_OVERDUE");
    expect(ids(sg(f("2026-12-11")))).toContain("BILL_OVERDUE");
  });
  it("one suggestion per overdue bill, with distinct keys", () => {
    const f = makeFacts({ bills: [{ name: "A", amount: 1, dueDate: "2026-12-01" }, { name: "B", amount: 2, dueDate: "2026-12-02" }] });
    expect(sg(f).filter((s) => s.id === "BILL_OVERDUE").map((s) => s.key)).toEqual(["BILL_OVERDUE:B", "BILL_OVERDUE:A"]);
  });
  it("none in the healthy and needs-attention samples", () => {
    expect(ids(sg(healthy()))).not.toContain("BILL_OVERDUE");
    expect(ids(sg(needsAttention()))).not.toContain("BILL_OVERDUE");
  });
});

describe("CASH_SHORT (1 Critical)", () => {
  it("states the shortfall when bills due in 14 days exceed spendable cash", () => {
    const s = find(sg(atRisk()), "CASH_SHORT");
    expect(s).toMatchObject({ priority: 1, target: "accounts", amount: 861_000 });
    expect(s.title).toBe("Cover a Rp 861,000 shortfall for bills due by Dec 26");
    expect(s.why).toBe("Bills due in the next 14 days total Rp 2,711,000, but your spendable accounts hold Rp 1,850,000.");
    expect(s.impact).toContain("Avoids late fees on 4 bill(s).");
  });
  it("fires one rupiah below the bills, not when cash equals the bills", () => {
    const f = (cash: number) => makeFacts({ bills: [{ name: "B", amount: 1_000_000, dueDate: "2026-12-20" }], accounts: [{ name: "S", purpose: "spendable", balance: cash }] });
    expect(ids(sg(f(999_999)))).toContain("CASH_SHORT");
    expect(ids(sg(f(1_000_000)))).not.toContain("CASH_SHORT");
  });
  it("is generated even when there is not enough data", () => {
    const f = notEnoughData();
    f.accounts = [{ name: "S", purpose: "spendable", balance: 1 }];
    expect(ids(sg(f))).toContain("CASH_SHORT");
  });
});

describe("NO_INCOME and FEW_DAYS (1 Critical, data gaps)", () => {
  it("NO_INCOME: no income in 30 days with enough history", () => {
    const s = find(sg(noIncome()), "NO_INCOME");
    expect(s).toMatchObject({ priority: 1, target: "transactions" });
    expect(s.title).toBe("Record your income to complete this picture");
    expect(s.impact).toBe("Unlocks 3 more indicators and an overall status.");
  });
  it("no income: still gets budget, projection, total balance and emergency suggestions, but no savings/debt/essential/trend/all-good", () => {
    const list = ids(sg(noIncome()));
    expect(list).toEqual(["NO_INCOME", "BUDGET_NEAR", "BUDGET_PACE", "PROJECTION", "BALANCE_LOW", "EMERGENCY"]);
  });
  it("FEW_DAYS: counts the days still needed and the earliest date", () => {
    const s = find(sg(notEnoughData()), "FEW_DAYS");
    expect(s.title).toBe("Keep recording for 9 more days");
    expect(s.why).toBe("You have 5 days of records. At least 14 are needed for a reliable status.");
    expect(s.impact).toBe("A full status can appear on Dec 21 if you record every day.");
  });
  it("not enough data (5 days): only FEW_DAYS, since no budget is flagged", () => {
    expect(ids(sg(notEnoughData()))).toEqual(["FEW_DAYS"]);
  });
  it("neither fires in the ready state", () => {
    expect(ids(sg(needsAttention()))).not.toContain("NO_INCOME");
    expect(ids(sg(needsAttention()))).not.toContain("FEW_DAYS");
  });
});

describe("OVERSPEND (1 Critical)", () => {
  it("fires when 30-day expenses exceed income, replacing SAVINGS_LOW", () => {
    const list = sg(atRisk());
    const s = find(list, "OVERSPEND");
    expect(s.priority).toBe(1);
    expect(s.title).toBe("Close the Rp 4,500,000 gap between spending and income");
    expect(s.why).toBe("In the last 30 days you spent Rp 23,500,000 against Rp 19,000,000 of income (savings rate -23.7%).");
    expect(s.impact).toBe("Cutting about Rp 150,000 a day from variable spending brings you back to break-even.");
    expect(ids(list)).not.toContain("SAVINGS_LOW");
  });
  it("does not fire at exactly break-even (0%)", () => {
    const list = sg(inc([cat("A", false, false, 0, 0, 0, 1_000_000)]));
    expect(ids(list)).not.toContain("OVERSPEND");
    expect(find(list, "SAVINGS_LOW").priority).toBe(2); // 0% < 5% is At risk
  });
});

describe("BUDGET_OVER (2 High)", () => {
  it("fires per category spent above budget", () => {
    const s = find(sg(atRisk()), "BUDGET_OVER");
    expect(s).toMatchObject({ key: "BUDGET_OVER:Groceries", priority: 2, target: "budgets", category: "Groceries", amount: 250_000 });
    expect(s.title).toBe("Stop the Groceries overspend: Rp 250,000 over budget");
    expect(s.why).toBe("Groceries is at 114% of its Rp 1,800,000 budget with 19 days left.");
    expect(s.impact).toBe("Pausing Groceries for the rest of the month stops the overage growing, about Rp 171,000 a day at the current pace.");
  });
  it("exactly at the budget is not over", () => {
    const f = makeFacts({ categories: [cat("A", false, false, 1_000_000, 1_000_000, 0, 0)], bills: [] });
    expect(ids(sg(f))).not.toContain("BUDGET_OVER");
    const g = makeFacts({ categories: [cat("A", false, false, 1_000_000, 1_000_001, 0, 0)], bills: [] });
    expect(ids(sg(g))).toContain("BUDGET_OVER");
  });
  it("sorted by overage within the rule", () => {
    expect(sg(atRisk()).filter((s) => s.id === "BUDGET_OVER").map((s) => s.category)).toEqual(["Groceries", "Dining out", "Entertainment"]);
  });
});

describe("BUDGET_NEAR (3 Medium)", () => {
  it("fires for a variable category at or above 80% and not over", () => {
    const s = find(sg(needsAttention()), "BUDGET_NEAR");
    expect(s).toMatchObject({ key: "BUDGET_NEAR:Dining out", priority: 3, target: "budgets" });
    expect(s.title).toBe("Slow down on Dining out: about Rp 5,000 a day left");
    expect(s.why).toBe("Dining out is at 92% of its Rp 1,200,000 budget with 19 days left. Rp 100,000 remains.");
    expect(s.impact).toBe("Staying within Rp 5,000 a day keeps Dining out inside its budget.");
  });
  it("edge: exactly 80% fires, just below does not (last day of month)", () => {
    const f = (mtd: number) => makeFacts({ today: "2026-12-31", categories: [cat("A", false, false, 1_000_000, mtd, 0, 0)], bills: [] });
    expect(ids(sg(f(800_000)))).toContain("BUDGET_NEAR");
    expect(ids(sg(f(799_999)))).not.toContain("BUDGET_NEAR");
  });
  it("on the last day of the month the per-day figure does not divide by zero", () => {
    const s = find(sg(makeFacts({ today: "2026-12-31", categories: [cat("A", false, false, 1_000_000, 900_000, 0, 0)], bills: [] })), "BUDGET_NEAR");
    expect(s.title).toContain("Rp 100,000 a day left");
  });
});

describe("BUDGET_FIXED (3 Medium)", () => {
  it("fires when spent plus unpaid bills due this month exceed a fixed category's budget", () => {
    const s = find(sg(atRisk()), "BUDGET_FIXED");
    expect(s).toMatchObject({ key: "BUDGET_FIXED:Bills & Utilities", priority: 3, category: "Bills & Utilities" });
    expect(s.title).toBe("Plan for Bills & Utilities: upcoming bills push it Rp 1,100,000 over budget");
    expect(s.why).toBe("Bills & Utilities is Rp 1,900,000 so far, with Rp 1,800,000 of bills still due this month (projected Rp 3,700,000 vs Rp 2,600,000 budget).");
    expect(s.impact).toBe("Raise the budget deliberately or reschedule a bill to stay on plan.");
  });
  it("does not fire for a fixed category within budget", () => {
    expect(ids(sg(needsAttention()))).not.toContain("BUDGET_FIXED");
  });
});

describe("BUDGET_PACE (3 Medium)", () => {
  it("fires for a category below near-limit whose daily pace projects above 110%", () => {
    const s = find(sg(needsAttention()), "BUDGET_PACE");
    expect(s).toMatchObject({ key: "BUDGET_PACE:Groceries", priority: 3 });
    expect(s.title).toBe("Reduce Groceries to about Rp 52,000 a day to stay within budget");
    expect(s.why).toBe("Groceries averages Rp 68,000 a day. At this pace it ends the month at Rp 2,118,000 (118% of its Rp 1,800,000 budget).");
    expect(s.impact).toBe("Saves about Rp 318,000 this month.");
  });
  it("edge: exactly 110% projected does not fire", () => {
    const f = (mtd: number) => makeFacts({ today: "2026-11-15", categories: [cat("V", false, false, 1_000_000, mtd, 0, 0)], bills: [] });
    expect(ids(sg(f(550_000)))).not.toContain("BUDGET_PACE");
    expect(ids(sg(f(550_001)))).toContain("BUDGET_PACE");
  });
  it("only one budget suggestion per category (Over beats Near beats Pace)", () => {
    const f = makeFacts({ today: "2026-11-15", categories: [cat("V", false, false, 1_000_000, 1_200_000, 0, 0)], bills: [] });
    expect(sg(f).filter((s) => s.category === "V").map((s) => s.id)).toEqual(["BUDGET_OVER"]);
    const g = makeFacts({ today: "2026-11-15", categories: [cat("V", false, false, 1_000_000, 850_000, 0, 0)], bills: [] });
    expect(sg(g).filter((s) => s.category === "V").map((s) => s.id)).toEqual(["BUDGET_NEAR"]);
  });
});

describe("PROJECTION (3 Medium, 2 High at risk)", () => {
  it("fires above 100% of total budget with the drivers named (Needs attention → Medium)", () => {
    const s = find(sg(needsAttention()), "PROJECTION");
    expect(s).toMatchObject({ priority: 3, target: "budgets", amount: 1_770_416 });
    expect(s.title).toBe("Trim about Rp 93,000 a day to finish the month within budget");
    expect(s.why).toBe("Projected month-end spending is Rp 16,345,000 against a Rp 14,575,000 budget (112%).");
    expect(s.impact).toBe("Closes a projected gap of Rp 1,770,000. Biggest drivers: Dining out (+Rp 1,642,000), Groceries (+Rp 318,000).");
  });
  it("is High priority once the projection is At risk (> 125%)", () => {
    expect(find(sg(atRisk()), "PROJECTION").priority).toBe(2);
  });
  it("does not fire at exactly 100%; not in the healthy sample", () => {
    expect(ids(sg(healthy()))).not.toContain("PROJECTION");
    const f = makeFacts({ categories: [cat("Bills", true, true, 1_000_000, 500_000, 0, 0)], bills: [{ name: "x", amount: 500_000, dueDate: "2026-12-28", category: "Bills" }] });
    expect(ids(sg(f))).not.toContain("PROJECTION");
  });
});

describe("SAVINGS_LOW (3 Medium, 2 High at risk)", () => {
  it("Medium between 5% and 20%", () => {
    const list = sg(inc([cat("Rent", true, true, 0, 0, 0, 500_000), cat("Fun", false, false, 0, 0, 0, 400_000)]));
    const s = find(list, "SAVINGS_LOW");
    expect(s).toMatchObject({ priority: 3, target: "budgets" });
    expect(s.title).toBe("Raise your savings rate from 10.0% to 20%");
    expect(s.why).toBe("You kept Rp 100,000 of Rp 1,000,000 income in the last 30 days.");
    expect(s.impact).toBe("Reaching 20% adds about Rp 100,000 a month. Start with Fun.");
  });
  it("High when the rate is below 5% (but not negative)", () => {
    expect(find(sg(inc([cat("A", false, false, 0, 0, 0, 960_000)])), "SAVINGS_LOW").priority).toBe(2);
  });
  it("edges: exactly 20% does not fire; exactly 5% is Medium", () => {
    expect(ids(sg(inc([cat("A", false, false, 0, 0, 0, 800_000)])))).not.toContain("SAVINGS_LOW");
    expect(find(sg(inc([cat("A", false, false, 0, 0, 0, 950_000)])), "SAVINGS_LOW").priority).toBe(3);
  });
  it("falls back to a generic hint when every category is essential", () => {
    expect(find(sg(inc([cat("A", true, false, 0, 0, 0, 900_000)])), "SAVINGS_LOW").impact).toContain("Start with discretionary categories.");
  });
});

describe("DEBT_HIGH (3 Medium, 2 High at risk)", () => {
  const f = (debt: number) => makeFacts({ income30: 10_000_000, categories: [cat("Loan", true, true, 0, 0, 0, debt, true)] });
  it("Medium above 15% of income", () => {
    const s = find(sg(f(2_000_000)), "DEBT_HIGH");
    expect(s).toMatchObject({ priority: 3, target: "commitments" });
    expect(s.title).toBe("Hold off on new installments until payments are below 15%");
    expect(s.why).toBe("Debt and installment payments are Rp 2,000,000 a month, 20.0% of your income.");
    expect(s.impact).toBe("Every Rp 1,000,000 of installments cleared frees about 10.0% of income.");
  });
  it("edges: exactly 15% no; exactly 35% Medium; above 35% High", () => {
    expect(ids(sg(f(1_500_000)))).not.toContain("DEBT_HIGH");
    expect(find(sg(f(3_500_000)), "DEBT_HIGH").priority).toBe(3);
    expect(find(sg(f(3_500_001)), "DEBT_HIGH").priority).toBe(2);
  });
  it("High in the at-risk sample", () => {
    expect(find(sg(atRisk()), "DEBT_HIGH").priority).toBe(2);
  });
});

describe("EMERGENCY (3 Medium, 2 High at risk)", () => {
  it("coverage under 3 months → first milestone is 3 months, with a 10%-of-income contribution", () => {
    const s = find(sg(needsAttention()), "EMERGENCY");
    expect(s).toMatchObject({ priority: 3, target: "goals" });
    expect(s.title).toBe("Build your emergency fund toward 3 months");
    expect(s.why).toBe("Your emergency fund covers 1.5 months of spending (target 6 months) at an average Rp 15,100,000 a month.");
    expect(s.impact).toBe("Setting aside Rp 2,150,000 a month (10% of income) gets you to 3 months in about 11 months.");
  });
  it("coverage between 3 and 6 months → target is the full target", () => {
    const f = makeFacts({ avgMonthlyExpense: 1_000_000, accounts: [{ name: "EF", purpose: "emergency", balance: 4_000_000 }] });
    expect(find(sg(f), "EMERGENCY").title).toBe("Build your emergency fund toward 6 months");
  });
  it("High priority below 1 month", () => {
    expect(find(sg(atRisk()), "EMERGENCY").priority).toBe(2);
  });
  it("does not fire at exactly the target, nor with no emergency account", () => {
    const f = makeFacts({ avgMonthlyExpense: 1_000_000, accounts: [{ name: "EF", purpose: "emergency", balance: 6_000_000 }] });
    expect(ids(sg(f))).not.toContain("EMERGENCY");
    expect(ids(sg(notEnoughData()))).not.toContain("EMERGENCY");
  });
  it("says 'many' months when income is too small to set aside anything", () => {
    const f = makeFacts({ income30: 100_000, avgMonthlyExpense: 1_000_000, accounts: [{ name: "EF", purpose: "emergency", balance: 100_000 }], categories: [], bills: [] });
    expect(find(sg(f), "EMERGENCY").impact).toContain("in about many months");
  });
});

describe("ESSENTIAL (3 Medium, 2 High at risk)", () => {
  const f = (ess: number) => inc([cat("Rent", true, true, 0, 0, 0, ess), cat("Food", true, false, 0, 0, 0, 0)]);
  it("Medium above 60% of income, naming the largest essential costs", () => {
    const s = find(sg(f(700_000)), "ESSENTIAL");
    expect(s).toMatchObject({ priority: 3, target: "categories" });
    expect(s.title).toBe("Review your largest essential costs");
    expect(s.why).toBe("Essential spending is 70% of income (guideline: 60% or less). Largest: Rent Rp 700,000, Food Rp 0.");
    expect(s.impact).toBe("Trimming 5% of essential costs frees about Rp 35,000 a month.");
  });
  it("edges: exactly 60% no; exactly 75% Medium; above 75% High", () => {
    expect(ids(sg(f(600_000)))).not.toContain("ESSENTIAL");
    expect(find(sg(f(750_000)), "ESSENTIAL").priority).toBe(3);
    expect(find(sg(f(750_001)), "ESSENTIAL").priority).toBe(2);
  });
});

describe("TREND (4 Low, max 1, never duplicates a budget suggestion)", () => {
  it("suggests the top rising category without a budget suggestion of its own", () => {
    const s = find(sg(needsAttention()), "TREND");
    expect(s).toMatchObject({ key: "TREND:Shopping", priority: 4, target: "transactions", category: "Shopping" });
    expect(s.title).toBe("Check what pushed Shopping up 99%");
    expect(s.why).toBe("Shopping is Rp 298,000 so far, up Rp 148,000 (99%) versus the same days last month.");
    expect(s.impact).toBe("If this repeats, it adds about Rp 382,000 a month. If it was one-off, no action is needed.");
  });
  it("skips categories that already have a budget suggestion (Dining out is near its limit) and yields at most one", () => {
    expect(sg(needsAttention()).filter((s) => s.id === "TREND")).toHaveLength(1);
    const f = needsAttention();
    f.categories = f.categories.map((c) => (c.name === "Shopping" ? { ...c, prev: 298_000 } : c));
    expect(ids(sg(f))).not.toContain("TREND"); // Dining out is the only 'up' left and it is flagged
  });
  it("none when nothing is up", () => {
    expect(ids(sg(healthy()))).not.toContain("TREND");
  });
});

describe("ALL_GOOD (4 Low)", () => {
  it("is the only suggestion when the status is Healthy", () => {
    const list = sg(healthy());
    expect(ids(list)).toEqual(["ALL_GOOD"]);
    expect(list[0]).toMatchObject({ priority: 4, target: "settings", title: "No action needed right now" });
    expect(list[0].why).toBe("All 8 scored indicators are within your thresholds.");
  });
  it("is absent whenever any other suggestion applies, and when data is incomplete", () => {
    expect(ids(sg(needsAttention()))).not.toContain("ALL_GOOD");
    expect(ids(sg(noIncome()))).not.toContain("ALL_GOOD");
    expect(ids(sg(notEnoughData()))).not.toContain("ALL_GOOD");
  });
});

describe("BALANCE_LOW (3 Medium, 2 High if at risk)", () => {
  it("states what is left after debts and bills, and the gap to the target", () => {
    const s = find(sg(needsAttention()), "BALANCE_LOW"); // 33,080,000 − 536,000 = 32,544,000; target 3 × 15,100,000
    expect(s).toMatchObject({ priority: 3, target: "budgets", amount: 12_756_000 });
    expect(s.title).toBe("Build Rp 12,756,000 more to have 3 months of spending after debts and bills");
    expect(s.why).toBe("All your accounts hold Rp 33,080,000. After Rp 0 in debts and Rp 536,000 in upcoming bills, Rp 32,544,000 is left, about 2.2 months of average spending.");
  });
  it("is High when nothing is left, also without a monthly average", () => {
    const s = find(sg(makeFacts({ debts: 40_000_000, avgMonthlyExpense: null })), "BALANCE_LOW");
    expect(s).toMatchObject({ priority: 2, amount: 7_456_001 });
    expect(s.title).toBe("Build Rp 7,456,001 more to have a positive balance after debts and bills");
    expect(s.why).toContain("−Rp 7,456,000 is left.");
  });
  it("says so when debts are not included", () => {
    expect(find(sg(makeFacts({ debts: null })), "BALANCE_LOW").why).toContain("(debts not included)");
  });
});

describe("ordering", () => {
  it("needs-attention sample: priority 3 rules in rule order, then the Low trend", () => {
    expect(sg(needsAttention()).map((s) => s.key)).toEqual([
      "BUDGET_NEAR:Dining out", "BUDGET_PACE:Groceries", "PROJECTION", "BALANCE_LOW", "EMERGENCY", "TREND:Shopping",
    ]);
  });
  it("at-risk sample: Critical, then High, then Medium, in rule order", () => {
    const list = sg(atRisk());
    expect(list.map((s) => `${s.priority}:${s.id}`)).toEqual([
      "1:BILL_OVERDUE", "1:CASH_SHORT", "1:OVERSPEND",
      "2:BUDGET_OVER", "2:BUDGET_OVER", "2:BUDGET_OVER", "2:PROJECTION", "2:DEBT_HIGH", "2:BALANCE_LOW", "2:EMERGENCY", "2:ESSENTIAL",
      "3:BUDGET_NEAR", "3:BUDGET_FIXED", "3:BUDGET_PACE", "3:BUDGET_PACE",
    ]);
  });
  it("same rule: larger money amount first", () => {
    const a = { key: "a", id: "BUDGET_PACE", priority: 3, amount: 10 } as Suggestion;
    const b = { key: "b", id: "BUDGET_PACE", priority: 3, amount: 99 } as Suggestion;
    expect(sortSuggestions([a, b]).map((s) => s.key)).toEqual(["b", "a"]);
  });
  it("keys are unique within a report", () => {
    for (const f of [needsAttention(), healthy(), atRisk(), notEnoughData(), noIncome()]) {
      const keys = sg(f).map((s) => s.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe("no financial or investment advice", () => {
  it("no suggestion text recommends buying or selling investment products", () => {
    const text = [needsAttention(), healthy(), atRisk(), notEnoughData(), noIncome()]
      .flatMap((f) => sg(f)).map((s) => `${s.title} ${s.why} ${s.impact}`).join(" ").toLowerCase();
    for (const w of ["stock", "mutual fund", "crypto", "invest in", "buy shares", "bond"]) expect(text).not.toContain(w);
  });
});
