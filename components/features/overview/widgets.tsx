"use client";

import Link from "next/link";
import { useState, type DragEvent } from "react";
import { Alert, Check, Empty, Stat } from "@/components/ui/blocks";
import { Badge, BudgetBadge, PriorityBadge } from "@/components/ui/badge";
import { Icon, type IconName } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { useTaskActions } from "@/components/features/activities/use-task-actions";
import {
  addDays, budgetPercent, budgetStatus, dayOfWeek, DAY_NAMES, dueLabel, goalProgress, hasCheckin, isOverdue, isScheduled,
  accountBalance, activeAccounts, MONTHS_LONG, monthRange, rp, spentInCategory, streak, sumByKind, timeInJakarta, totalBalance,
  isSafeUrl, LINK_NAME_MAX, LINKS_MAX, TOP3_MAX, TOP3_TEXT_MAX,
  type Snapshot,
} from "@/lib/domain";
import { newUuid } from "@/lib/uuid";
import { useGoogleCalendar } from "./google-calendar";

export interface WidgetCtx {
  date: string;
  setDate: (d: string) => void;
  focusRefs: string[];
  addFocus: (id: string) => void;
  removeFocus: (id: string) => void;
  clearFocus: () => void;
  refText: (id: string) => string | null;
}

/**
 * Catatan jujur di empty state (hanya mode supabase): Tugas/Inbox bila tabel Activities belum ada (migrasi belum diterapkan),
 * Agenda bila tabelnya tak tersedia. Top 3, Links, Focus tersimpan di database -> tanpa catatan.
 */
export function NotSaved({ what = "Tasks" }: { what?: string }) {
  const { mode, data } = useApp();
  if (mode !== "supabase") return null;
  if (what === "Agenda" && data.modules?.agenda === false) return <>The agenda database is not available.</>;
  if ((what === "Tasks" || what === "Inbox") && data.modules?.activities === false) return <>The Activities database is not set up yet.</>;
  return null;
}

export const refTextOf = (data: Snapshot, ref: string): string | null => {
  const t3 = [...data.workspace.top3.day, ...data.workspace.top3.week].find((x) => x[0] === ref);
  if (t3) return t3[1];
  return data.tasks.find((t) => t.id === ref)?.title ?? null;
};

/* ---------- Monthly Grid ---------- */
export function CalendarWidget({ ctx }: { ctx: WidgetCtx }) {
  const { data, today } = useApp();
  const [calM, setCalM] = useState(ctx.date.slice(0, 7));
  const [y, m] = calM.split("-").map(Number);
  const lead = (dayOfWeek(`${calM}-01`) + 6) % 7;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const google = useGoogleCalendar(calM);
  const picked = google.events.filter((e) => e.date === ctx.date);
  const shift = (n: number) => setCalM(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(<span key={`l${i}`} />);
  for (let d = 1; d <= dim; d++) {
    const ds = `${calM}-${String(d).padStart(2, "0")}`;
    const ev = data.agenda.some((a) => a.date === ds) || data.tasks.some((t) => t.dueDate === ds && t.status !== "Done") || data.bills.some((b) => b.dueDate === ds && !b.paid);
    const gc = google.events.some((e) => e.date === ds);
    cells.push(
      <button key={ds} type="button" className={`cd ${ds === today ? "td" : ""}`} aria-pressed={ds === ctx.date} onClick={() => ctx.setDate(ds)}
        aria-label={`${d} ${MONTHS_LONG[m - 1]} ${y}${ds === today ? ", today" : ""}${ev ? ", has events" : ""}${gc ? ", has Google Calendar events" : ""}`}>
        {d}{ev && <i />}{gc && <em />}
      </button>,
    );
  }
  return (
    <>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <b>{MONTHS_LONG[m - 1]} {y}</b>
          <span>
            <button type="button" className="ibtn" onClick={() => shift(-1)} aria-label="Previous month"><Icon name="chl" size={16} /></button>
            <button type="button" className="ibtn" onClick={() => shift(1)} aria-label="Next month"><Icon name="chr" size={16} /></button>
          </span>
        </div>
        <div className="cal">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => <span key={x} className="dn">{x}</span>)}
          {cells}
        </div>
      </div>
      <p className="sub" style={{ marginTop: 10 }}><Icon name="dot" size={10} /> A small dot means an event, task, or bill is due. Selected: <ExtFmt d={ctx.date} /></p>
      {google.failed && <p className="sub" role="status" style={{ marginTop: 6 }}><Icon name="alert" size={13} /> Google Calendar could not be loaded. LIFLOO data is unaffected.</p>}
      {google.events.length > 0 && ctx.date.startsWith(calM) && (
        <>
          <h3 className="gcal-head"><em />Google Calendar</h3>
          <div className="list">
            {picked.map((e, i) => (
              <div className="li" key={i}>
                <span className="sub gcal-time">{e.time}</span>
                <div className="grow"><div className="t">{e.title}</div></div>
              </div>
            ))}
            {!picked.length && <p className="sub">No Google events on this date.</p>}
          </div>
        </>
      )}
    </>
  );
}
function ExtFmt({ d }: { d: string }) {
  const { fmt } = useApp();
  return <b>{fmt(d)}</b>;
}

