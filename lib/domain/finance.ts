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
 * Arti sebuah transaksi untuk SEMUA total (saldo akun tetap memakai `kind`): `lent`/`repaid` = pinjaman, tidak masuk total mana pun;
 * `shared` = teman mengganti patungan, bukan pemasukan melainkan pengurang total pengeluaran.
 */
export type MoneyRole = TxKind | "lent" | "repaid" | "shared";
// shortcut: dikenali dari NAMA kategori, jadi mengganti nama kategori mematikan aturan; ganti dengan penanda kategori saat langkah 2 menambah migrasi.
const ROLE_BY_CATEGORY: Record<string, MoneyRole> = {
  "expense|loans given": "lent", "income|loans repaid": "repaid", "income|shared costs repaid": "shared",
};
export const moneyRole = (t: Pick<Transaction, "kind" | "category">): MoneyRole => ROLE_BY_CATEGORY[`${t.kind}|${t.category.trim().toLowerCase()}`] ?? t.kind;

const sumRole = (txs: readonly Transaction[], role: MoneyRole, range?: DateRange): number =>
  txs.reduce((s, t) => (moneyRole(t) === role && (!range || inRange(t.date, range)) ? s + t.amount : s), 0);

/**
 * Total pemasukan atau pengeluaran (tanpa rentang = semua `txs`). Transfer dan pinjaman tidak dihitung; patungan yang diganti
 * mengurangi pengeluaran, sehingga pengeluaran bisa NEGATIF bila penggantian melebihi belanja pada rentang itu.
 */
export function sumByKind(txs: readonly Transaction[], kind: Exclude<TxKind, "transfer">, range?: DateRange): number {
  return sumRole(txs, kind, range) - (kind === "expense" ? sumRole(txs, "shared", range) : 0);
}

/** Nominal yang diperlakukan khusus oleh `sumByKind`, untuk ditampilkan di samping total. */
export interface LoanTotals { given: number; repaid: number; shared: number }
export const loanTotals = (txs: readonly Transaction[], range?: DateRange): LoanTotals =>
  ({ given: sumRole(txs, "lent", range), repaid: sumRole(txs, "repaid", range), shared: sumRole(txs, "shared", range) });

/** Pinjaman satu orang. `person` = subkategori ("" = belum diberi nama); `remaining` tidak pernah negatif, kelebihan bayar ada di `overpaid`. */
export interface PersonLoan { person: string; given: number; repaid: number; remaining: number; overpaid: number }
/** Piutang per orang (sisa terbesar dulu). `txs` harus mencakup SELURUH riwayat pinjaman, bukan jendela snapshot: lihat `loadLoans`. */
export function loansByPerson(txs: readonly Transaction[]): PersonLoan[] {
  const by = new Map<string, { person: string; given: number; repaid: number }>();
  for (const t of txs) {
    const role = moneyRole(t);
    if (role !== "lent" && role !== "repaid") continue;
    const person = t.subcategory.trim(), key = person.toLowerCase();
    const p = by.get(key) ?? { person, given: 0, repaid: 0 };
    p[role === "lent" ? "given" : "repaid"] += t.amount;
    by.set(key, p);
  }
  return [...by.values()]
    .map((p) => ({ ...p, remaining: Math.max(0, p.given - p.repaid), overpaid: Math.max(0, p.repaid - p.given) }))
    .sort((a, b) => b.remaining - a.remaining || a.person.localeCompare(b.person));
}

export function netCashFlow(txs: readonly Transaction[], range: DateRange): number {
  return sumByKind(txs, "income", range) - sumByKind(txs, "expense", range);
}

/** Pengeluaran satu kategori pada satu bulan (`YYYY-MM`), sebelum patungan yang diganti (catatannya tidak menyebut kategori asal). */
export function spentInCategory(txs: readonly Transaction[], category: string, month: string): number {
  return txs
    .filter((t) => moneyRole(t) === "expense" && t.category === category && monthOf(t.date) === month)
    .reduce((s, t) => s + t.amount, 0);
}

export type BudgetLevel = "aman" | "hampir" | "melebihi";
export interface BudgetStatus {
  level: BudgetLevel;
  /** Teks status (tidak hanya warna). */
  label: "On track" | "Near limit" | "Over budget";
}

/** Persentase realisasi terhadap anggaran. Anggaran 0 → 0%. */
export function budgetPercent(spent: number, budget: number): number {
  return budget > 0 ? (spent / budget) * 100 : 0;
}

/** On track < 80%, Near limit 80–100%, Over budget > 100%. */
export function budgetStatus(percent: number): BudgetStatus {
  if (percent > 100) return { level: "melebihi", label: "Over budget" };
  if (percent >= 80) return { level: "hampir", label: "Near limit" };
  return { level: "aman", label: "On track" };
}

export type BillStatus = "Paid" | "Overdue" | "Unpaid";
export function billStatus(b: Bill, today: string): BillStatus {
  if (b.paid) return "Paid";
  return b.dueDate < today ? "Overdue" : "Unpaid";
}
