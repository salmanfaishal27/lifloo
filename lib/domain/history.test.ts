import { describe, expect, it } from "vitest";
import { accountBalance, totalBalance } from "./finance";
import { historyMeta, matchesTxFilter, rebaseAccounts, sortNewestFirst } from "./history";
import { addDays } from "./time";
import type { Account, Transaction } from "./types";
import { rng } from "../perf/synth";

/** Properti acak: saldo dari transaksi jendela + saldo awal terkoreksi == saldo dari riwayat penuh. */
function randomWorld(seed: number) {
  const r = rng(seed);
  const n = 1 + Math.floor(r() * 6);
  const accounts: Account[] = Array.from({ length: n }, (_, i) => ({
    id: `acc${i}`, name: `A${i}`, type: "Bank", purpose: "spendable", openingBalance: Math.round((r() - 0.3) * 5_000_000), archived: r() < 0.15 || undefined,
  }));
  const txs: Transaction[] = [];
  const count = Math.floor(r() * 400);
  for (let i = 0; i < count; i++) {
    const date = addDays("2026-12-13", -Math.floor(r() * 500));
    const acc = accounts[Math.floor(r() * n)].id;
    const k = r();
    if (k < 0.15 && n > 1) {
      let to = accounts[Math.floor(r() * n)].id;
      if (to === acc) to = accounts[(accounts.findIndex((a) => a.id === acc) + 1) % n].id;
      txs.push({ id: `t${i}`, date, kind: "transfer", amount: 1 + Math.floor(r() * 1_000_000), accountId: acc, toAccountId: to, category: "", subcategory: "", note: "" });
    } else txs.push({ id: `t${i}`, date, kind: k < 0.4 ? "income" : "expense", amount: 1 + Math.floor(r() * 2_000_000), accountId: acc, category: "X", subcategory: "", note: "" });
  }
  return { accounts, txs };
}

describe("history window: balance equivalence (random property)", () => {
  it("rebased opening + windowed txs == full balance, for every account, many worlds and windows", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { accounts, txs } = randomWorld(seed);
      const balances = new Map(accounts.map((a) => [a.id, accountBalance(a, txs)]));
      const start = addDays("2026-12-13", -Math.floor(rng(seed * 31)() * 520));
      const win = txs.filter((t) => t.date >= start);
      const rebased = rebaseAccounts(accounts, balances, win);
      for (const a of rebased) expect(accountBalance(a, win)).toBe(balances.get(a.id));
      expect(totalBalance(rebased, win)).toBe(totalBalance(accounts, txs));
      // saldo awal asli tetap tersedia untuk form edit akun
      rebased.forEach((a, i) => expect(a.trueOpeningBalance).toBe(accounts[i].openingBalance));
    }
  });

  it("a transfer is never cut to one side: both legs share a date, so a date window keeps or drops the whole transfer", () => {
    // Satu Transaction domain = dua baris DB bertanggal sama; jendela berbasis tanggal -> utuh. Dibuktikan lewat saldo total (transfer = netral).
    for (let seed = 300; seed < 340; seed++) {
      const { accounts, txs } = randomWorld(seed);
      const start = addDays("2026-12-13", -150);
      const win = txs.filter((t) => t.date >= start);
      const bal = new Map(accounts.map((a) => [a.id, accountBalance(a, txs)]));
      const rb = rebaseAccounts(accounts, bal, win);
      const sumAll = rb.reduce((s, a) => s + accountBalance(a, win), 0);
      expect(sumAll).toBe(accounts.reduce((s, a) => s + accountBalance(a, txs), 0));
    }
  });

  it("historyMeta flags truncation only when older records exist", () => {
    expect(historyMeta("2026-07-16", "2022-03-01")).toEqual({ windowStart: "2026-07-16", truncated: true, firstTxDate: "2022-03-01" });
    expect(historyMeta("2026-07-16", "2026-07-16").truncated).toBe(false);
    expect(historyMeta("2026-07-16", null).truncated).toBe(false);
  });

  it("filter + ordering helpers", () => {
    const t = (id: string, date: string, extra: Partial<Transaction> = {}): Transaction => ({ id, date, kind: "expense", amount: 1, accountId: "a", category: "Food", subcategory: "", note: "", ...extra });
    const xs = [t("1", "2026-01-02"), t("2", "2026-03-01", { kind: "transfer", accountId: "b", toAccountId: "a", category: "" }), t("3", "2026-02-01")];
    expect(sortNewestFirst(xs).map((x) => x.id)).toEqual(["2", "3", "1"]);
    expect(xs.filter((x) => matchesTxFilter(x, { accountId: "a" })).map((x) => x.id)).toEqual(["1", "2", "3"]);
    expect(xs.filter((x) => matchesTxFilter(x, { from: "2026-02-01", to: "2026-02-28" })).map((x) => x.id)).toEqual(["3"]);
    expect(xs.filter((x) => matchesTxFilter(x, { kind: "transfer" })).map((x) => x.id)).toEqual(["2"]);
    expect(xs.filter((x) => matchesTxFilter({ ...x, note: x.id === "2" ? "Kopi Susu" : "" }, { text: "kopi" })).map((x) => x.id)).toEqual(["2"]);
    expect(xs.filter((x) => matchesTxFilter(x, { id: "3" })).map((x) => x.id)).toEqual(["3"]);
  });
});
