import { describe, expect, it } from "vitest";
import { chunk, isUncategorizedExpense, matchRule, previewRules, RULES_MAX, validateCategoryRules, type CategoryRule } from "./category-rules";
import type { Transaction } from "./types";

let n = 0;
const t = (note: string, o: Partial<Transaction> = {}): Transaction => ({ id: `t${++n}`, date: "2026-12-01", kind: "expense", amount: 1000, accountId: "a", category: "Uncategorized", subcategory: "", note, ...o });
const rules: CategoryRule[] = [{ id: "r1", text: "grab", category: "Transport" }, { id: "r2", text: "indomaret", category: "Food", subcategory: "Groceries" }, { id: "r3", text: "mar", category: "Other" }];

describe("matchRule", () => {
  it("is case-insensitive, first rule wins, no match -> undefined", () => {
    expect(matchRule(rules, "GrabFood order")?.id).toBe("r1");
    expect(matchRule(rules, "Indomaret Raya")?.id).toBe("r2");   // r3 "mar" also matches but r2 comes first
    expect(matchRule(rules, "xyz")).toBeUndefined();
    expect(matchRule(rules, "")).toBeUndefined();
  });
});

describe("previewRules", () => {
  it("only considers Uncategorized expenses; transfers, income, other categories and subcategories are ignored", () => {
    const txs = [
      t("grab ride"), t("grab bike"), t("Indomaret"), t("random"),
      t("grab", { category: "Food" }), t("grab", { kind: "income" }), t("grab", { kind: "transfer", category: "" }), t("grab", { subcategory: "Sub" }),
    ];
    const p = previewRules(rules, txs);
    expect(p.considered).toBe(4);
    expect(p.totalMatched).toBe(3);
    expect(p.unmatched).toBe(1);
    expect(p.groups.map((g) => [g.rule.id, g.matches.length])).toEqual([["r1", 2], ["r2", 1]]);
  });
  it("one transaction appears in exactly one group", () => {
    const p = previewRules(rules, [t("grab indomaret")]);
    expect(p.groups).toHaveLength(1);
    expect(p.groups[0].rule.id).toBe("r1");
  });
  it("no rules or no rows -> empty preview", () => {
    expect(previewRules([], [t("x")])).toMatchObject({ groups: [], considered: 1, unmatched: 1, totalMatched: 0 });
    expect(previewRules(rules, [])).toMatchObject({ groups: [], considered: 0, totalMatched: 0 });
  });
  it("isUncategorizedExpense", () => {
    expect(isUncategorizedExpense(t("x"))).toBe(true);
    expect(isUncategorizedExpense(t("x", { category: "Food" }))).toBe(false);
  });
});

describe("validateCategoryRules", () => {
  it("accepts valid rules and trims text", () => {
    const r = validateCategoryRules([{ id: "1", text: "  gojek ", category: "Transport" }]);
    expect(r).toEqual({ ok: true, value: [{ id: "1", text: "gojek", category: "Transport" }] });
  });
  it("rejects too many, short text, Uncategorized target, unknown fields, duplicate ids, non-arrays", () => {
    const ok = { id: "1", text: "abc", category: "Food" };
    expect(validateCategoryRules(Array.from({ length: RULES_MAX + 1 }, (_, i) => ({ ...ok, id: String(i) }))).ok).toBe(false);
    expect(validateCategoryRules([{ ...ok, text: "a" }]).ok).toBe(false);
    expect(validateCategoryRules([{ ...ok, category: "uncategorized" }]).ok).toBe(false);
    expect(validateCategoryRules([{ ...ok, regex: ".*" }]).ok).toBe(false);
    expect(validateCategoryRules([ok, ok]).ok).toBe(false);
    expect(validateCategoryRules("x").ok).toBe(false);
    expect(validateCategoryRules([]).ok).toBe(true);
  });
});

describe("chunk", () => {
  it("splits into at most 200 per call by default", () => {
    const c = chunk(Array.from({ length: 450 }, (_, i) => i));
    expect(c.map((x) => x.length)).toEqual([200, 200, 50]);
    expect(chunk([])).toEqual([]);
  });
});
