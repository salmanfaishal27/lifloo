import { accountBalance, activeAccounts } from "./finance";
import { addDays, monthOf, prevMonth } from "./time";
import type { Account, Asset, HistoryMeta, Transaction } from "./types";

export interface NetWorthPoint {
  /** Tanggal acuan (akhir bulan, atau "hari ini" untuk bulan berjalan). */
  date: string;
  /** `YYYY-MM`. */
  month: string;
  total: number;
  /** true = titik "sekarang" (bulan berjalan, sampai hari ini). */
  current: boolean;
}
export interface NetWorth {
  accountsTotal: number;
  accountCount: number;
  /** Nilai taksiran aset SAAT INI (tidak ada riwayat nilai aset). */
  assetsTotal: number;
  assetCount: number;
  /** Akun saja + aset. */
  withAssets: number;
  trend: NetWorthPoint[];
  /** Bulan yang tidak dapat dihitung karena di luar jendela riwayat snapshot. */
  trendLimitedByWindow: boolean;
}

export const TREND_MONTHS = 5;

/** Akhir bulan `YYYY-MM`. */
export function monthEndOf(m: string): string {
  let d = `${m}-28`;
  while (monthOf(addDays(d, 1)) === m) d = addDays(d, 1);
  return d;
}

/** Saldo satu akun pada akhir hari `date` (transaksi bertanggal > date diabaikan). Valid bila date >= windowStart − 1 (saldo awal terkoreksi = saldo sebelum windowStart). */
export function balanceAsOf(account: Account, txs: readonly Transaction[], date: string): number {
  return accountBalance(account, txs.filter((t) => t.date <= date));
}

/**
 * Net worth = jumlah saldo SEMUA akun aktif (termasuk Savings/Investment). Akun terarsip tidak dihitung (sama dengan `totalBalance`).
 * Tren: akhir bulan untuk bulan-bulan terakhir + titik "hari ini". Hanya titik yang dapat dihitung dari snapshot berjendela
 * (tanggal >= windowStart − 1) yang dimasukkan; sisanya dibuang, bukan ditebak.
 * `accounts[].openingBalance` pada snapshot berjendela sudah berarti "saldo sebelum windowStart" (lihat rebaseAccounts);
 * `trueOpeningBalance` TIDAK boleh dipakai di sini karena transaksi sebelum jendela tidak dimuat.
 */
export function computeNetWorth(o: {
  accounts: readonly Account[]; transactions: readonly Transaction[]; assets?: readonly Asset[]; today: string; history?: HistoryMeta; months?: number;
}): NetWorth {
  const act = activeAccounts(o.accounts);
  const total = (date: string) => act.reduce((s, a) => s + balanceAsOf(a, o.transactions, date), 0);
  const accountsTotal = act.reduce((s, a) => s + accountBalance(a, o.transactions), 0);
  const n = o.months ?? TREND_MONTHS;
  const thisMonth = monthOf(o.today);
  const earliest = o.history ? addDays(o.history.windowStart, -1) : null;
  const trend: NetWorthPoint[] = [];
  let limited = false;
  let m = thisMonth;
  for (let i = 0; i < n; i++) {
    const current = i === 0;
    const date = current ? o.today : monthEndOf(m);
    if (earliest !== null && date < earliest) limited = true;
    else trend.unshift({ date, month: m, total: total(date), current });
    m = prevMonth(m);
  }
  const assets = o.assets ?? [];
  const assetsTotal = assets.reduce((s, a) => s + (Number.isFinite(a.estimatedValue) ? a.estimatedValue : 0), 0);
  return { accountsTotal, accountCount: act.length, assetsTotal, assetCount: assets.length, withAssets: accountsTotal + assetsTotal, trend, trendLimitedByWindow: limited };
}
