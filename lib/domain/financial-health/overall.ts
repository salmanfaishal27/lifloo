import { pc } from "./format";
import type { FinancialHealthThresholds as T } from "./thresholds";
import { dataStateOf } from "./indicators";
import { SCORED_KEYS, type CriticalReason, type DataState, type HealthFacts, type Indicators, type IndicatorKey, type Overall } from "./types";

/**
 * Label keseluruhan, dievaluasi dari atas ke bawah (pertama yang cocok menang):
 * 0. Not enough data yet: hari catatan < minDays atau tanpa pemasukan 30 hari. Tanpa label.
 * 1. At risk: kas < tagihan (cash At risk) ATAU savings rate At risk ATAU belanja bulan berjalan > total anggaran.
 * 2. Needs attention: bukan At risk dan ada indikator terskor di luar ambang.
 * 3. Healthy: semua indikator terskor On track. Tren hanya informasi.
 */
export function computeOverall(f: HealthFacts, ind: Indicators, t: T): Overall {
  const state: DataState = dataStateOf(f, t);
  const critical: CriticalReason[] = [];
  if (ind.cash.status === "risk") critical.push({ key: "cash", text: `Spendable cash is below bills due in ${t.billDays} days` });
  if (ind.savings.status === "risk") critical.push({ key: "savings", text: `Savings rate is ${pc(ind.savings.rate, 1)} (below ${t.saveRisk}%)` });
  if (ind.budget.status !== "no-data" && ind.budget.totalSpent > ind.budget.totalBudget) {
    critical.push({ key: "budget", text: "Month-to-date spending is already above total budget" });
  }
  const scored: IndicatorKey[] = SCORED_KEYS.filter((k) => ind[k].status !== "no-data");
  const flagged = scored.filter((k) => ind[k].status === "attention" || ind[k].status === "risk");

  if (state !== "ready") {
    return {
      key: "no-data", label: "Not enough data yet", critical, flagged, scored,
      reason: state === "short" ? `Fewer than ${t.minDays} days of records` : "No income recorded in the last 30 days",
    };
  }
  if (critical.length) return { key: "risk", label: "At risk", critical, flagged, scored };
  if (flagged.length) return { key: "attention", label: "Needs attention", critical, flagged, scored };
  return { key: "healthy", label: "Healthy", critical, flagged, scored };
}
