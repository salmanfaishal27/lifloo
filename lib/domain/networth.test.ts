import { describe, expect, it } from "vitest";
import { computeNetWorth, monthEndOf } from "./networth";
import { totalBalance } from "./finance";
import { historyMeta, netEffect, rebaseAccounts, windowStartFor } from "./history";
import type { Account, Asset, Transaction } from "./types";

const TODAY = "2026-12-13";
const accounts: Account[] = [
  { id: "a", name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 5_000_000 },
  { id: "b", name: "Jago", type: "Savings", purpose: "emergency", openingBalance: 2_000_000 },
  { id: "c", name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 100_000 },
  { id: "z", name: "Old", type: "Bank", purpose: "other", openingBalance: 9_999_999, archived: true },
];
let n = 0;
const tx = (date: string, kind: Transaction["kind"], amount: number, accountId: string, toAccountId?: string): Transaction =>
  ({ id: `t${++n}`, date, kind, amount, accountId, ...(toAccountId ? { toAccountId } : {}), category: kind === "transfer" ? "" : "X", subcategory: "", note: "" });

// ~11 months of activity incl. month-end days, transfers between active accounts and to the archived one.
const all: Transaction[] = [];
for (let m = 1; m <= 12; m++) {
  const mm = String(m).padStart(2, "0");
  for (const d of ["01", "15", "28", "30"]) {
    if (m === 2 && d === "30") continue;
    all.push(tx(`2026-${mm}-${d}`, "income", 1_000_000 + m * 1000, "a"));
    all.push(tx(`2026-${mm}-${d}`, "expense", 300_000 + m * 777, "a"));
    all.push(tx(`2026-${mm}-${d}`, "expense", 20_000, "c"));
  }
  all.push(tx(`2026-${mm}-28`, "transfer", 500_000, "a", "b"));
  all.push(tx(`2026-${mm}-30`.replace("02-30", "02-27"), "transfer", 50_000, "a", "z"));
}
const txs = all.filter((t) => t.date <= TODAY);

function windowed(days: number) {
  const ws = windowStartFor(TODAY, days);
  const balances = new Map(accounts.map((a) => [a.id, a.openingBalance + netEffect(a.id, txs)]));
  const inWin = txs.filter((t) => t.date >= ws);
  return { accs: rebaseAccounts(accounts, balances, inWin), inWin, history: historyMeta(ws, txs.reduce((m, t) => (t.date < m ? t.date : m), "9999")) };
}

describe("monthEndOf", () => {
  it("handles 28/29/30/31-day months", () => {
    expect([monthEndOf("2026-02"), monthEndOf("2028-02"), monthEndOf("2026-04"), monthEndOf("2026-12")]).toEqual(["2026-02-28", "2028-02-29", "2026-04-30", "2026-12-31"]);
  });
});

