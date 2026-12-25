"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { OverallBadge, STATUS_UI, rangeLabel } from "./shared";
import { INDICATOR_NAMES, indicatorValue } from "./indicator-cards";
import { useFinancialHealth } from "./use-financial-health";
import { Badge } from "@/components/ui/badge";
import type { HealthReport, IndicatorKey } from "@/lib/domain";

export function healthSummaryLine(r: HealthReport): string {
  const o = r.overall;
  if (o.key === "no-data") return `${o.reason}. ${Math.min(r.historyDays, r.thresholds.minDays)} of ${r.thresholds.minDays} days recorded.`;
  if (o.key === "healthy") return `All ${o.scored.length} scored indicators are within thresholds.`;
  return `${o.flagged.length} of ${o.scored.length} indicators outside thresholds${o.critical.length ? ", including a critical rule." : "."}`;
}

/** Kartu ringkas "Financial health" di Overview. */
export function FinancialHealthWidget() {
  const { report, visible } = useFinancialHealth();
  const o = report.overall;
  const rows: IndicatorKey[] = (o.key === "no-data" ? ["budget", "cash", "emergency"] : o.flagged.length ? o.flagged : ["savings", "emergency", "cash"]).slice(0, 3) as IndicatorKey[];
  const top = visible[0];
  return (
    <>
      <p className="sub" style={{ marginBottom: 8 }}>{rangeLabel(report.period.monthStart, report.period.today)} · transactions, budgets, bills</p>
      <div><OverallBadge k={o.key} label={o.label} large /></div>
      <p className="sub" style={{ fontSize: 13, margin: "8px 0" }}>{healthSummaryLine(report)}</p>
      <div className="list">
        {rows.map((k) => {
          const st = report.indicators[k].status;
          return (
            <div className="li" key={k}>
              <div className="grow"><div className="t">{INDICATOR_NAMES[k]}</div></div>
              <span className="sub" style={{ color: "#e4e2d8" }}>{indicatorValue(report, k)}</span>
              <Badge kind={STATUS_UI[st].kind} icon={STATUS_UI[st].icon}>{STATUS_UI[st].label}</Badge>
            </div>
          );
        })}
      </div>
      {top && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="sub">Top suggestion</div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 2 }}>{top.title}</div>
        </div>
      )}
      <Link prefetch={false} href="/finance?tab=health" className="btn sm" style={{ marginTop: 10, alignSelf: "flex-start" }}>Open Financial health <Icon name="chr" size={14} /></Link>
    </>
  );
}
