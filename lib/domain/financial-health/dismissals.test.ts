import { describe, expect, it } from "vitest";
import { evaluateFinancialHealth, isHidden, snoozeOptions, splitByDismissals } from ".";
import { needsAttention } from "./fixtures";

describe("isHidden", () => {
  it("no dismissal → visible", () => expect(isHidden(undefined, "2026-12-12")).toBe(false));
  it("dismissed (no date) → hidden until restored, whatever the date", () => {
    expect(isHidden({ key: "k" }, "2026-12-12")).toBe(true);
    expect(isHidden({ key: "k" }, "2030-01-01")).toBe(true);
  });
  it("snoozed → hidden until the snooze date, visible on it", () => {
    expect(isHidden({ key: "k", until: "2026-12-13" }, "2026-12-12")).toBe(true);
    expect(isHidden({ key: "k", until: "2026-12-13" }, "2026-12-13")).toBe(false);
    expect(isHidden({ key: "k", until: "2026-12-13" }, "2026-12-20")).toBe(false);
  });
});

describe("snoozeOptions", () => {
  it("tomorrow, next week, first day of next month", () => {
    expect(snoozeOptions("2026-12-12")).toEqual([
      { id: "tomorrow", label: "Tomorrow", until: "2026-12-13" },
      { id: "next-week", label: "Next week", until: "2026-12-19" },
      { id: "next-month", label: "Next month", until: "2027-01-01" },
    ]);
  });
  it("rolls over month and year ends", () => {
    expect(snoozeOptions("2026-01-31").map((o) => o.until)).toEqual(["2026-02-01", "2026-02-07", "2026-02-01"]);
    expect(snoozeOptions("2026-11-30")[2].until).toBe("2026-12-01");
    expect(snoozeOptions("2026-12-31").map((o) => o.until)).toEqual(["2027-01-01", "2027-01-07", "2027-01-01"]);
  });
});

describe("splitByDismissals", () => {
  const list = evaluateFinancialHealth(needsAttention()).suggestions;
  const today = "2026-12-12";
  it("hides dismissed and active snoozes, keeps the order of the rest", () => {
    const { visible, hidden } = splitByDismissals(list, [{ key: "PROJECTION" }, { key: "EMERGENCY", until: "2026-12-13" }], today);
    expect(visible.map((s) => s.key)).toEqual(["BUDGET_NEAR:Dining out", "BUDGET_PACE:Groceries", "BALANCE_LOW", "TREND:Shopping"]);
    expect(hidden.map((s) => s.key)).toEqual(["PROJECTION", "EMERGENCY"]);
    expect(hidden[1].dismissal).toEqual({ key: "EMERGENCY", until: "2026-12-13" });
  });
  it("a snooze that has ended brings the suggestion back", () => {
    const { visible, hidden } = splitByDismissals(list, [{ key: "PROJECTION", until: "2026-12-12" }], today);
    expect(visible.map((s) => s.key)).toContain("PROJECTION");
    expect(hidden).toEqual([]);
  });
  it("snoozed until tomorrow is visible again tomorrow (suggestion recomputed from data)", () => {
    const d = [{ key: "PROJECTION", until: "2026-12-13" }];
    expect(splitByDismissals(list, d, "2026-12-12").hidden).toHaveLength(1);
    expect(splitByDismissals(list, d, "2026-12-13").hidden).toHaveLength(0);
  });
  it("dismissals for suggestions that no longer exist are harmless; restore = remove", () => {
    expect(splitByDismissals(list, [{ key: "GONE" }], today).visible).toHaveLength(list.length);
    expect(splitByDismissals(list, [], today).visible).toHaveLength(list.length);
  });
  it("dismissing one category does not hide another of the same rule", () => {
    const f = needsAttention();
    f.categories = f.categories.map((c) => (c.name === "Entertainment" ? { ...c, mtd: 240_000 } : c));
    const l = evaluateFinancialHealth(f).suggestions;
    const nears = l.filter((s) => s.id === "BUDGET_NEAR").map((s) => s.key);
    expect(nears).toEqual(expect.arrayContaining(["BUDGET_NEAR:Dining out", "BUDGET_NEAR:Entertainment"]));
    const { visible } = splitByDismissals(l, [{ key: "BUDGET_NEAR:Dining out" }], today);
    expect(visible.map((s) => s.key)).toContain("BUDGET_NEAR:Entertainment");
    expect(visible.map((s) => s.key)).not.toContain("BUDGET_NEAR:Dining out");
  });
});
