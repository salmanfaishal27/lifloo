import { accountBalance } from "./finance";
import type { Account, Transaction } from "./types";

/** Kategori untuk transaksi penyesuaian saldo. Nama harus berbeda per jenis (adapter mencari kategori berdasarkan nama). */
export const ADJUSTMENT_CATEGORY_EXPENSE = "Balance adjustment";
export const ADJUSTMENT_CATEGORY_INCOME = "Balance adjustment (income)";
/** Selisih di atas ini memunculkan peringatan tambahan di dialog konfirmasi (penyesuaian dihitung sebagai pemasukan/pengeluaran). */
export const ADJUSTMENT_WARN_ABOVE = 1_000_000;

export interface Reconciliation {
  appBalance: number;
  bankBalance: number;
  /** bank − aplikasi. > 0: bank lebih besar (pemasukan penyesuaian); < 0: bank lebih kecil (pengeluaran penyesuaian). */
  difference: number;
  /** null bila selisih 0 (tidak ada yang perlu dicatat). */
  adjustment: { kind: "income" | "expense"; amount: number; category: string } | null;
  warn: boolean;
}

/** Hitung selisih saldo bank vs saldo aplikasi. Akun terarsip tidak dapat direkonsiliasi. Saldo bank harus bilangan bulat rupiah >= 0. */
export function reconcile(account: Account, txs: readonly Transaction[], bankBalance: number): Reconciliation {
  if (account.archived) throw new Error("An archived account cannot be reconciled.");
  if (!Number.isSafeInteger(bankBalance)) throw new Error("The bank balance must be a whole number of rupiah.");
  const appBalance = accountBalance(account, txs);
  const difference = bankBalance - appBalance;
  const adjustment = difference === 0 ? null : difference > 0
    ? { kind: "income" as const, amount: difference, category: ADJUSTMENT_CATEGORY_INCOME }
    : { kind: "expense" as const, amount: -difference, category: ADJUSTMENT_CATEGORY_EXPENSE };
  return { appBalance, bankBalance, difference, adjustment, warn: Math.abs(difference) > ADJUSTMENT_WARN_ABOVE };
}
