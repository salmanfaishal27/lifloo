/**
 * Ambang Financial Health. Semua nilai adalah aturan praktis umum, bukan standar mutlak,
 * dan dapat diubah pemilik di Settings. Default = keputusan pemilik pada mockup yang disetujui.
 */
export interface FinancialHealthThresholds {
  /** Hari catatan minimum agar status keseluruhan diberikan. */
  minDays: number;
  /** Jendela tagihan untuk "cash vs bills" (hari ke depan). */
  billDays: number;
  /** Savings rate: On track bila >= saveGood (%). */
  saveGood: number;
  /** Savings rate: At risk bila < saveRisk (%). */
  saveRisk: number;
  /** Target dana darurat (bulan pengeluaran). */
  emTarget: number;
  /** Dana darurat: At risk bila < emRisk (bulan). */
  emRisk: number;
  /** Total saldo setelah utang & tagihan: On track bila >= balGood (bulan pengeluaran). */
  balGood: number;
  /** Total saldo setelah utang & tagihan: At risk bila < balRisk (bulan). */
  balRisk: number;
  /** Anggaran: peringatan "near limit" mulai (% dari anggaran). */
  budNear: number;
  /** Anggaran: peringatan laju bila proyeksi > budPace (% dari anggaran). */
  budPace: number;
  /** Proyeksi akhir bulan: Needs attention bila > projWatch (% dari total anggaran). */
  projWatch: number;
  /** Proyeksi akhir bulan: At risk bila > projRisk (%). */
  projRisk: number;
  /** Kas vs tagihan: On track bila >= cashGood (×). */
  cashGood: number;
  /** Kas vs tagihan: At risk bila < cashRisk (×). */
  cashRisk: number;
  /** Cicilan/utang: Needs attention bila > debtWatch (% pemasukan). */
  debtWatch: number;
  /** Cicilan/utang: At risk bila > debtRisk (%). */
  debtRisk: number;
  /** Kebutuhan pokok: Needs attention bila > essWatch (% pemasukan). */
  essWatch: number;
  /** Kebutuhan pokok: At risk bila > essRisk (%). */
  essRisk: number;
  /** Tren: kategori ditandai naik bila naik >= trendPct (%). */
  trendPct: number;
  /** ...dan selisihnya >= trendMin (Rp). */
  trendMin: number;
}

export type ThresholdKey = keyof FinancialHealthThresholds;

export const DEFAULT_THRESHOLDS: Readonly<FinancialHealthThresholds> = Object.freeze({
  minDays: 14, billDays: 14,
  saveGood: 20, saveRisk: 5,
  emTarget: 6, emRisk: 1,
  balGood: 3, balRisk: 1,
  budNear: 80, budPace: 110,
  projWatch: 100, projRisk: 125,
  cashGood: 1.5, cashRisk: 1,
  debtWatch: 15, debtRisk: 35,
  essWatch: 60, essRisk: 75,
  trendPct: 25, trendMin: 100_000,
});

export interface ThresholdField { key: ThresholdKey; label: string; unit: string }
export interface ThresholdGroup { title: string; fields: ThresholdField[] }

/** Urutan dan label formulir Settings. */
export const THRESHOLD_GROUPS: readonly ThresholdGroup[] = [
  { title: "Savings & safety net", fields: [
    { key: "saveGood", label: "Savings rate: on track at or above", unit: "%" },
    { key: "saveRisk", label: "Savings rate: at risk below", unit: "%" },
    { key: "emTarget", label: "Emergency fund target", unit: "months" },
    { key: "emRisk", label: "Emergency fund: at risk below", unit: "months" },
    { key: "balGood", label: "Total balance after debts and bills: on track at or above", unit: "months" },
    { key: "balRisk", label: "Total balance after debts and bills: at risk below", unit: "months" },
  ] },
  { title: "Budgets & projection", fields: [
    { key: "budNear", label: "Near-limit warning at", unit: "% of budget" },
    { key: "budPace", label: "Pace warning above", unit: "% projected" },
    { key: "projWatch", label: "Projected spending: needs attention above", unit: "% of budget" },
    { key: "projRisk", label: "Projected spending: at risk above", unit: "% of budget" },
  ] },
  { title: "Cash & debt", fields: [
    { key: "billDays", label: "Look ahead for bills", unit: "days" },
    { key: "cashGood", label: "Cash cover: on track at or above", unit: "× bills" },
    { key: "cashRisk", label: "Cash cover: at risk below", unit: "× bills" },
    { key: "debtWatch", label: "Debt payments: needs attention above", unit: "% of income" },
    { key: "debtRisk", label: "Debt payments: at risk above", unit: "% of income" },
  ] },
  { title: "Spending mix, trend & data", fields: [
    { key: "essWatch", label: "Essential spending: needs attention above", unit: "% of income" },
    { key: "essRisk", label: "Essential spending: at risk above", unit: "% of income" },
    { key: "trendPct", label: "Flag category increase of", unit: "%" },
    { key: "trendMin", label: "…and at least", unit: "Rp" },
    { key: "minDays", label: "Days of records needed for a status", unit: "days" },
  ] },
];

