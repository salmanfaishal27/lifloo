import type { LoanTotals } from "../finance";
import type { FinancialHealthThresholds } from "./thresholds";

/** Fakta teragregasi per kategori pengeluaran (bilangan bulat rupiah). */
export interface CategoryFacts {
  name: string;
  essential: boolean;
  fixed: boolean;
  debt: boolean;
  /** Anggaran bulan berjalan; 0 = tanpa anggaran. */
  budget: number;
  /** Pengeluaran bulan berjalan sampai hari ini. */
  mtd: number;
  /** Pengeluaran pada hari-hari yang sama bulan lalu. */
  prev: number;
  /** Pengeluaran 30 hari bergulir. */
  r30: number;
}

export interface AccountFacts {
  name: string;
  purpose: "spendable" | "emergency" | "other";
  balance: number;
}

export interface BillFacts {
  name: string;
  amount: number;
  dueDate: string;
  category?: string;
}

/** Masukan murni untuk `evaluateFinancialHealth`. Dibangun oleh `buildHealthFacts` atau langsung oleh tes. */
export interface HealthFacts {
  today: string;
  /** Hari sejak catatan pertama (inklusif). 0 bila belum ada catatan. */
  historyDays: number;
  /** Pemasukan 30 hari bergulir. */
  income30: number;
  /** Pinjaman (tidak dihitung) dan patungan yang diganti (pengurang total pengeluaran), 30 hari bergulir. */
  loans30: LoanTotals;
  /** Rata-rata pengeluaran bulanan dari sampai 3 bulan penuh terakhir; null bila belum ada satu bulan penuh atau hasilnya tidak positif. */
  avgMonthlyExpense: number | null;
  categories: CategoryFacts[];
  accounts: AccountFacts[];
  /** Tagihan yang belum dibayar. */
  bills: BillFacts[];
  /** Sisa seluruh utang; null bila modul utang tidak tersedia (tidak diketahui, bukan nol). */
  debts: number | null;
  counts: { transactions: number; budgets: number; bills: number; goals: number };
  goalName?: string | null;
}

export type IndicatorStatus = "ok" | "attention" | "risk" | "no-data";
export type IndicatorKey = "savings" | "emergency" | "budget" | "cash" | "balance" | "debt" | "essential" | "projection";
export const SCORED_KEYS: readonly IndicatorKey[] = ["savings", "emergency", "budget", "cash", "balance", "debt", "essential", "projection"];

export interface NoData { status: "no-data"; reason: string }

export type CategoryBudgetStatus = "safe" | "near" | "over";
export interface CategoryBudgetState {
  name: string;
  fixed: boolean;
  budget: number;
  mtd: number;
  /** Tagihan belum dibayar jatuh tempo sampai akhir bulan (kategori tetap). */
  upcoming: number;
  projected: number;
  pct: number;
  projectedPct: number;
  status: CategoryBudgetStatus;
  /** Variabel, masih aman, tetapi laju memproyeksikan > budPace. */
  pace: boolean;
}

export type Scored<T> = NoData | ({ status: Exclude<IndicatorStatus, "no-data"> } & T);

export interface SavingsIndicator { rate: number; income: number; expenses: number; saved: number; loans: LoanTotals }
export interface EmergencyIndicator { months: number; balance: number; avgMonthly: number }
export interface BudgetIndicator {
  categories: CategoryBudgetState[];
  over: CategoryBudgetState[];
  near: CategoryBudgetState[];
  pace: CategoryBudgetState[];
  safe: number;
  total: number;
  totalBudget: number;
  totalSpent: number;
  usedPct: number;
}
export interface CashIndicator {
  spendable: number;
  billsDue: number;
  /** Infinity bila tidak ada tagihan. */
  ratio: number;
  left: number;
  /** Hari belanja harian variabel yang dicakup sisa kas; null bila tak dapat dihitung. */
  daysOfSpending: number | null;
  dueBills: BillFacts[];
  laterTotal: number;
  horizon: string;
}
export interface BalanceIndicator {
  /** Saldo semua akun aktif. */
  total: number;
  /** Sisa utang; null bila modul utang tidak tersedia. */
  debts: number | null;
  /** Tagihan jatuh tempo yang dikurangkan (tanpa tagihan kategori utang bila `debts` > 0). */
  bills: number;
  /** Tagihan kategori utang yang dilewati agar cicilan tidak dihitung dua kali. */
  skippedBills: number;
  /** total − debts − bills. */
  real: number;
  /** real ÷ rata-rata pengeluaran bulanan; null bila belum ada rata-rata (hanya saat real <= 0). */
  months: number | null;
  avgMonthly: number | null;
}
export interface DebtIndicator { pct: number; debt: number; income: number }
export interface EssentialIndicator { pct: number; essential: number; discretionary: number; /** essential + discretionary, sebelum `shared`. */ total: number; shared: number; income: number; top: { name: string; amount: number }[] }
export interface ProjectionIndicator { pct: number; projected: number; budget: number; gap: number; drivers: { name: string; over: number }[] }

