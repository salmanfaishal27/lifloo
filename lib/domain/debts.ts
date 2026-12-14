/**
 * Utang (pinjaman yang HARUS dibayar pemilik) dan target tabungan.
 * Sisa utang = pokok − total pembayaran terhubung (transaksi expense ber-debt_id); tidak pernah disimpan sebagai angka.
 * Di database hitungannya dari view `v_debt_progress` / `v_savings_progress`; modul ini hanya memberi aturan tampilan
 * (batas 0..100%, kelebihan bayar) di atas angka `paid` / `saved` yang sudah dihitung.
 */
export interface Debt {
  id: string;
  name: string;
  /** Pokok / jumlah awal utang (> 0). */
  principal: number;
  /** Cicilan per bulan (opsional, > 0). */
  monthlyPayment?: number;
  /** Jumlah cicilan keseluruhan (opsional, > 0). */
  installmentCount?: number;
  /** Tanggal jatuh tempo tiap bulan 1..31 (opsional). */
  dueDay?: number;
  startDate?: string;
  /** Ditandai lunas oleh pemilik (status `paid_off`). */
  settled: boolean;
}
/** Utang + total pembayaran terhubung (dari database; bukan input). */
export interface DebtWithProgress extends Debt { paid: number }
export type DebtInput = Omit<Debt, "id">;

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  targetDate?: string;
  /** Akun tabungan tertaut. Setoran = transfer MASUK ke akun ini; tanpa akun, belum bisa ada setoran. */
  accountId?: string;
}
export interface SavingsWithProgress extends SavingsGoal { saved: number }
export type SavingsInput = Omit<SavingsGoal, "id">;

export interface DebtProgress {
  paid: number;
  /** Sisa yang harus dibayar, tidak pernah negatif. */
  remaining: number;
  /** Kelebihan bayar (pembayaran melebihi pokok), 0 bila tidak ada. */
  overpaid: number;
  /** 0..100, dibulatkan ke bawah; pokok 0/tak valid -> 0. */
  pct: number;
  /** Sisa 0 (terbayar penuh) ATAU ditandai lunas. */
  cleared: boolean;
}

const nonNeg = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

export function debtProgress(d: Pick<DebtWithProgress, "principal" | "paid" | "settled">): DebtProgress {
  const principal = nonNeg(d.principal), paid = nonNeg(d.paid);
  const remaining = Math.max(0, principal - paid);
  const pct = principal > 0 ? Math.min(100, Math.floor((paid / principal) * 100)) : 0;
  return { paid, remaining, overpaid: Math.max(0, paid - principal), pct, cleared: d.settled || (principal > 0 && remaining === 0) };
}

/** Sisa utang yang dikurangkan dari kekayaan bersih: utang lunas (terbayar atau ditandai lunas) = 0. */
export function outstandingDebt(d: Pick<DebtWithProgress, "principal" | "paid" | "settled">): number {
  return d.settled ? 0 : debtProgress(d).remaining;
}
export function totalOutstandingDebt(debts: readonly Pick<DebtWithProgress, "principal" | "paid" | "settled">[]): number {
  return debts.reduce((s, d) => s + outstandingDebt(d), 0);
}

/** Perkiraan sisa cicilan = ceil(sisa / cicilan bulanan); null bila tidak ada cicilan atau sudah lunas. */
export function paymentsLeft(d: Pick<DebtWithProgress, "principal" | "paid" | "settled" | "monthlyPayment">): number | null {
  if (!d.monthlyPayment || d.monthlyPayment <= 0) return null;
  const left = outstandingDebt(d);
  return left > 0 ? Math.ceil(left / d.monthlyPayment) : null;
}

export interface SavingsProgress {
  saved: number;
  remaining: number;
  /** Kelebihan di atas target. */
  over: number;
  pct: number;
  reached: boolean;
}
export function savingsProgress(g: Pick<SavingsWithProgress, "targetAmount" | "saved">): SavingsProgress {
  const target = nonNeg(g.targetAmount), saved = nonNeg(g.saved);
  return {
    saved, remaining: Math.max(0, target - saved), over: Math.max(0, saved - target),
    pct: target > 0 ? Math.min(100, Math.floor((saved / target) * 100)) : 0, reached: target > 0 && saved >= target,
  };
}

/** Maks. id per panggilan tautkan/lepas pembayaran (sama dengan Clean-up). */
export const DEBT_LINK_MAX = 200;
