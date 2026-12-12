"use client";

import { useCallback, useMemo } from "react";
import { useApp } from "@/components/providers/app-provider";
import {
  buildFinancialHealth, resolveThresholds, splitByDismissals,
  type HealthReport, type Suggestion, type SuggestionDismissal,
} from "@/lib/domain";

export interface FinancialHealthView {
  report: HealthReport;
  /** Saran yang tampil (belum di-dismiss atau snooze-nya sudah lewat). */
  visible: Suggestion[];
  hidden: (Suggestion & { dismissal: SuggestionDismissal })[];
  dismiss(key: string): Promise<void>;
  snooze(key: string, until: string): Promise<void>;
  restore(key: string): Promise<void>;
  restoreAll(): Promise<void>;
}

/** Laporan Financial Health dari data aplikasi + status snooze/dismiss per perangkat. */
export function useFinancialHealth(): FinancialHealthView {
  const { data, today, repos, dismissals, setDismissals } = useApp();
  const thresholds = useMemo(() => resolveThresholds(data.workspace.financeHealth), [data.workspace.financeHealth]);
  const report = useMemo(() => buildFinancialHealth(data, today, thresholds), [data, today, thresholds]);
  const split = useMemo(() => splitByDismissals(report.suggestions, dismissals, today), [report.suggestions, dismissals, today]);
  const dismiss = useCallback(async (key: string) => setDismissals(await repos.dismissals.dismiss(key)), [repos, setDismissals]);
  const snooze = useCallback(async (key: string, until: string) => setDismissals(await repos.dismissals.snooze(key, until)), [repos, setDismissals]);
  const restore = useCallback(async (key: string) => setDismissals(await repos.dismissals.restore(key)), [repos, setDismissals]);
  const restoreAll = useCallback(async () => setDismissals(await repos.dismissals.restoreAll()), [repos, setDismissals]);
  return { report, visible: split.visible, hidden: split.hidden, dismiss, snooze, restore, restoreAll };
}