export const THRESHOLD_KEYS = Object.keys(DEFAULT_THRESHOLDS) as ThresholdKey[];

export type ThresholdErrors = Partial<Record<ThresholdKey, string>>;
export type ThresholdValidation =
  | { ok: true; value: FinancialHealthThresholds }
  | { ok: false; errors: ThresholdErrors };

/** Angka dari input formulir. Kosong/NaN/bukan angka → NaN. Koma ribuan diabaikan. */
function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  const s = v.trim().replace(/,/g, "");
  return s === "" ? NaN : Number(s);
}

const fmtN = (n: number) => String(n);

/**
 * Validasi nilai mentah (string dari formulir atau angka). Semua kunci wajib diisi
 * dengan angka >= 0; ambang "risiko" harus berada di sisi yang benar dari ambang "baik".
 */
export function validateThresholds(raw: Partial<Record<ThresholdKey, unknown>>): ThresholdValidation {
  const n = {} as Record<ThresholdKey, number>;
  const e: ThresholdErrors = {};
  for (const k of THRESHOLD_KEYS) {
    const v = toNumber(raw[k]);
    if (!Number.isFinite(v) || v < 0) e[k] = "Enter a number of 0 or more.";
    else n[k] = v;
  }
  const lt = (a: ThresholdKey, b: ThresholdKey, msg: string) => {
    if (!e[a] && !e[b] && !(n[a] < n[b])) e[a] = msg;
  };
  lt("saveRisk", "saveGood", `Must be lower than the on-track rate (${fmtN(n.saveGood)}%).`);
  lt("emRisk", "emTarget", `Must be lower than the target (${fmtN(n.emTarget)} months).`);
  lt("balRisk", "balGood", `Must be lower than the on-track level (${fmtN(n.balGood)} months).`);
  lt("debtWatch", "debtRisk", `Must be lower than the at-risk level (${fmtN(n.debtRisk)}%).`);
  lt("essWatch", "essRisk", `Must be lower than the at-risk level (${fmtN(n.essRisk)}%).`);
  lt("cashRisk", "cashGood", `Must be lower than the on-track level (${fmtN(n.cashGood)}×).`);
  lt("projWatch", "projRisk", `Must be lower than the at-risk level (${fmtN(n.projRisk)}%).`);
  if (!e.cashRisk && n.cashRisk > 1) e.cashRisk = "Cannot be above 1× (cash must at least cover the bills to avoid At risk).";
  if (!e.budNear && (n.budNear < 1 || n.budNear > 100)) e.budNear = "Use a value from 1 to 100.";
  if (!e.minDays && (n.minDays < 1 || n.minDays > 90)) e.minDays = "Use 1 to 90 days.";
  if (!e.billDays && (n.billDays < 1 || n.billDays > 60)) e.billDays = "Use 1 to 60 days.";
  if (Object.keys(e).length) return { ok: false, errors: e };
  // Nominal Rupiah dan jumlah hari selalu bilangan bulat.
  n.trendMin = Math.round(n.trendMin);
  n.minDays = Math.round(n.minDays);
  n.billDays = Math.round(n.billDays);
  return { ok: true, value: n };
}

/** Ambang efektif dari data tersimpan: bagian yang hilang diisi default; bila tidak valid → default penuh. */
export function resolveThresholds(stored?: Partial<FinancialHealthThresholds> | null): FinancialHealthThresholds {
  const merged = { ...DEFAULT_THRESHOLDS, ...(stored ?? {}) };
  const v = validateThresholds(merged);
  return v.ok ? v.value : { ...DEFAULT_THRESHOLDS };
}
