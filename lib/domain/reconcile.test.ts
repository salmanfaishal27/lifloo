import { describe, expect, it } from "vitest";
import { ADJUSTMENT_CATEGORY_EXPENSE, ADJUSTMENT_CATEGORY_INCOME, ADJUSTMENT_WARN_ABOVE, reconcile } from "./reconcile";
import type { Account, Transaction } from "./types";

const acc: Account = { id: "a", name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 };
const tx = (o: Partial<Transaction>): Transaction => ({ id: "t" + Math.random(), date: "2026-12-01", kind: "expense", amount: 100, accountId: "a", category: "Food", subcategory: "", note: "", ...o });

describe("reconcile", () => {
  const txs = [tx({ kind: "income", amount: 500_000 }), tx({ kind: "expense", amount: 200_000 }), tx({ kind: "transfer", amount: 100_000, toAccountId: "b" }), tx({ kind: "transfer", amount: 50_000, accountId: "b", toAccountId: "a" })];
  // app = 1,000,000 + 500,000 - 200,000 - 100,000 + 50,000 = 1,250,000
  it("matches: no adjustment", () => {
    const r = reconcile(acc, txs, 1_250_000);
    expect(r).toMatchObject({ appBalance: 1_250_000, difference: 0, adjustment: null, warn: false });
  });
  it("bank higher -> income adjustment of the difference", () => {
    expect(reconcile(acc, txs, 1_260_000).adjustment).toEqual({ kind: "income", amount: 10_000, category: ADJUSTMENT_CATEGORY_INCOME });
  });
  it("bank lower -> expense adjustment of the absolute difference", () => {
    const r = reconcile(acc, txs, 1_240_000);
    expect(r.difference).toBe(-10_000);
    expect(r.adjustment).toEqual({ kind: "expense", amount: 10_000, category: ADJUSTMENT_CATEGORY_EXPENSE });
  });
  it("warns only above the threshold", () => {
    expect(reconcile(acc, txs, 1_250_000 + ADJUSTMENT_WARN_ABOVE).warn).toBe(false);
    expect(reconcile(acc, txs, 1_250_000 + ADJUSTMENT_WARN_ABOVE + 1).warn).toBe(true);
  });
  it("applying the adjustment makes the app balance equal the bank balance", () => {
    for (const bank of [0, 1_249_999, 1_250_001, 9_000_000]) {
      const r = reconcile(acc, txs, bank);
      const adj = r.adjustment ? [tx({ kind: r.adjustment.kind, amount: r.adjustment.amount })] : [];
      expect(reconcile(acc, [...txs, ...adj], bank).difference).toBe(0);
    }
  });
  it("rejects archived accounts and non-integer balances", () => {
    expect(() => reconcile({ ...acc, archived: true }, txs, 1)).toThrow(/archived/);
    expect(() => reconcile(acc, txs, 10.5)).toThrow();
    expect(() => reconcile(acc, txs, NaN)).toThrow();
  });
  it("uses distinct category names for income and expense", () => {
    expect(ADJUSTMENT_CATEGORY_EXPENSE).not.toBe(ADJUSTMENT_CATEGORY_INCOME);
  });
});
