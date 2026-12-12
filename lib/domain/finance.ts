import { type DateRange, inRange, monthOf } from "./time";
import type { Account, Bill, Transaction, TxKind } from "./types";

/**
 * Saldo akun = saldo awal + pemasukan − pengeluaran ± transfer.
 * Dihitung dari transaksi, tidak pernah disimpan sebagai angka.
 */
export function accountBalance(account: Account, txs: readonly Transaction[]): number {
  let b = account.openingBalance;
  for (const t of txs) {
    if (t.kind === "income" && t.accountId === account.id) b += t.amount;
    else if (t.kind === "expense" && t.accountId === account.id) b -= t.amount;
    else if (t.kind === "transfer") {
      if (t.accountId === account.id) b -= t.amount;
      if (t.toAccountId === account.id) b += t.amount;
    }
  }
  return b;
}

export const activeAccounts = (accounts: readonly Account[]): Account[] => accounts.filter((a) => !a.archived);

/** Total saldo akun aktif (akun terarsip tidak dihitung). */
export function totalBalance(accounts: readonly Account[], txs: readonly Transaction[]): number {
  return activeAccounts(accounts).reduce((s, a) => s + accountBalance(a, txs), 0);
}

/**
 * Jumlah per jenis dalam rentang. Hanya `income` dan `expense` yang dijumlahkan;
 * transfer antar-akun tidak pernah dihitung sebagai pemasukan/pengeluaran.
 */
export function sumByKind(txs: readonly Transaction[], kind: Exclude<TxKind, "transfer">, range: DateRange): number {
  return txs.filter((t) => t.kind === kind && inRange(t.date, range)).reduce((s, t) => s + t.amount, 0);
}

export function netCashFlow(txs: readonly Transaction[], range: DateRange): number {
  return sumByKind(txs, "income", range) - sumByKind(txs, "expense", range);
}

/** Pengeluaran satu kategori pada satu bulan (`YYYY-MM`). */
export function spentInCategory(txs: readonly Transaction[], category: string, month: string): number {
  return txs
    .filter((t) => t.kind === "expense" && t.category === category && monthOf(t.date) === month)
    .reduce((s, t) => s + t.amount, 0);
}

export type BudgetLevel = "aman" | "hampir" | "melebihi";
export interface BudgetStatus {
  level: BudgetLevel;
  /** Teks status (tidak hanya warna). */
  label: "Aman" | "Hampir habis" | "Melebihi anggaran";
}

/** Persentase realisasi terhadap anggaran. Anggaran 0 → 0%. */
export function budgetPercent(spent: number, budget: number): number {
  return budget > 0 ? (spent / budget) * 100 : 0;
}

/** Aman < 80%, Hampir habis 80–100%, Melebihi > 100%. */
export function budgetStatus(percent: number): BudgetStatus {
  if (percent > 100) return { level: "melebihi", label: "Melebihi anggaran" };
  if (percent >= 80) return { level: "hampir", label: "Hampir habis" };
  return { level: "aman", label: "Aman" };
}

export type BillStatus = "Dibayar" | "Terlambat" | "Belum dibayar";
export function billStatus(b: Bill, today: string): BillStatus {
  if (b.paid) return "Dibayar";
  return b.dueDate < today ? "Terlambat" : "Belum dibayar";
}
