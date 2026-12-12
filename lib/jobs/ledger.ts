import type { Row } from "./types";

/** Saldo per akun: opening_balance + transaksi aktif (sama dengan view v_account_balances). */
export function computeAccountBalances(accounts: Row[], transactions: Row[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of accounts) out[String(a.id)] = Number(a.opening_balance ?? 0);
  for (const t of transactions) {
    if (t.archived_at) continue;
    const id = String(t.account_id);
    if (!(id in out)) continue;
    const amt = Number(t.amount);
    if (t.type === "income") out[id] += amt;
    else if (t.type === "expense") out[id] -= amt;
    else if (t.type === "transfer") out[id] += t.transfer_direction === "in" ? amt : -amt;
  }
  return out;
}

export interface MonthTotal { period: string; income: number; expense: number }

/** Total pemasukan/pengeluaran per bulan (transfer dan transaksi terarsip dikecualikan), seperti v_monthly_cashflow. */
export function computeMonthlyTotals(transactions: Row[]): MonthTotal[] {
  const m = new Map<string, MonthTotal>();
  for (const t of transactions) {
    if (t.archived_at || (t.type !== "income" && t.type !== "expense")) continue;
    const period = String(t.tx_date).slice(0, 7);
    const e = m.get(period) ?? { period, income: 0, expense: 0 };
    if (t.type === "income") e.income += Number(t.amount);
    else e.expense += Number(t.amount);
    m.set(period, e);
  }
  return [...m.values()].sort((a, b) => a.period.localeCompare(b.period));
}