describe("computeNetWorth", () => {
  it("current figure equals totalBalance of active accounts (archived excluded)", () => {
    const r = computeNetWorth({ accounts, transactions: txs, today: TODAY });
    expect(r.accountsTotal).toBe(totalBalance(accounts, txs));
    expect(r.accountCount).toBe(3);
    expect(r.trend.at(-1)).toMatchObject({ date: TODAY, current: true, total: r.accountsTotal });
  });

  it("windowed (150 days, rebased) trend equals the full-history trend for every computable point", () => {
    const full = computeNetWorth({ accounts, transactions: txs, today: TODAY });
    const w = windowed(150);
    const part = computeNetWorth({ accounts: w.accs, transactions: w.inWin, today: TODAY, history: w.history });
    expect(part.accountsTotal).toBe(full.accountsTotal);
    expect(part.trend.length).toBeGreaterThanOrEqual(4);
    for (const p of part.trend) expect(p.total).toBe(full.trend.find((q) => q.date === p.date)!.total);
    // window start 2026-07-16 -> month-ends Jul..Nov + today are computable; none earlier
    expect(part.trend.map((p) => p.month)).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].slice(-part.trend.length));
  });

  it("drops months before the window instead of guessing, and says so", () => {
    const w = windowed(60);   // window starts 2026-10-14 -> only Oct-end, Nov-end, today
    const r = computeNetWorth({ accounts: w.accs, transactions: w.inWin, today: TODAY, history: w.history });
    expect(r.trend.map((p) => p.date)).toEqual(["2026-10-31", "2026-11-30", TODAY]);
    expect(r.trendLimitedByWindow).toBe(true);
    const full = computeNetWorth({ accounts, transactions: txs, today: TODAY });
    for (const p of r.trend) expect(p.total).toBe(full.trend.find((q) => q.date === p.date)!.total);
  });

  it("using trueOpeningBalance with windowed transactions would be wrong (guard: we use the rebased opening)", () => {
    const w = windowed(150);
    const wrong = w.accs.map((a) => ({ ...a, openingBalance: a.trueOpeningBalance ?? a.openingBalance }));
    const good = computeNetWorth({ accounts: w.accs, transactions: w.inWin, today: TODAY, history: w.history });
    const bad = computeNetWorth({ accounts: wrong, transactions: w.inWin, today: TODAY, history: w.history });
    expect(bad.accountsTotal).not.toBe(good.accountsTotal);
  });

  it("transfers between active accounts do not change net worth; transfers to an archived account do", () => {
    const base = [tx("2026-12-01", "income", 1_000, "a")];
    const a0 = computeNetWorth({ accounts, transactions: base, today: TODAY }).accountsTotal;
    expect(computeNetWorth({ accounts, transactions: [...base, tx("2026-12-02", "transfer", 400, "a", "b")], today: TODAY }).accountsTotal).toBe(a0);
    expect(computeNetWorth({ accounts, transactions: [...base, tx("2026-12-02", "transfer", 400, "a", "z")], today: TODAY }).accountsTotal).toBe(a0 - 400);
  });

  it("assets are a separate current-value line; empty states are honest", () => {
    const assets = [{ estimatedValue: 11_000_000 }, { estimatedValue: 4_000_000 }] as Asset[];
    const r = computeNetWorth({ accounts, transactions: txs, assets, today: TODAY });
    expect(r).toMatchObject({ assetsTotal: 15_000_000, assetCount: 2 });
    expect(r.withAssets).toBe(r.accountsTotal + 15_000_000);
    expect(r.trend.every((p) => p.total !== r.withAssets)).toBe(true);
    const none = computeNetWorth({ accounts: [], transactions: [], today: TODAY });
    expect(none).toMatchObject({ accountsTotal: 0, accountCount: 0, assetsTotal: 0, assetCount: 0 });
  });
  it("debts: outstanding debt is subtracted from net worth with its own line; paid, overpaid and settled debts count 0; no debts = unchanged", () => {
    const base = computeNetWorth({ accounts, transactions: all, today: TODAY });
    expect(base.debtsTotal).toBe(0);
    expect(base.netWorth).toBe(base.accountsTotal);
    const debts = [
      { id: "d1", name: "A", principal: 10_000_000, paid: 3_400_000, settled: false },
      { id: "d2", name: "B", principal: 1_000_000, paid: 1_500_000, settled: false }, // overpaid -> 0, not negative
      { id: "d3", name: "C", principal: 5_000_000, paid: 0, settled: true }, // marked paid off -> 0
      { id: "d4", name: "D", principal: 2_000_000, paid: 0, settled: false },
    ];
    const nw = computeNetWorth({ accounts, transactions: all, today: TODAY, debts });
    expect(nw.debtsTotal).toBe(6_600_000 + 2_000_000);
    expect(nw.debtCount).toBe(2);
    expect(nw.accountsTotal).toBe(base.accountsTotal); // accounts line itself is untouched
    expect(nw.netWorth).toBe(base.accountsTotal - 8_600_000);
    expect(nw.netWorthWithAssets).toBe(base.accountsTotal + nw.assetsTotal - 8_600_000);
    expect(nw.trend).toEqual(base.trend); // trend stays "accounts only"
  });
});
