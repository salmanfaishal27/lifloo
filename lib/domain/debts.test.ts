import { describe, expect, it } from "vitest";
import { debtProgress, outstandingDebt, paymentsLeft, savingsProgress, totalOutstandingDebt } from "./debts";

const d = (principal: number, paid: number, settled = false, monthlyPayment?: number) => ({ principal, paid, settled, monthlyPayment });

describe("debtProgress", () => {
  it("partial payment: remaining = principal - paid, pct rounded down", () => {
    expect(debtProgress(d(1000, 333))).toEqual({ paid: 333, remaining: 667, overpaid: 0, pct: 33, cleared: false });
  });
  it("nothing paid", () => expect(debtProgress(d(1000, 0))).toMatchObject({ remaining: 1000, pct: 0, cleared: false }));
  it("exactly paid off is cleared with remaining 0", () => expect(debtProgress(d(1000, 1000))).toMatchObject({ remaining: 0, pct: 100, cleared: true, overpaid: 0 }));
  it("overpayment never gives negative remaining; pct capped at 100; overpaid reported", () => {
    expect(debtProgress(d(1000, 1500))).toEqual({ paid: 1500, remaining: 0, overpaid: 500, pct: 100, cleared: true });
  });
  it("zero or invalid principal: no division by zero, never cleared by payments alone", () => {
    expect(debtProgress(d(0, 500))).toMatchObject({ pct: 0, remaining: 0, cleared: false });
    expect(debtProgress(d(Number.NaN, 5))).toMatchObject({ pct: 0, remaining: 0 });
  });
  it("negative paid is treated as 0", () => expect(debtProgress(d(1000, -5))).toMatchObject({ paid: 0, remaining: 1000 }));
  it("marked settled is cleared even if money remains", () => expect(debtProgress(d(1000, 100, true)).cleared).toBe(true));
});

describe("outstanding debt (net worth line)", () => {
  it("sums remaining of unsettled debts, clamped at 0 per debt", () => {
    expect(totalOutstandingDebt([d(1000, 400), d(500, 900), d(300, 0)])).toBe(600 + 0 + 300);
  });
  it("a debt marked as paid off counts as 0 even with money remaining", () => expect(outstandingDebt(d(1000, 100, true))).toBe(0));
  it("no debts = 0", () => expect(totalOutstandingDebt([])).toBe(0));
});

describe("paymentsLeft", () => {
  it("ceil(remaining / monthly)", () => expect(paymentsLeft(d(1_700_000 * 3, 1_700_000, false, 1_700_000))).toBe(2));
  it("null without a monthly payment or when cleared", () => {
    expect(paymentsLeft(d(1000, 0))).toBeNull();
    expect(paymentsLeft(d(1000, 1000, false, 100))).toBeNull();
    expect(paymentsLeft(d(1000, 0, true, 100))).toBeNull();
  });
});

describe("savingsProgress", () => {
  it("partial", () => expect(savingsProgress({ targetAmount: 1000, saved: 250 })).toEqual({ saved: 250, remaining: 750, over: 0, pct: 25, reached: false }));
  it("reached exactly and over target", () => {
    expect(savingsProgress({ targetAmount: 1000, saved: 1000 })).toMatchObject({ pct: 100, reached: true, remaining: 0 });
    expect(savingsProgress({ targetAmount: 1000, saved: 1300 })).toMatchObject({ pct: 100, over: 300, remaining: 0, reached: true });
  });
  it("zero target: 0%, not reached; empty = 0%", () => {
    expect(savingsProgress({ targetAmount: 0, saved: 10 })).toMatchObject({ pct: 0, reached: false });
    expect(savingsProgress({ targetAmount: 1000, saved: 0 })).toMatchObject({ pct: 0, reached: false });
  });
});