/* ---------- Radar Hari Ini ---------- */
export function ActivityWidget({ ctx }: { ctx: WidgetCtx }) {
  const { data, today, fmt, checkinSet } = useApp();
  const d = ctx.date;
  const ev = data.agenda.filter((a) => a.date === d);
  const tk = data.tasks.filter((t) => t.dueDate === d && t.status !== "Done");
  const hb = data.habits.filter((h) => !h.archived && isScheduled(h, d));
  const hd = hb.filter((h) => hasCheckin(h, d, checkinSet)).length;
  return (
    <>
      <div className="sub" style={{ marginBottom: 8, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ color: "var(--tx)" }}>{DAY_NAMES[dayOfWeek(d)]}, {fmt(d)}</b>
        {d !== today ? <button type="button" className="btn sm" onClick={() => ctx.setDate(today)}>Back to today</button> : <Badge kind="ac">Today</Badge>}
      </div>
      <div className="list">
        {ev.map((e) => (
          <div className="li" key={e.id}>
            <span className="sub" style={{ width: 44 }}>{e.time}</span>
            <Icon name={e.done ? "check" : "clock"} size={15} />
            <div className="grow"><div className="t">{e.title}</div></div>
            {e.done ? <Badge kind="ok" icon="check">Done</Badge> : <Badge kind="mu">Upcoming</Badge>}
          </div>
        ))}
        {tk.map((t) => (
          <div className="li" key={t.id}>
            <span className="sub" style={{ width: 44 }}>Task</span><Icon name="tasks" size={15} />
            <div className="grow"><div className="t">{t.title}</div></div><PriorityBadge value={t.priority} />
          </div>
        ))}
        {!ev.length && !tk.length && <Empty>No events or tasks on this date.</Empty>}
      </div>
      <p className="sub" style={{ marginTop: 8 }}><Icon name="flame" size={13} /> Scheduled habits: {hb.length} · checked in: {hd}</p>
    </>
  );
}

/* ---------- Tugas Prioritas ---------- */
export function PriorityWidget({ ctx }: { ctx: WidgetCtx }) {
  const { data, today } = useApp();
  const { toggleDone } = useTaskActions();
  const od = data.tasks.filter((t) => isOverdue(t, today));
  const l = data.tasks.filter((t) => t.status !== "Done")
    .sort((a, b) => Number(isOverdue(b, today)) - Number(isOverdue(a, today)) || (a.dueDate || "9").localeCompare(b.dueDate || "9")).slice(0, 5);
  return (
    <>
      {od.length > 0 && <Alert role="status" style={{ marginBottom: 8 }}><b>{od.length} overdue {od.length === 1 ? "task" : "tasks"}.</b> Complete or reschedule.</Alert>}
      <div className="list">
        {l.map((t) => (
          <div className="li drag" draggable key={t.id} onDragStart={dragStart(t.id)}>
            <Check on={false} label={`Complete task: ${t.title}`} onToggle={() => toggleDone(t.id)} />
            <div className="grow">
              <div className="t">{t.title}</div>
              <div className="s">{isOverdue(t, today) ? <Badge kind="er" icon="alert">{dueLabel(t.dueDate, false, today, data.workspace.prefs.dateFormat)}</Badge> : dueLabel(t.dueDate, false, today, data.workspace.prefs.dateFormat)} · {t.area}</div>
            </div>
            <PriorityBadge value={t.priority} />
            <button type="button" className="ibtn" onClick={() => ctx.addFocus(t.id)} aria-label={`Add to Focus Mode: ${t.title}`} title="Add to Focus Mode"><Icon name="zap" size={16} /></button>
          </div>
        ))}
        {!l.length && <Empty>{data.tasks.length ? "All tasks are done." : <>No tasks yet. <NotSaved /></>}</Empty>}
      </div>
      <Link prefetch={false} href="/activities" className="btn sm" style={{ marginTop: 8, alignSelf: "flex-start" }}>View all tasks <Icon name="chr" size={14} /></Link>
    </>
  );
}

