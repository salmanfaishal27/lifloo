"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Empty, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { computeNetWorth, monthLabel, rp, type NetWorthPoint } from "@/lib/domain";

function Trend({ points }: { points: NetWorthPoint[] }) {
  const W = 300, H = 84, P = 8;
  const vals = points.map((p) => p.total);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - P - ((v - lo) / span) * (H - 2 * P);
  const label = points.map((p) => `${p.current ? "today" : monthLabel(p.month)}: ${rp(p.total)}`).join("; ");
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Net worth trend. ${label}`} style={{ width: "100%", height: "auto", display: "block" }}>
        <polyline fill="none" stroke="var(--ac)" strokeWidth="2" strokeLinejoin="round" points={points.map((p, i) => `${x(i)},${y(p.total)}`).join(" ")} />
        {points.map((p, i) => <circle key={p.date} cx={x(i)} cy={y(p.total)} r={p.current ? 4 : 3} fill={p.current ? "var(--ac)" : "var(--bg)"} stroke="var(--ac)" strokeWidth="2" />)}
      </svg>
      <div className="s" style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }} aria-hidden="true">
        {points.map((p) => <span key={p.date}>{p.current ? "Today" : monthLabel(p.month).split(" ")[0]}</span>)}
      </div>
      <table className="sr"><caption>Net worth by month end</caption><tbody>
        {points.map((p) => <tr key={p.date}><th scope="row">{p.current ? `Today (${p.date})` : p.date}</th><td>{rp(p.total)}</td></tr>)}
      </tbody></table>
    </>
  );
}

/** Net worth = jumlah saldo semua akun aktif; tren dari snapshot berjendela; aset hanya nilai saat ini (baris terpisah). Utang belum ada modulnya, jadi tidak ditampilkan. */
export function NetWorthCard({ compact = false }: { compact?: boolean }) {
  const { data, today } = useApp();
  const nw = useMemo(() => computeNetWorth({ accounts: data.accounts, transactions: data.transactions, assets: data.assets, today, history: data.history }),
    [data.accounts, data.transactions, data.assets, today, data.history]);

  if (nw.accountCount === 0) return <Empty>No active accounts yet. Add an account in Finance to see your net worth.</Empty>;
  const hasTrend = nw.trend.length >= 2;
  return (
    <>
      <Stat label={`Net worth: ${nw.accountCount} active ${nw.accountCount === 1 ? "account" : "accounts"}`} value={rp(nw.accountsTotal)} valueStyle={{ fontSize: compact ? 24 : 28 }} />
      <p className="sub" style={{ margin: "6px 0 10px" }}>Sum of all active accounts, including Savings and Investment. Archived accounts are not counted. Debts are not tracked yet, so nothing is subtracted.</p>
      {hasTrend ? <Trend points={nw.trend} /> : <p className="sub">Not enough history for a trend yet.</p>}
      {nw.trendLimitedByWindow && <p className="sub" style={{ marginTop: 6 }}>The trend covers only the months available in the loaded history (about the last 5 months).</p>}
      <div style={{ marginTop: 10, borderTop: "1px solid var(--bd)", paddingTop: 8 }}>
        {nw.assetCount > 0 ? (
          <>
            <p style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Estimated assets (current value only)</span><b>{rp(nw.assetsTotal)}</b></p>
            <p style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>Accounts + estimated assets</span><b>{rp(nw.withAssets)}</b></p>
            <p className="sub" style={{ marginTop: 4 }}>Asset values are hand-entered estimates and have no history, so the trend above shows accounts only.</p>
          </>
        ) : <p className="sub">No assets recorded. Estimated asset values (if you add any) are shown separately, as a current value only.</p>}
      </div>
      {compact && <Link prefetch={false} href="/finance" className="btn sm" style={{ marginTop: 10, alignSelf: "flex-start" }}>Open Finance <Icon name="chr" size={14} /></Link>}
    </>
  );
}