export type TrendKind = "up" | "down" | "flat" | "new";
export interface TrendRow { name: string; mtd: number; prev: number; diff: number; changePct: number | null; kind: TrendKind }
export type TrendIndicator = NoData | { status: "info"; rows: TrendRow[]; anyUp: boolean };

export interface Indicators {
  savings: Scored<SavingsIndicator>;
  emergency: Scored<EmergencyIndicator>;
  budget: Scored<BudgetIndicator>;
  /** Selalu dinilai (juga saat data belum cukup). */
  cash: { status: Exclude<IndicatorStatus, "no-data"> } & CashIndicator;
  balance: Scored<BalanceIndicator>;
  debt: Scored<DebtIndicator>;
  essential: Scored<EssentialIndicator>;
  projection: Scored<ProjectionIndicator>;
  trend: TrendIndicator;
}

export type DataState = "ready" | "short" | "no-income";
export type OverallKey = "healthy" | "attention" | "risk" | "no-data";
export interface CriticalReason { key: IndicatorKey; text: string }
export interface Overall {
  key: OverallKey;
  label: "Healthy" | "Needs attention" | "At risk" | "Not enough data yet";
  /** Aturan kritis yang terpicu (selalu dihitung, juga saat data belum cukup). */
  critical: CriticalReason[];
  /** Indikator berstatus attention/risk. */
  flagged: IndicatorKey[];
  /** Indikator yang dinilai (bukan no-data). */
  scored: IndicatorKey[];
  /** Penyebab bila `no-data`. */
  reason?: string;
}

export type SuggestionRuleId =
  | "BILL_OVERDUE" | "CASH_SHORT" | "NO_INCOME" | "FEW_DAYS" | "OVERSPEND" | "BUDGET_OVER" | "BUDGET_NEAR"
  | "BUDGET_FIXED" | "BUDGET_PACE" | "PROJECTION" | "SAVINGS_LOW" | "DEBT_HIGH" | "BALANCE_LOW" | "EMERGENCY" | "ESSENTIAL"
  | "TREND" | "ALL_GOOD";
export type SuggestionPriority = 1 | 2 | 3 | 4;
export type SuggestionTarget = "commitments" | "accounts" | "transactions" | "budgets" | "categories" | "goals" | "settings";

export interface Suggestion {
  /** Kunci stabil untuk snooze/dismiss, mis. `BUDGET_OVER:Shopping`. */
  key: string;
  id: SuggestionRuleId;
  priority: SuggestionPriority;
  title: string;
  why: string;
  impact: string;
  target: SuggestionTarget;
  targetLabel: string;
  /** Kategori terkait (filter transaksi). */
  category?: string;
  amount: number;
  inputs: Record<string, string | number>;
}

export interface HealthPeriod {
  today: string;
  monthStart: string;
  monthEnd: string;
  daysInMonth: number;
  daysElapsed: number;
  daysLeft: number;
  rollingStart: string;
}

export interface HealthReport {
  period: HealthPeriod;
  thresholds: FinancialHealthThresholds;
  dataState: DataState;
  historyDays: number;
  counts: HealthFacts["counts"];
  indicators: Indicators;
  overall: Overall;
  suggestions: Suggestion[];
}
