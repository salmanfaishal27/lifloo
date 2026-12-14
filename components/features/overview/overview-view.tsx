"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp, saveLayout } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { Alert } from "@/components/ui/blocks";
import { monthLabel } from "@/lib/domain";
import { FinancialHealthWidget } from "@/components/features/finance/health/health-widget";
import { WorkWidget } from "@/components/features/work/work-view";
import { NetWorthCard } from "@/components/features/finance/net-worth-card";
import {
  ActivityWidget, BriefingWidget, CalendarWidget, FinanceWidget, FocusModeWidget, FocusWidget, GoalsWidget, HabitsWidget,
  InboxWidget, LinksWidget, PriorityWidget, refTextOf, UpcomingWidget, type WidgetCtx,
} from "./widgets";

interface WidgetDef { title: string; sub: string; span2?: boolean; optional?: boolean; render: (ctx: WidgetCtx) => ReactNode }

const DEFS: Record<string, WidgetDef> = {
  cal: { title: "Monthly Grid", sub: "Pick a date for its summary", render: (c) => <CalendarWidget ctx={c} /> },
  activity: { title: "Today's Radar", sub: "Activity summary for the selected date", render: (c) => <ActivityWidget ctx={c} /> },
  priority: { title: "Priority Tasks", sub: "Due soon and overdue", render: (c) => <PriorityWidget ctx={c} /> },
  finance: { title: "Finance Summary", sub: "This month", render: () => <FinanceWidget /> },
  networth: { title: "Net worth", sub: "All active accounts, about the last 5 months", render: () => <NetWorthCard compact /> },
  finhealth: { title: "Financial health", sub: "Status, indicators and top suggestion", render: () => <FinancialHealthWidget /> },
  habits: { title: "Habit Streaks", sub: "Today's check-ins & consistency", render: () => <HabitsWidget /> },
  goals: { title: "Active Goals", sub: "Goal & milestone progress", render: () => <GoalsWidget /> },
  upcoming: { title: "Upcoming Agenda & Bills", sub: "Next 7 days", render: () => <UpcomingWidget /> },
  focus: { title: "High-Level Focus", sub: "Top 3 for today and this week", span2: true, render: (c) => <FocusWidget ctx={c} /> },
  focusmode: { title: "Focus Mode", sub: "Today's execution priorities", render: (c) => <FocusModeWidget ctx={c} /> },
  briefing: { title: "Daily Briefing", sub: "Execution targets & key metrics", render: () => <BriefingWidget /> },
  inbox: { title: "Inbox", sub: "Quick notes to process", render: () => <InboxWidget /> },
  work: { title: "Work (Notion)", sub: "Next 5 open items by due date", optional: true, render: () => <WorkWidget /> },
  links: { title: "Favorite Links", sub: "Quick access", optional: true, render: () => <LinksWidget /> },
};

/** Widget baru yang belum ada di tata letak tersimpan (mis. Work) ditambahkan di akhir, aktif. */
const withNew = (ws: { id: string; on: boolean }[]) => [...ws, ...Object.keys(DEFS).filter((id) => !ws.some((w) => w.id === id)).map((id) => ({ id, on: true }))];

/** Contents of the Arrange Layout dialog; memakai useApp agar daftar ikut berubah setelah tiap aksi. */
function LayoutEditor({ onClose }: { onClose: () => void }) {
  const { data, repos, refresh } = useApp();
  const toast = useToast();
  const ws = withNew(data.workspace.widgets).filter((w) => w.id in DEFS);
  async function save(next: typeof ws) {
    saveLayout(next);
    await repos.workspace.update({ widgets: next });
    await refresh();
  }
  return (
    <>
      <p className="sub" style={{ marginBottom: 8 }}>Show, hide, or reorder widgets. Changes are saved automatically.</p>
      <div className="list">
        {ws.map((w, i) => (
          <div className="li" key={w.id}>
            <label className="chk grow">
              <input type="checkbox" checked={w.on} onChange={(e) => save(ws.map((x) => (x.id === w.id ? { ...x, on: e.target.checked } : x)))} />
              <span>{DEFS[w.id].title}{DEFS[w.id].optional && <> <span className="chip">optional</span></>}</span>
            </label>
            <button type="button" className="ibtn" disabled={i === 0} aria-label={`Move up ${DEFS[w.id].title}`}
              onClick={() => { const n = [...ws]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; save(n); }}><Icon name="up" size={16} /></button>
            <button type="button" className="ibtn" disabled={i === ws.length - 1} aria-label={`Move down ${DEFS[w.id].title}`}
              onClick={() => { const n = [...ws]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; save(n); }}><Icon name="down" size={16} /></button>
          </div>
        ))}
      </div>
      <div className="df" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={async () => { await save(ws.map((w) => ({ id: w.id, on: true }))); toast("Layout reset to default"); }}>Reset to default</button>
        <button type="button" className="btn pri" onClick={onClose}>Done</button>
      </div>
    </>
  );
}

