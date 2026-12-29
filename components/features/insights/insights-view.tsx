"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Alert, Empty, PageHead, Stat, Tabs, Widget } from "@/components/ui/blocks";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { LoanNote, SharedRow } from "@/components/features/finance/loan-note";
import { ReviewView } from "./review-view";
import {
  accountBalance, addDays, adherenceInRange, diffDays, expenseByCategory, goalProgress, inRange, isOverdue, isValidDate, loanTotals, moodAverage, prevMonth, rp, sumByKind,
  type DateRange,
} from "@/lib/domain";

type RangeKey = "7" | "30" | "bulan" | "lalu" | "kustom";
type SrcKey = "tx" | "task" | "hab" | "goal" | "jr";
const NAMES: Record<SrcKey, string> = { tx: "Transactions", task: "Tasks", hab: "Habits", goal: "Goals", jr: "Journal" };

export function InsightsView() {
  const [tab, setTab] = useState<"summary" | "review">("summary");
  return (
    <>
      <Tabs label="Insights views" value={tab} onChange={setTab} tabs={[{ key: "summary", label: "Summary" }, { key: "review", label: "Review" }]} />
      {tab === "review" ? <ReviewView /> : <SummaryView />}
    </>
  );
}

function SummaryView() {
  const { data, today, month, fmt, checkinSet } = useApp();
  const [rk, setRk] = useState<RangeKey>("bulan");
  const [custom, setCustom] = useState<[string, string]>([`${month}-01`, today]);
  const [src, setSrc] = useState<Record<SrcKey, boolean>>({ tx: true, task: true, hab: true, goal: true, jr: true });

  const r: DateRange = rk === "7" ? [addDays(today, -6), today] : rk === "30" ? [addDays(today, -29), today] : rk === "bulan" ? [`${month}-01`, today] : rk === "lalu" ? [`${prevMonth(month)}-01`, `${prevMonth(month)}-31`] : custom;
  const bad = !isValidDate(r[0]) || !isValidDate(r[1]) || r[0] > r[1];
  const days = bad ? 0 : diffDays(r[1], r[0]) + 1;
  const editDate = (i: 0 | 1, v: string) => { const next: [string, string] = [r[0], r[1]]; next[i] = v; setCustom(next); setRk("kustom"); };

  const bals = (id?: string) => { const a = data.accounts.find((x) => x.id === id); return a ? accountBalance(a, data.transactions) : undefined; };
  const sections: React.ReactNode[] = [];
  if (!bad) {
    if (src.tx) {
      const inc = sumByKind(data.transactions, "income", r), ex = sumByKind(data.transactions, "expense", r);
      const loans = loanTotals(data.transactions, r), spent = ex + loans.shared; // bagian kategori dihitung sebelum patungan yang diganti
      const top = expenseByCategory(data.transactions, r).slice(0, 4);
      const n = data.transactions.filter((t) => inRange(t.date, r)).length;
      sections.push(
        <Widget key="tx" title="Finance" sub={`${n} ${n === 1 ? "transaction" : "transactions"} · transfers and loans not counted`}>
          <div className="stats" style={{ marginBottom: 12 }}><Stat label="Income" value={rp(inc)} /><Stat label="Expenses" value={rp(ex)} /><Stat label="Net cash flow" value={rp(inc - ex)} /></div>
          <LoanNote x={{ ...loans, shared: 0 }} />
          {top.length ? <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{top.map(({ category: c, amount: v }) => <Metric key={c} label={`${c} (${rp(v)})`} value={`${Math.round((v / spent) * 100)}%`} pct={(v / spent) * 100} />)}</div> : <Empty>No expenses in this period.</Empty>}
          <SharedRow shared={loans.shared} />
        </Widget>,
      );
    }
    if (src.task) {
      const due = data.tasks.filter((t) => t.dueDate && inRange(t.dueDate, r));
      const dn = due.filter((t) => t.status === "Done");
      const dd = data.tasks.filter((t) => t.doneOn && inRange(t.doneOn, r)).length;
      const od = data.tasks.filter((t) => isOverdue(t, today) && inRange(t.dueDate, r)).length;
      sections.push(
        <Widget key="task" title="Tasks" sub="Completion against tasks that fell due">
          <div className="stats" style={{ marginBottom: 12 }}><Stat label="Due" value={due.length} /><Stat label="Done" value={dn.length} /><Stat label="Overdue" value={od} /></div>
          <Metric label="Task completion rate" value={due.length ? `${Math.round((dn.length / due.length) * 100)}%` : "–"} pct={due.length ? (dn.length / due.length) * 100 : 0} />
          <p className="sub" style={{ marginTop: 8 }}>{dd} {dd === 1 ? "task" : "tasks"} completed in this period.</p>
        </Widget>,
      );
    }
    if (src.hab) {
      const rows = data.habits.filter((h) => !h.archived).map((h) => ({ h, a: adherenceInRange(h, checkinSet, r, today) }));
      const tot = rows.reduce((a, x) => a + x.a.scheduled, 0), ch = rows.reduce((a, x) => a + x.a.done, 0);
      sections.push(
        <Widget key="hab" title="Habits" sub="Check-ins versus schedule">
          <Metric label={`Average adherence (${ch} of ${tot} scheduled)`} value={tot ? `${Math.round((ch / tot) * 100)}%` : "–"} pct={tot ? (ch / tot) * 100 : 0} />
          <div className="list" style={{ marginTop: 8 }}>
            {rows.map((x) => <div className="li" key={x.h.id}><span className="grow t">{x.h.name}</span><span className="sub">{x.a.done}/{x.a.scheduled}</span><b style={{ width: 44, textAlign: "right" }}>{x.a.pct}%</b></div>)}
          </div>
        </Widget>,
      );
    }
    if (src.goal) {
      const act = data.goals.filter((g) => g.status === "Active");
      const mdone = data.goals.flatMap((g) => g.milestones).filter((m) => m.done && m.doneOn && inRange(m.doneOn, r)).length;
      sections.push(
        <Widget key="goal" title="Goals" sub={`Status as of ${fmt(r[1])}`}>
          <div className="stats" style={{ marginBottom: 10 }}><Stat label="Active goals" value={act.length} /><Stat label="Milestones done in period" value={mdone} /></div>
          <div className="list">{act.map((g) => <div className="li" key={g.id}><span className="grow t">{g.name}</span><b>{goalProgress(g, bals(g.linkedAccountId)).pct}%</b></div>)}</div>
        </Widget>,
      );
    }
    if (src.jr) {
      const e = data.journal.filter((j) => inRange(j.date, r));
      const mv = e.filter((j) => j.mood);
      const av = moodAverage(e) ?? 0;
      sections.push(
        <Widget key="jr" title="Journal & mood" sub="Calculated locally, never sent to outside services">
          <div className="stats"><Stat label="Entries" value={e.length} /><Stat label="Average mood" value={mv.length ? `${av.toFixed(1)} / 5` : "–"} /></div>
        </Widget>,
      );
    }
  }

  return (
    <>
      <PageHead sub="Period summary. Every report states its date range and data sources." />
      <section className="w" style={{ marginBottom: 16 }} aria-label="Report filters">
        <div className="fbar" style={{ marginBottom: 10 }}>
          <div className="chips" role="group" aria-label="Period">
            {([["7", "7 days"], ["30", "30 days"], ["bulan", "This month"], ["lalu", "Last month"], ["kustom", "Custom"]] as [RangeKey, string][]).map(([k, l]) => (
              <button key={k} type="button" className={`btn sm ${rk === k ? "on" : ""}`} aria-pressed={rk === k} onClick={() => { if (k === "kustom") setCustom([r[0], r[1]]); setRk(k); }}>{l}</button>
            ))}
          </div>
        </div>
        <div className="row2">
          <div className="fld"><label htmlFor="ifrom">From date</label><input id="ifrom" className="in" type="date" value={r[0]} onChange={(e) => editDate(0, e.target.value)} /></div>
          <div className="fld"><label htmlFor="ito">To date</label><input id="ito" className="in" type="date" value={r[1]} onChange={(e) => editDate(1, e.target.value)} /></div>
        </div>
        <div className="lbl" style={{ marginBottom: 4 }}>Data sources</div>
        <div className="chips" style={{ gap: 12 }}>
          {(Object.keys(NAMES) as SrcKey[]).map((k) => (
            <label key={k} className="chk"><input type="checkbox" checked={src[k]} onChange={(e) => setSrc({ ...src, [k]: e.target.checked })} /> {NAMES[k]}</label>
          ))}
        </div>
      </section>
      {bad
        ? <Alert role="alert">Invalid date range. Fill in both dates and make sure the start date is not after the end date.</Alert>
        : <Alert kind="inf" icon="info" role="status"><b>Period {fmt(r[0])} – {fmt(r[1])}</b> ({days} {days === 1 ? "day" : "days"}) · Data sources: {(Object.keys(NAMES) as SrcKey[]).filter((k) => src[k]).map((k) => NAMES[k]).join(", ") || "none selected"}. Figures are calculated from data in LIFLOO; there is no single &quot;quality of life&quot; score.</Alert>}
      {!bad && data.history?.truncated && r[0] < data.history.windowStart && (
        <Alert kind="wn" icon="alert" role="status" style={{ marginTop: 10 }}>Transactions are loaded from {fmt(data.history.windowStart)} onward, so Finance figures for periods that start earlier are incomplete. Open Finance › Transactions to browse older history.</Alert>
      )}
      {!Object.values(src).some(Boolean) ? <Empty>Select at least one data source.</Empty> : <div className="g">{sections}</div>}
      <div style={{ marginTop: 16 }} />
      <Widget title="Finance Assistant" sub="Optional · opt-in" right={<Badge kind="mu" icon="lock">Opt-in</Badge>}>
        <p style={{ color: "#e4e2d8" }}>Open the sparkle button in the header to ask questions about your finances. It is read-only: it <b>cannot create, change, or delete data</b>. Core features work without it.</p>
        <Link prefetch={false} href="/settings?tab=priv" className="btn sm" style={{ marginTop: 10, alignSelf: "flex-start" }}>Manage permissions in Settings</Link>
      </Widget>
    </>
  );
}
