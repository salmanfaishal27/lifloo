import { accountBalance } from "./finance";
import { addDays } from "./time";
import type { Account, HistoryMeta, Transaction } from "./types";

/**
 * Jendela transaksi yang ditanam di snapshot (hari ke belakang dari "hari ini"). Lookback terpanjang yang dipakai domain:
 * Financial Health = awal bulan ke-3 sebelumnya (maks ±123 hari) untuk rata-rata pengeluaran, bulan lalu untuk banding,
 * 30 hari bergulir; Overview/Anggaran/Insights = bulan ini & bulan lalu. 150 hari = margin ±27 hari di atas yang terpanjang.
 */
export const SNAPSHOT_WINDOW_DAYS = 150;
/** Check-in: `streak()` memeriksa maksimal 400 hari ke belakang, jadi 430 hari tidak mengubah hasil apa pun. */
export const CHECKIN_WINDOW_DAYS = 430;

export const windowStartFor = (today: string, days = SNAPSHOT_WINDOW_DAYS): string => addDays(today, -days);

/** Efek bersih transaksi pada saldo satu akun (tanpa saldo awal). */
export function netEffect(accountId: string, txs: readonly Transaction[]): number {
  return accountBalance({ id: accountId, openingBalance: 0 } as Account, txs);
}

/**
 * Koreksi saldo awal akun agar `accountBalance(acc, txsJendela)` == saldo sebenarnya:
 * openingBalance' = saldo saat ini − efek transaksi dalam jendela (= saldo sebelum windowStart).
 * `balances` = saldo sebenarnya per id akun (mis. dari view v_account_balances).
 */
export function rebaseAccounts(accounts: readonly Account[], balances: ReadonlyMap<string, number>, windowTxs: readonly Transaction[]): Account[] {
  return accounts.map((a) => {
    const bal = balances.get(a.id);
    return bal === undefined ? a : { ...a, openingBalance: bal - netEffect(a.id, windowTxs), trueOpeningBalance: a.openingBalance };
  });
}

export function historyMeta(windowStart: string, firstTxDate: string | null): HistoryMeta {
  return { windowStart, truncated: firstTxDate !== null && firstTxDate < windowStart, firstTxDate };
}

export interface TxFilter { from?: string; to?: string; accountId?: string; kind?: Transaction["kind"]; category?: string; text?: string; id?: string }

/** Filter yang sama dengan route /api/v1/transactions (dipakai adapter memory dan tes). */
export function matchesTxFilter(t: Transaction, q: TxFilter): boolean {
  return (!q.from || t.date >= q.from) && (!q.to || t.date <= q.to) && (!q.kind || t.kind === q.kind)
    && (!q.accountId || t.accountId === q.accountId || t.toAccountId === q.accountId)
    && (!q.category || t.category === q.category)
    && (!q.text || t.note.toLowerCase().includes(q.text.toLowerCase())) && (!q.id || t.id === q.id);
}

/** Urutan tampilan: tanggal turun; sama tanggal -> urutan sumber dipertahankan (stabil). */
export function sortNewestFirst(txs: readonly Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => b.date.localeCompare(a.date));
}
