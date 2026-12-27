import { describe, expect, it } from "vitest";
import { evaluateFinancialHealth } from ".";
import { atRisk, cat, healthy, makeFacts, needsAttention, noIncome, notEnoughData } from "./fixtures";
import { DEFAULT_THRESHOLDS as T } from "./thresholds";
import type { HealthFacts } from "./types";

const ev = (f: HealthFacts, t = T) => evaluateFinancialHealth(f, { ...t });

describe("overall label (checked top to bottom, first match wins)", () => {
  it("Healthy: every scored indicator is OK (scenario: healthy)", () => {
    const r = ev(healthy());
    expect(r.overall).toMatchObject({ key: "healthy", label: "Healthy", critical: [], flagged: [] });
    expect(r.overall.scored).toHaveLength(8);
  });
  it("Needs attention: no critical rule, some indicators outside threshold (scenario: needs-attention)", () => {
    const r = ev(needsAttention());
    expect(r.overall).toMatchObject({ key: "attention", label: "Needs attention", critical: [] });
    expect(r.overall.flagged).toEqual(["emergency", "budget", "balance", "projection"]);
  });
  it("At risk: critical rules trigger (scenario: at-risk)", () => {
    const r = ev(atRisk());
    expect(r.overall.key).toBe("risk");
    expect(r.overall.label).toBe("At risk");
    expect(r.overall.critical.map((c) => c.key)).toEqual(["cash", "savings"]);
    expect(r.overall.critical[0].text).toBe("Spendable cash is below bills due in 14 days");
    expect(r.overall.critical[1].text).toBe("Savings rate is -23.7% (below 5%)");
  });
  it("Not enough data yet: fewer than 14 days (scenario: not enough data)", () => {
    const r = ev(notEnoughData());
    expect(r.overall).toMatchObject({ key: "no-data", label: "Not enough data yet", reason: "Fewer than 14 days of records" });
    expect(r.dataState).toBe("short");
  });
  it("Not enough data yet: no income in the last 30 days (scenario: no income)", () => {
    const r = ev(noIncome());
    expect(r.overall).toMatchObject({ key: "no-data", reason: "No income recorded in the last 30 days" });
    expect(r.dataState).toBe("no-income");
  });
  it("too few days wins over no income when both apply", () => {
    expect(ev(makeFacts({ historyDays: 3, income30: 0 })).overall.reason).toBe("Fewer than 14 days of records");
  });
  it("exactly the minimum number of days is enough", () => {
    expect(ev(makeFacts({ historyDays: 14 })).dataState).toBe("ready");
    expect(ev(makeFacts({ historyDays: 13 })).dataState).toBe("short");
  });

  describe("At risk vs Needs attention", () => {
    // Base: a clean healthy scenario, then break exactly one thing.
    it("a low emergency fund alone is only Needs attention, never At risk", () => {
      const f = healthy();
      f.accounts = f.accounts.map((a) => (a.purpose === "emergency" ? { ...a, balance: 100_000 } : a)); // far below 1 month = At risk indicator
      const r = ev(f);
      expect(r.indicators.emergency.status).toBe("risk");
      expect(r.overall.key).toBe("attention");
      expect(r.overall.critical).toEqual([]);
    });
    it("a total balance at risk alone is only Needs attention, never At risk", () => {
      const r = ev({ ...healthy(), debts: 200_000_000 });
      expect(r.indicators.balance.status).toBe("risk");
      expect(r.overall).toMatchObject({ key: "attention", flagged: ["balance"], critical: [] });
    });
    it("high debt or essential share at risk level alone is only Needs attention", () => {
      const f = healthy();
      f.income30 = 40_000_000; // keep the savings rate healthy so only the debt share is off
      f.categories = f.categories.map((c) => (c.debt ? { ...c, r30: 14_100_000 } : c)); // 35.25% of income
      const r = ev(f);
      expect(r.indicators.debt.status).toBe("risk");
      expect(r.overall.key).toBe("attention");
    });
    it("cash below bills alone makes the label At risk", () => {
      const f = healthy();
      f.accounts = f.accounts.map((a) => (a.purpose === "spendable" ? { ...a, balance: 10_000 } : a));
      const r = ev(f);
      expect(r.overall.critical.map((c) => c.key)).toEqual(["cash"]);
      expect(r.overall.key).toBe("risk");
    });
    it("savings rate below 5% alone makes the label At risk", () => {
      const f = healthy();
      f.categories = f.categories.map((c) => (c.name === "Housing" ? { ...c, r30: 13_000_000 } : c));
      const r = ev(f);
      expect(r.indicators.savings.status).toBe("risk");
      expect(r.overall.critical.map((c) => c.key)).toEqual(["savings"]);
      expect(r.overall.key).toBe("risk");
    });
    it("month-to-date spending above the total budget alone makes the label At risk", () => {
      const f = healthy();
      // total budget 14,575,000; push spend over it without touching 30-day totals
      f.categories = f.categories.map((c) => (c.name === "Housing" ? { ...c, mtd: c.mtd + 8_000_000 } : c));
      const r = ev(f);
      expect(r.overall.critical.map((c) => c.key)).toEqual(["budget"]);
      expect(r.overall.critical[0].text).toBe("Month-to-date spending is already above total budget");
      expect(r.overall.key).toBe("risk");
    });
    it("spending exactly equal to the total budget is not critical", () => {
      const f = makeFacts({ categories: [cat("A", false, false, 1_000_000, 1_000_000, 0, 0)], bills: [] });
      expect(ev(f).overall.critical.map((c) => c.key)).not.toContain("budget");
    });
    it("savings exactly at 5% is not critical (Needs attention at most)", () => {
      const f = makeFacts({ income30: 1_000_000, categories: [cat("A", false, false, 0, 0, 0, 950_000)] });
      expect(ev(f).overall.critical.map((c) => c.key)).not.toContain("savings");
    });
    it("cash cover exactly 1.0× is not critical", () => {
      const f = makeFacts({ bills: [{ name: "B", amount: 1_000_000, dueDate: "2026-12-20" }], accounts: [{ name: "S", purpose: "spendable", balance: 1_000_000 }] });
      expect(ev(f).overall.critical.map((c) => c.key)).not.toContain("cash");
    });
  });

  it("the spending trend never changes the label", () => {
    const f = healthy();
    f.categories = f.categories.map((c) => (c.name === "Transport" ? { ...c, prev: 100_000, mtd: 295_000 } : c)); // +195% on Transport
    const r = ev(f);
    expect(r.indicators.trend.status === "info" && r.indicators.trend.anyUp).toBe(true);
    expect(r.overall.key).toBe("healthy");
  });
  it("critical rules are still reported when there is not enough data", () => {
    const f = notEnoughData();
    f.accounts = [{ name: "S", purpose: "spendable", balance: 100_000 }];
    const r = ev(f);
    expect(r.overall.key).toBe("no-data");
    expect(r.overall.critical.map((c) => c.key)).toEqual(["cash"]);
    expect(r.suggestions.some((s) => s.id === "CASH_SHORT")).toBe(true);
  });
  it("indicators without data are not scored", () => {
    const r = ev(notEnoughData());
    expect(r.overall.scored).toEqual(["budget", "cash"]);
  });
  it("custom thresholds change the label", () => {
    const f = needsAttention();
    expect(ev(f).overall.key).toBe("attention");
    expect(ev(f, { ...T, emTarget: 1.5, emRisk: 1, balGood: 2, projWatch: 120, projRisk: 130, budNear: 95, budPace: 250 }).overall.key).toBe("healthy");
  });
});
