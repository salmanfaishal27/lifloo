import { describe, expect, it } from "vitest";
import { accountBalance, budgetPercent, budgetStatus, billStatus, netCashFlow, spentInCategory, sumByKind, totalBalance } from "./finance";
import type { Account, Transaction } from "./types";

const acc = (id: string, openingBalance: number, archived = false): Account => ({ id, name: id, type: "Bank", purpose: "spendable", openingBalance, archived });
const tx = (p: Partial<Transaction> & Pick<Transaction, "kind" | "amount" | "accountId">): Transaction => ({
  id: Math.random().toString(36), date: "2026-12-05", category: "Food & Drink", subcategory: "", note: "", ...p,
});

describe("accountBalance", () => {
  it("saldo awal + pemasukan − pengeluaran", () => {
    const a = acc("a1", 1_000_000);
    const txs = [tx({ kind: "income", amount: 500_000, accountId: "a1" }), tx({ kind: "expense", amount: 200_000, accountId: "a1" })];
    expect(accountBalance(a, txs)).toBe(1_300_000);
  });
  it("transaksi akun lain tidak memengaruhi", () => {
    expect(accountBalance(acc("a1", 100), [tx({ kind: "expense", amount: 50, accountId: "a2" })])).toBe(100);
  });
  it("transfer mengurangi akun asal dan menambah akun tujuan", () => {
    const t = tx({ kind: "transfer", amount: 3_000_000, accountId: "a1", toAccountId: "a4" });
    expect(accountBalance(acc("a1", 10_000_000), [t])).toBe(7_000_000);
    expect(accountBalance(acc("a4", 0), [t])).toBe(3_000_000);
  });
  it("transfer tidak mengubah total saldo", () => {
    const accounts = [acc("a1", 5_000_000), acc("a4", 1_000_000)];
    const t = tx({ kind: "transfer", amount: 2_000_000, accountId: "a1", toAccountId: "a4" });
    expect(totalBalance(accounts, [t])).toBe(totalBalance(accounts, []));
  });
  it("akun terarsip tidak masuk total saldo", () => {
    expect(totalBalance([acc("a1", 100), acc("a2", 900, true)], [])).toBe(100);
  });
});

describe("transfer bukan pemasukan/pengeluaran", () => {
  const range = ["2026-12-01", "2026-12-31"] as const;
  const txs = [
    tx({ kind: "income", amount: 1000, accountId: "a1" }),
    tx({ kind: "expense", amount: 300, accountId: "a1" }),
    tx({ kind: "transfer", amount: 99_999, accountId: "a1", toAccountId: "a2" }),
  ];
  it("tidak dihitung pada pemasukan", () => expect(sumByKind(txs, "income", range)).toBe(1000));
  it("tidak dihitung pada pengeluaran", () => expect(sumByKind(txs, "expense", range)).toBe(300));
  it("arus kas bersih mengabaikan transfer", () => expect(netCashFlow(txs, range)).toBe(700));
  it("rentang tanggal dihormati", () => {
    expect(sumByKind([tx({ kind: "expense", amount: 5, accountId: "a1", date: "2026-11-30" })], "expense", range)).toBe(0);
  });
});

describe("spentInCategory", () => {
  it("hanya pengeluaran kategori & bulan yang sama", () => {
    const txs = [
      tx({ kind: "expense", amount: 100, accountId: "a1", category: "Entertainment" }),
      tx({ kind: "expense", amount: 50, accountId: "a1", category: "Entertainment", date: "2026-11-30" }),
      tx({ kind: "income", amount: 70, accountId: "a1", category: "Entertainment" }),
      tx({ kind: "expense", amount: 20, accountId: "a1", category: "Shopping" }),
    ];
    expect(spentInCategory(txs, "Entertainment", "2026-12")).toBe(100);
  });
});

describe("status anggaran", () => {
  it.each([
    [0, "aman"], [79.99, "aman"], [80, "hampir"], [99, "hampir"], [100, "hampir"], [100.01, "melebihi"], [250, "melebihi"],
  ])("%s%% → %s", (p, level) => expect(budgetStatus(p).level).toBe(level));
  it("label teks tersedia (bukan hanya warna)", () => {
    expect(budgetStatus(50).label).toBe("On track");
    expect(budgetStatus(90).label).toBe("Near limit");
    expect(budgetStatus(120).label).toBe("Over budget");
  });
  it("persentase; anggaran 0 → 0", () => {
    expect(budgetPercent(50, 200)).toBe(25);
    expect(budgetPercent(50, 0)).toBe(0);
  });
});

describe("billStatus", () => {
  const b = { id: "c", name: "x", amount: 1, dueDate: "2026-12-10", frequency: "Monthly" as const, paid: false };
  it("terlambat bila lewat jatuh tempo", () => expect(billStatus(b, "2026-12-12")).toBe("Overdue"));
  it("belum dibayar bila belum jatuh tempo", () => expect(billStatus(b, "2026-12-10")).toBe("Unpaid"));
  it("dibayar", () => expect(billStatus({ ...b, paid: true }, "2026-12-12")).toBe("Paid"));
});