/** Membuka dialog Atur Layout (dipakai Overview dan Settings). */
export function useLayoutDialog() {
  const dlg = useDialog();
  return () => dlg.open({ title: "Arrange Overview layout", nofoot: true, render: (f) => <LayoutEditor onClose={f.close} /> });
}

export function OverviewView() {
  const { data, today, month, fmt, repos, refresh, mode } = useApp();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const [focusMode, setFocusMode] = useState(false);

  const focusRefs = data.workspace.focusRefs;
  const ctx = useMemo<WidgetCtx>(() => {
    const setRefs = async (refs: string[]) => { await repos.workspace.update({ focusRefs: refs }); await refresh(); };
    return {
      date, setDate, focusRefs,
      refText: (id) => refTextOf(data, id),
      addFocus: (id) => {
        if (focusRefs.includes(id)) { toast("Already in Focus Mode", "info"); return; }
        setRefs([...focusRefs, id]);
        toast("Added to Focus Mode", "zap");
      },
      removeFocus: (id) => setRefs(focusRefs.filter((x) => x !== id)),
      clearFocus: () => setRefs([]),
    };
  }, [date, focusRefs, data, repos, refresh, toast]);

  // Id widget yang sudah tidak ada (mis. quote/vision/values dari tata letak lama) diabaikan, tidak membuat crash.
  const vis = withNew(data.workspace.widgets).filter((w) => w.on && w.id in DEFS);
  const list = focusMode ? vis.filter((w) => ["focus", "focusmode", "priority", "habits"].includes(w.id)) : vis;
  const openLayout = useLayoutDialog();

  return (
    <>
      <div className="bar2">
        <div className="live"><i />LIFLOO PERSONAL COMMAND CENTER <span>· <Icon name="check" size={12} /> Layout saved on this device</span></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={openLayout}><Icon name="layout" size={15} /> Layout</button>
          <button type="button" className={`btn ${focusMode ? "on" : ""}`} aria-pressed={focusMode} onClick={() => setFocusMode((x) => !x)}>
            <Icon name="zap" size={15} />{focusMode ? "Exit Focus Mode" : "Enter Focus Mode"}
          </button>
        </div>
      </div>
      {focusMode && <Alert kind="inf" icon="info" role="status">Focus Mode is on: showing only priorities, tasks, and habits. Other widgets are temporarily hidden.</Alert>}
      {list.length ? (
        <div className="g">
          {list.map((w) => {
            const d = DEFS[w.id];
            return <Widget key={w.id} title={d.title} sub={w.id === "finance" ? monthLabel(month, true) : d.sub} className={d.span2 ? "s2" : ""} grip>{d.render(ctx)}</Widget>;
          })}
        </div>
      ) : (
        <div className="empty">All widgets are hidden. <button type="button" className="btn sm" onClick={openLayout}>Arrange Layout</button></div>
      )}
      <footer className="sub" style={{ marginTop: 26, borderTop: "1px solid #2b2435", paddingTop: 12, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
        <span>LIFLOO · PERSONAL COMMAND CENTER</span>
        <span>{mode === "supabase" ? "Your data" : "Sample data"} · {fmt(today)}</span>
      </footer>
    </>
  );
}
