import { buildHealthFacts, healthPeriod, type HealthSource } from "./facts";
import { computeIndicators, dataStateOf } from "./indicators";
import { computeOverall } from "./overall";
import { computeSuggestions } from "./suggestions";
import { DEFAULT_THRESHOLDS, type FinancialHealthThresholds } from "./thresholds";
import type { HealthFacts, HealthReport } from "./types";

/** Evaluasi lengkap dari fakta teragregasi. Murni: hasil hanya bergantung pada argumen. */
export function evaluateFinancialHealth(facts: HealthFacts, thresholds: FinancialHealthThresholds = DEFAULT_THRESHOLDS): HealthReport {
  const indicators = computeIndicators(facts, thresholds);
  const overall = computeOverall(facts, indicators, thresholds);
  return {
    period: healthPeriod(facts.today), thresholds, dataState: dataStateOf(facts, thresholds), historyDays: facts.historyDays,
    counts: facts.counts, indicators, overall,
    suggestions: computeSuggestions(facts, indicators, overall, thresholds),
  };
}

/** Dari data mentah (Snapshot) untuk `today` tertentu. */
export function buildFinancialHealth(src: HealthSource, today: string, thresholds: FinancialHealthThresholds = DEFAULT_THRESHOLDS): HealthReport {
  return evaluateFinancialHealth(buildHealthFacts(src, today), thresholds);
}

export * from "./thresholds";
export * from "./types";
export * from "./facts";
export * from "./indicators";
export * from "./overall";
export * from "./suggestions";
export * from "./dismissals";
export { fill, pc, percentOf, roundTo, rpr } from "./format";