const dragStart = (id: string) => (e: DragEvent) => {
  e.dataTransfer.setData("text/plain", id);
  e.dataTransfer.effectAllowed = "move";
};

/* ---------- Ringkasan Keuangan ---------- */
export function FinanceWidget() {
  const { data, month: m } = useApp();
  const r = monthRange(m);
  const inc = sumByKind(data.transactions, "income", r), ex = sumByKind(data.transactions, "expense", r);
  const total = totalBalance(data.accounts, data.transactions);
  const buds = data.budgets.filter((b) => b.month === m);
  const bt = buds.reduce((a, b) => a + b.amount, 0);
  const bs = buds.reduce((a, b) => a + spentInCategory(data.transactions, b.category, m), 0);
  const p = budgetPercent(bs, bt);
  const st = budgetStatus(p);
  return (
    <>
      <Stat label={`Total balance (${activeAccounts(data.accounts).length} ${activeAccounts(data.accounts).length === 1 ? "account" : "accounts"})`} value={rp(total)} style={{ marginBottom: 10 }} valueStyle={{ fontSize: 24 }} />
      <div className="stats" style={{ marginBottom: 12 }}>
        <Stat label="Income" value={`+ ${rp(inc)}`} valueStyle={{ color: "var(--ok)" }} />
        <Stat label="Expenses" value={ex < 0 ? `+ ${rp(-ex)}` : `− ${rp(ex)}`} />
      </div>
      <Metric label={`Budget used: ${rp(bs)} of ${rp(bt)}`} value={`${Math.round(p)}%`} pct={p} kind={st.level === "melebihi" ? "er" : st.level === "hampir" ? "wn" : ""} />
      <p className="sub" style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 5 }}><BudgetBadge status={st} /></p>
      <Link prefetch={false} href="/finance" className="btn sm" style={{ marginTop: 10, alignSelf: "flex-start" }}>Open Finance <Icon name="chr" size={14} /></Link>
    </>
  );
}

/* ---------- Habit Streaks ---------- */
export function HabitsWidget() {
  const { data, today, repos, refresh, checkinSet } = useApp();
  const toast = useToast();
  const hs = data.habits.filter((h) => !h.archived);
  const sched = hs.filter((h) => isScheduled(h, today));
  const done = sched.filter((h) => hasCheckin(h, today, checkinSet)).length;
  async function toggle(id: string) {
    const h = data.habits.find((x) => x.id === id)!;
    if (!isScheduled(h, today)) return;
    if (hasCheckin(h, today, checkinSet)) {
      await repos.checkins.remove(id, today);
      await refresh();
      toast(`Check-in undone: ${h.name}`, "info");
    } else {
      await repos.checkins.add({ habitId: id, date: today, note: "", time: timeInJakarta() });
      await refresh();
      // streak setelah check-in: hitung dengan himpunan yang sudah ditambah
      const s = streak(h, new Set([...checkinSet, `${id}|${today}`]), today);
      toast(`${h.name} checked in · ${s}-day streak`, "flame");
    }
  }
  return (
    <>
      {!hs.length && <Empty>No habits yet. <Link prefetch={false} href="/habits" className="btn sm">Create your first habit</Link></Empty>}
      <div className="hg">
        {hs.map((h) => {
          const sc = isScheduled(h, today), c = hasCheckin(h, today, checkinSet), st = streak(h, checkinSet, today);
          return (
            <button key={h.id} type="button" className={`hb ${c ? "dn" : ""}`} onClick={() => toggle(h.id)} disabled={!sc} style={!sc ? { opacity: 0.7, cursor: "default" } : undefined}
              aria-pressed={c} aria-label={`${h.name}: ${st}-day streak, ${!sc ? "not scheduled today" : c ? "checked in" : "not checked in"}`}>
              <span style={{ display: "flex", gap: 4, alignItems: "center" }}><Icon name="flame" size={14} /><b>{st}</b></span>
              <span>{h.name}</span>
              <small>{!sc ? "Off today" : c ? "✓ Done" : "Pending"}</small>
            </button>
          );
        })}
      </div>
      <div style={{ marginTop: 12 }}><Metric label="Today's check-ins" value={`${done} / ${sched.length}`} pct={sched.length ? (done / sched.length) * 100 : 0} /></div>
      <p className="sub" style={{ marginTop: 8 }}>Tap a habit to check in for today. Tap again to undo.</p>
    </>
  );
}

