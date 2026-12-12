import type { MonthTotal } from "../ledger";
import type { Row } from "../types";

/** Database tujuan restore. Implementasi: PostgREST+secret key (produksi), PGlite (tes). */
export interface RestoreTarget {
  countRows(table: string): Promise<number>;
  ownerExists(id: string): Promise<boolean>;
  /** Satu panggilan = satu transaksi (batas atomik: pasangan transfer tidak boleh terpecah). */
  insertRows(table: string, rows: Row[]): Promise<void>;
  patchRow(table: string, id: string, patch: Row): Promise<void>;
  /** Dihitung ulang oleh DATABASE dari baris transaksi (view v_account_balances). */
  accountBalances(): Promise<Record<string, number>>;
  monthlyTotals(): Promise<MonthTotal[]>;
}