/* ---------- Tujuan Aktif ---------- */
export function GoalsWidget() {
  const { data, fmt } = useApp();
  const gs = data.goals.filter((g) => g.status === "Active");
  const bal = (id?: string) => { const a = data.accounts.find((x) => x.id === id); return a ? accountBalance(a, data.transactions) : undefined; };
  return (
    <>
      <div className="list">
        {gs.map((g) => {
          const p = goalProgress(g, bal(g.linkedAccountId));
          return (
            <div className="li" key={g.id} style={{ flexDirection: "column", alignItems: "stretch", gap: 5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ fontSize: 13.5 }}>{g.name}</b><b>{p.pct}%</b></div>
              <div className="bar" role="progressbar" aria-label={`${g.name} progress`} aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p.pct}%` }} /></div>
              <div className="s">{p.label} · target {fmt(g.dueDate)}</div>
            </div>
          );
        })}
        {!gs.length && <Empty>No active goals yet. <Link prefetch={false} href="/goals" className="btn sm">Create a goal</Link></Empty>}
      </div>
      <Link prefetch={false} href="/goals" className="btn sm" style={{ marginTop: 8, alignSelf: "flex-start" }}>Open Goals <Icon name="chr" size={14} /></Link>
    </>
  );
}

/* ---------- Agenda & Tagihan Mendatang ---------- */
export function UpcomingWidget() {
  const { data, today, fmt } = useApp();
  const it: { d: string; icon: IconName; t: string; s: string; k: string; late?: boolean }[] = [];
  for (let i = 0; i <= 7; i++) {
    const d = addDays(today, i);
    data.agenda.filter((a) => a.date === d).forEach((e) => { if (!(i === 0 && e.done)) it.push({ d, icon: "cal", t: e.title, s: e.time, k: "Agenda" }); });
  }
  data.bills.filter((b) => !b.paid && b.dueDate <= addDays(today, 14)).forEach((b) => it.push({ d: b.dueDate, icon: "receipt", t: b.name, s: rp(b.amount), k: "Bill", late: b.dueDate < today }));
  it.sort((a, b) => a.d.localeCompare(b.d));
  return (
    <div className="list">
      {it.slice(0, 7).map((x, i) => (
        <div className="li" key={i}>
          <Icon name={x.icon} size={16} />
          <div className="grow"><div className="t">{x.t}</div><div className="s">{x.k} · {x.d === today ? "Today" : fmt(x.d)} · {x.s}</div></div>
          {x.late && <Badge kind="er" icon="alert">Overdue</Badge>}
        </div>
      ))}
      {!it.length && <Empty>No upcoming bills in the next 2 weeks. <NotSaved what="Agenda" /></Empty>}
    </div>
  );
}

/* ---------- High-Level Focus ---------- */
type T3Key = "day" | "week";
function Top3Input({ id, value, label, k }: { id: string; value: string; label: string; k: T3Key }) {
  const { data, repos, refresh } = useApp();
  const [v, setV] = useState(value);
  return (
    <input className="in" value={v} aria-label={label} maxLength={TOP3_TEXT_MAX} onChange={(e) => setV(e.target.value)}
      onBlur={async () => {
        if (v === value) return;
        const t = data.workspace.top3;
        await repos.workspace.update({ top3: { ...t, [k]: t[k].map((x): [string, string] => (x[0] === id ? [x[0], v.trim()] : x)) } });
        await refresh();
      }} />
  );
}
function Top3Add({ k, title }: { k: T3Key; title: string }) {
  const { data, repos, refresh } = useApp();
  const [text, setText] = useState("");
  const t = data.workspace.top3;
  if (t[k].length >= TOP3_MAX) return null;
  return (
    <form style={{ display: "flex", gap: 8 }} onSubmit={async (e) => {
      e.preventDefault();
      const v = text.trim();
      if (!v) return;
      await repos.workspace.update({ top3: { ...t, [k]: [...t[k], [newUuid(), v]] } });
      await refresh();
      setText("");
    }}>
      <label className="sr" htmlFor={`t3-${k}`}>{`Add ${title} priority`}</label>
      <input id={`t3-${k}`} className="in" placeholder="Add a priority…" value={text} maxLength={TOP3_TEXT_MAX} onChange={(e) => setText(e.target.value)} />
      <button className="btn" type="submit" aria-label={`Add ${title} priority`}><Icon name="plus" size={16} /></button>
    </form>
  );
}
/** Rentang pekan berjalan (Senin–Minggu) dari `today`, mis. "7 Dec 2026 – 13 Dec 2026" sesuai format pengguna. */
export function weekLabel(today: string, fmt: (d: string) => string): string {
  const mon = addDays(today, -((dayOfWeek(today) + 6) % 7));
  return `${fmt(mon)} – ${fmt(addDays(mon, 6))}`;
}
export function FocusWidget({ ctx }: { ctx: WidgetCtx }) {
  const { data, today, fmt, repos, refresh } = useApp();
  const col = (title: string, sub: string, icon: IconName, key: "day" | "week") => (
    <div className="top3">
      <h3><span style={{ color: "var(--ac2)" }}><Icon name={icon} size={16} /></span>{title}<span className="sub" style={{ marginLeft: "auto", fontWeight: 400 }}>{sub}</span></h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {!data.workspace.top3[key].length && <div className="empty">No priorities yet. Add up to {TOP3_MAX} below.</div>}
        {data.workspace.top3[key].map((x, i) => (
          <div className="drag" style={{ display: "flex", gap: 8, alignItems: "center" }} draggable key={x[0]} onDragStart={dragStart(x[0])}>
            <span className="num">{i + 1}</span>
            <Top3Input id={x[0]} value={x[1]} k={key} label={`${title} priority ${i + 1}`} />
            <button type="button" className="ibtn" onClick={() => ctx.addFocus(x[0])} aria-label={`Add priority ${i + 1} to Focus Mode`} title="Send to Focus Mode"><Icon name="zap" size={16} /></button>
            <button type="button" className="ibtn" aria-label={`Remove priority ${i + 1}`} onClick={async () => {
              const t = data.workspace.top3;
              await repos.workspace.update({ top3: { ...t, [key]: t[key].filter((y) => y[0] !== x[0]) }, focusRefs: data.workspace.focusRefs.filter((r) => r !== x[0]) });
              await refresh();
            }}><Icon name="x" size={15} /></button>
          </div>
        ))}
        <Top3Add k={key} title={title.toLowerCase()} />
      </div>
    </div>
  );
  return (
    <>
      <div className="cols" style={{ marginTop: 2 }}>
        {col("TODAY'S TOP 3", fmt(today), "target", "day")}
        {col("THIS WEEK'S TOP 3", weekLabel(today, fmt), "cal", "week")}
      </div>
      <p className="sub" style={{ marginTop: 10 }}>Edit the text directly. Drag a priority into Focus Mode, or press the lightning icon (no-drag alternative).</p>
    </>
  );
}

/* ---------- Focus Mode ---------- */
export function FocusModeWidget({ ctx }: { ctx: WidgetCtx }) {
  const [over, setOver] = useState(false);
  const f = ctx.focusRefs.filter((r) => ctx.refText(r));
  return (
    <>
      <div className={`drop ${over ? "over" : ""}`} aria-label="Focus Mode area"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData("text/plain"); if (id && ctx.refText(id)) ctx.addFocus(id); }}>
        {f.length ? f.map((r) => (
          <div className="fi" key={r}>
            <Icon name="target" size={14} /><span style={{ flex: 1 }}>{ctx.refText(r)}</span>
            <button type="button" className="ibtn" onClick={() => ctx.removeFocus(r)} aria-label={`Remove from Focus Mode: ${ctx.refText(r)}`}><Icon name="x" size={15} /></button>
          </div>
        )) : <div className="empty" style={{ margin: "auto" }}>Drag a priority here<br />or press the lightning icon on a priority.</div>}
      </div>
      <div className="sub" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
        <span>{f.length} focus {f.length === 1 ? "item" : "items"}</span>
        <button type="button" className="btn sm" onClick={ctx.clearFocus}>Clear</button>
      </div>
    </>
  );
}

/* ---------- Daily Briefing ---------- */
export function BriefingWidget() {
  const { data, today, checkinSet } = useApp();
  const tt = data.tasks.filter((t) => t.dueDate === today);
  const td = tt.filter((t) => t.status === "Done").length;
  const sched = data.habits.filter((h) => !h.archived && isScheduled(h, today));
  const hd = sched.filter((h) => hasCheckin(h, today, checkinSet)).length;
  const id = data.inbox.filter((x) => x.done).length;
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Metric label="Tasks due today completed" value={`${td} / ${tt.length}`} pct={tt.length ? (td / tt.length) * 100 : 0} />
        <Metric label="Habit check-ins" value={`${hd} / ${sched.length}`} pct={sched.length ? (hd / sched.length) * 100 : 0} />
        <Metric label="Inbox processed" value={`${id} / ${data.inbox.length}`} pct={data.inbox.length ? (id / data.inbox.length) * 100 : 0} />
      </div>
      <div className="card" style={{ marginTop: 12, fontSize: 12.5, color: "#e4e2d8" }}>Pick three outcomes that make today meaningful. Protect their time before adding other tasks.</div>
    </>
  );
}

/* ---------- Inbox ---------- */
export function InboxWidget() {
  const { data, repos, refresh, today, fmt } = useApp();
  const toast = useToast();
  const [text, setText] = useState("");
  const act = async (fn: () => Promise<unknown>) => { await fn(); await refresh(); };
  /** Satu RPC atomik (tugas + inbox selesai); kunci dibuat per klik dan dipakai ulang bila jaringan mengulang. */
  async function toTask(id: string) {
    const due = addDays(today, 3);
    await repos.inbox.process(id, { priority: "Medium", dueDate: due, area: "Work", opId: newUuid() });
    await refresh();
    toast(`Converted to a task due ${fmt(due)}`);
  }
  return (
    <>
      <div className="list">
        {data.inbox.map((x) => (
          <div className={`li ${x.done ? "done" : ""}`} key={x.id}>
            {x.processedTaskId
              ? <span className="hit" title="Converted to a task"><Icon name="check" size={16} /></span>
              : <Check on={x.done} label={`Mark as processed: ${x.title}`} onToggle={() => act(() => repos.inbox.update(x.id, { done: !x.done }))} />}
            <span className="grow t">{x.title}</span>
            {!x.processedTaskId && <button type="button" className="ibtn" onClick={() => toTask(x.id)} aria-label={`Convert to task: ${x.title}`} title="Convert to task"><Icon name="tasks" size={15} /></button>}
            <button type="button" className="ibtn" onClick={() => act(() => repos.inbox.remove(x.id))} aria-label={`Delete: ${x.title}`}><Icon name="x" size={15} /></button>
          </div>
        ))}
        {!data.inbox.length && <Empty>Inbox is empty. <NotSaved what="Inbox" /></Empty>}
      </div>
      <form style={{ display: "flex", gap: 8, marginTop: 10 }} onSubmit={async (e) => {
        e.preventDefault();
        const v = text.trim();
        if (!v) return;
        await repos.inbox.create({ title: v, done: false, opId: newUuid() });
        await refresh();
        setText("");
      }}>
        <label className="sr" htmlFor="inb">Add inbox item</label>
        <input id="inb" className="in" placeholder="Add item…" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
        <button className="btn" type="submit" aria-label="Add inbox item"><Icon name="plus" size={16} /></button>
      </form>
    </>
  );
}

/* ---------- Favorite Links ---------- */
export function LinksWidget() {
  const { data, repos, refresh } = useApp();
  const toast = useToast();
  const [text, setText] = useState("");
  const links = data.workspace.links;
  return (
    <>
      {!links.length && <Empty>No links yet. <NotSaved what="Links" /></Empty>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {links.map((l, i) => (
          <div className="lk" key={`${l[0]}${i}`}>
            <Icon name="link" size={14} />
            <a href={l[1]} target="_blank" rel="noreferrer">{l[0]}<span className="sr"> (opens in a new tab)</span></a>
            <button type="button" className="ibtn" onClick={async () => { await repos.workspace.update({ links: links.filter((_, j) => j !== i) }); await refresh(); }} aria-label={`Remove link ${l[0]}`}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
      <form style={{ display: "flex", gap: 8, marginTop: 10 }} onSubmit={async (e) => {
        e.preventDefault();
        const v = text.trim();
        if (!v) return;
        const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
        if (!isSafeUrl(url)) { toast("Enter a valid web address, for example example.com.", "alert"); return; }
        if (links.length >= LINKS_MAX) { toast(`You can keep at most ${LINKS_MAX} links.`, "alert"); return; }
        await repos.workspace.update({ links: [...links, [new URL(url).host.slice(0, LINK_NAME_MAX), url]] });
        await refresh();
        setText("");
      }}>
        <label className="sr" htmlFor="lkn">Add link</label>
        <input id="lkn" className="in" placeholder="Site name or URL" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn" type="submit" aria-label="Add link"><Icon name="plus" size={16} /></button>
      </form>
    </>
  );
}
