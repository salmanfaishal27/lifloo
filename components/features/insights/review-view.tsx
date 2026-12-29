"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Empty, Stat, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { LoanNote, SharedRow } from "@/components/features/finance/loan-note";
import { useToast } from "@/components/providers/toast";
import {
  buildReview, formatDate, monthLabel, monthOf, reviewPeriod, rp, shiftReviewPeriod, type Delta, type Review, type ReviewInput, type ReviewKind, type ReviewPeriod,
} from "@/lib/domain";
import { loadDraft, sameReflection, storeDraft } from "@/lib/review/draft";
import { browserStorage } from "@/lib/showcase/store";
import { findReflection, loadReviewInput, reflectionFromText, saveReflection, type Reflection } from "@/lib/review/load";

/** Panah ▲▼ + teks (bukan hanya warna). Netral: naik tidak selalu baik (mis. pengeluaran). */
function Change({ d, unit = "", prevLabel = "previous period" }: { d: Delta | null; unit?: string; prevLabel?: string }) {
  if (!d) return <span className="sub">vs {prevLabel}: n/a</span>;
  const icon = d.dir === "up" ? "up" : d.dir === "down" ? "down" : "eq";
  const word = d.dir === "up" ? "Up" : d.dir === "down" ? "Down" : "No change";
  const amount = d.dir === "flat" ? "" : unit ? ` ${Math.abs(d.diff)}${unit}` : ` ${d.pct === null ? "(no baseline)" : `${Math.abs(d.pct)}%`}`;
  return <span className="sub" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Icon name={icon} size={12} />{word}{amount} vs {prevLabel}</span>;
}

const NA = (reason: string) => <Empty>{reason}</Empty>;
const rangeText = (r: Review, fmt: (d: string) => string) => `${fmt(r.range[0])} – ${fmt(r.range[1])}`;

function periodTitle(p: ReviewPeriod, fmt: (d: string) => string): string {
  return p.kind === "weekly" ? `Week ${p.key.slice(5)} · ${fmt(p.start)} – ${fmt(p.end)}` : `${monthLabel(monthOf(p.start), true)} · ${fmt(p.start)} – ${fmt(p.end)}`;
}

export function ReviewView() {
  const { data, repos, today, fmt } = useApp();
  const [kind, setKind] = useState<ReviewKind>("weekly");
  const [offset, setOffset] = useState(0); // 0 = periode berjalan, -1 = sebelumnya …
  const current = useMemo(() => reviewPeriod(kind, today, today), [kind, today]);
  const period = useMemo(() => (offset === 0 ? current : shiftReviewPeriod(current, offset, today)), [current, offset, today]);
  const [input, setInput] = useState<ReviewInput | null>(null);

  useEffect(() => {
    let live = true;
    setInput(null);
    loadReviewInput(repos, data, period, today).then((i) => { if (live) setInput(i); }, () => { /* tidak melempar: bagian ditandai tidak tersedia */ });
    return () => { live = false; };
  }, [repos, data, period, today]);

  const review = useMemo(() => (input ? buildReview(period, input, today) : null), [input, period, today]);
  const f = (d: string) => fmt(d);
  const presets: [string, ReviewKind, number][] = [["This week", "weekly", 0], ["Last week", "weekly", -1], ["This month", "monthly", 0], ["Last month", "monthly", -1]];

  return (
    <>
      <section className="w" style={{ marginBottom: 16 }} aria-label="Review period">
        <div className="chips" role="group" aria-label="Review period presets" style={{ marginBottom: 10 }}>
          {presets.map(([l, k, o]) => (
            <button key={l} type="button" className={`btn sm ${kind === k && offset === o ? "on" : ""}`} aria-pressed={kind === k && offset === o} onClick={() => { setKind(k); setOffset(o); }}>{l}</button>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button type="button" className="btn sm" aria-label={`Previous ${kind === "weekly" ? "week" : "month"}`} onClick={() => setOffset(offset - 1)}><Icon name="chl" size={14} /></button>
          <div className="grow" style={{ textAlign: "center" }} aria-live="polite"><b>{periodTitle(period, f)}</b>{period.inProgress && <div className="sub">In progress — figures run to today</div>}</div>
          <button type="button" className="btn sm" aria-label={`Next ${kind === "weekly" ? "week" : "month"}`} disabled={offset >= 0} onClick={() => setOffset(offset + 1)}><Icon name="chr" size={14} /></button>
        </div>
      </section>
      <Alert kind="inf" icon="info" role="status">
        Numbers only, calculated in LIFLOO from your data. Weeks run Monday–Sunday (Asia/Jakarta).
        {period.inProgress ? ` Compared with the same number of days at the start of the previous ${kind === "weekly" ? "week" : "month"} (${f(period.prev.start)} – ${f(period.prev.end)}).` : ` Compared with the previous ${kind === "weekly" ? "week" : "month"} (${f(period.prev.start)} – ${f(period.prev.end)}).`}
      </Alert>
      <div style={{ marginTop: 12 }} />
      {!review ? <Empty>Loading review…</Empty> : period.future ? <Empty>This period has not started yet.</Empty> : (
        <div className="g">
          <Section title="Tasks" sub={`${rangeText(review, f)} · source: Tasks`}>
            {review.tasks.available ? (
              <>
                <div className="stats" style={{ marginBottom: 8 }}>
                  <Stat label="Completed" value={review.tasks.completed} />
                  <Stat label="Due in period" value={review.tasks.dueInPeriod} />
                  <Stat label="Still overdue" value={review.tasks.overdue} />
                </div>
                <Change d={review.tasks.completedDelta} />
                {!review.tasks.completedDelta && <span className="sub" style={{ display: "block" }}>Previous period is outside the loaded task window.</span>}
                <p className="sub" style={{ marginTop: 6 }}>{review.tasks.dueDone} of {review.tasks.dueInPeriod} tasks due in this period are done. Created tasks: not tracked (tasks have no created date).</p>
              </>
            ) : NA(review.tasks.reason)}
          </Section>

          <Section title="Habits" sub={`${rangeText(review, f)} · source: Habits, check-ins`}>
            {review.habits.available ? (
              review.habits.rows.length === 0 ? <Empty>No active habits.</Empty> : (
                <>
                  <Metric label={`Adherence (${review.habits.done} of ${review.habits.scheduled} scheduled days)`} value={review.habits.pct === null ? "–" : `${review.habits.pct}%`} pct={review.habits.pct ?? 0} />
                  <Change d={review.habits.pct !== null && review.habits.prevPct !== null ? { diff: review.habits.pct - review.habits.prevPct, pct: null, dir: review.habits.pct > review.habits.prevPct ? "up" : review.habits.pct < review.habits.prevPct ? "down" : "flat" } : null} unit=" pts" />
                  <div className="list" style={{ marginTop: 8 }}>
                    {review.habits.rows.map((h) => (
                      <div className="li" key={h.id}>
                        <span className="grow t">{h.name}<span className="sub" style={{ display: "block" }}>Best streak in period: {h.longestStreak}{h.currentStreak !== null ? ` · current: ${h.currentStreak}` : ""}</span></span>
                        <span className="sub">{h.done}/{h.scheduled}</span>
                        <b style={{ width: 44, textAlign: "right" }}>{h.pct === null ? "–" : `${h.pct}%`}</b>
                      </div>
                    ))}
                  </div>
                </>
              )
            ) : NA(review.habits.reason)}
          </Section>

          <Section title="Money" sub={`${rangeText(review, f)} · source: Transactions, budgets, bills · transfers and loans not counted`}>
            {review.money.available ? (
              <>
                <div className="stats" style={{ marginBottom: 8 }}>
                  <Stat label="Income" value={rp(review.money.income)} />
                  <Stat label="Expenses" value={rp(review.money.expense)} />
                  <Stat label="Net" value={rp(review.money.net)} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 8 }}>
                  <span className="sub">Income: <Change d={review.money.incomeDelta} /></span>
                  <span className="sub">Expenses: <Change d={review.money.expenseDelta} /></span>
                  {!review.money.prev.available && <span className="sub">Previous period is outside the loaded transaction window.</span>}
                </div>
                <LoanNote x={{ ...review.money.loans, shared: 0 }} />
                {review.money.topCategories.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {review.money.topCategories.map((c) => <Metric key={c.category} label={`${c.category} (${rp(c.amount)}${review.money.available && review.money.prev.available ? `, before: ${rp(c.prevAmount)}` : ""})`} value={`${c.sharePct}%`} pct={c.sharePct} />)}
                  </div>
                ) : <Empty>No expenses in this period.</Empty>}
                <SharedRow shared={review.money.loans.shared} />
                <div className="lbl" style={{ margin: "12px 0 4px" }}>Budgets · {monthLabel(review.money.budgetMonth)}</div>
                {review.money.budgets === null ? <p className="sub">{"n/a — outside the loaded window"}</p>
                  : review.money.budgets.length === 0 ? <p className="sub">No budgets set for this month.</p>
                  : <div className="list">{review.money.budgets.map((b) => <div className="li" key={b.category}><span className="grow t">{b.category}</span><span className="sub">{rp(b.spent)} / {rp(b.budget)}</span><b>{b.pct}% · {b.status.label}</b></div>)}</div>}
                <p className="sub" style={{ marginTop: 10 }}>
                  Bills paid: {review.money.billsPaid.count} ({rp(review.money.billsPaid.amount)}) · Bills due, unpaid: {review.money.billsUnpaid.count} ({rp(review.money.billsUnpaid.amount)}
                  {review.money.billsUnpaid.overdue ? `, ${review.money.billsUnpaid.overdue} overdue` : ""})
                </p>
                {review.money.txCount === 0 && <p className="sub">No transactions in this period.</p>}
              </>
            ) : NA(review.money.reason)}
          </Section>

          <Section title="Journal & mood" sub={`${rangeText(review, f)} · source: Journal · calculated locally, never sent to outside services`}>
            {review.journal.available ? (
              <>
                <div className="stats" style={{ marginBottom: 8 }}>
                  <Stat label="Entries" value={review.journal.entries} />
                  <Stat label="Average mood" value={review.journal.moodAvg === null ? "–" : `${review.journal.moodAvg.toFixed(1)} / 5`} />
                </div>
                <Change d={review.journal.entriesDelta} />
                <p className="sub" style={{ marginTop: 6 }}>
                  {review.journal.moodTrend === null ? "Mood trend: not enough mood entries to compare." : `Mood trend: ${review.journal.moodTrend === "up" ? "higher" : review.journal.moodTrend === "down" ? "lower" : "about the same"} than previous period (${review.journal.prevMoodAvg?.toFixed(1)} → ${review.journal.moodAvg?.toFixed(1)}).`}
                </p>
                {review.journal.entries === 0 && <p className="sub">No journal entries in this period.</p>}
              </>
            ) : NA(review.journal.reason)}
          </Section>

          <Section title="Goals" sub={`${rangeText(review, f)} · source: Goals, milestones`}>
            {review.goals.available ? (
              review.goals.active === 0 && review.goals.milestonesDone === 0 ? <Empty>No active goals.</Empty> : (
                <>
                  <div className="stats" style={{ marginBottom: 8 }}>
                    <Stat label="Milestones done" value={review.goals.milestonesDone} />
                    <Stat label="Goal updates logged" value={review.goals.updates} />
                  </div>
                  <span className="sub">Milestones done: previous period {review.goals.prevMilestonesDone}</span>
                  <div className="list" style={{ marginTop: 8 }}>
                    {review.goals.rows.map((g) => <div className="li" key={g.id}><span className="grow t">{g.name}<span className="sub" style={{ display: "block" }}>{g.milestonesDone} milestone{g.milestonesDone === 1 ? "" : "s"} done · {g.updates} update{g.updates === 1 ? "" : "s"}</span></span><b>{g.pct}%</b></div>)}
                  </div>
                  <p className="sub" style={{ marginTop: 6 }}>Percentages are current progress; past progress is not stored.</p>
                </>
              )
            ) : NA(review.goals.reason)}
          </Section>

          <Section title="Agenda" sub={`${rangeText(review, f)} · source: Agenda`}>
            {review.agenda.available ? (
              <>
                <div className="stats" style={{ marginBottom: 8 }}><Stat label="Events" value={review.agenda.events} /><Stat label="Marked done" value={review.agenda.done} /></div>
                <span className="sub">Previous period: {review.agenda.prevEvents} events</span>
                {review.agenda.events === 0 && <p className="sub">No events in this period.</p>}
              </>
            ) : NA(review.agenda.reason)}
          </Section>
        </div>
      )}
      <div style={{ marginTop: 16 }} />
      {review && !period.future && <ReflectionForm key={`${period.kind}-${period.key}`} period={period} />}
      <p className="sub" style={{ marginTop: 12 }}>Showing {formatDate(period.start, "iso")} to {formatDate(period.end, "iso")}.</p>
    </>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return <Widget title={title} sub={sub}>{children}</Widget>;
}

export function ReflectionForm({ period }: { period: ReviewPeriod }) {
  const { data, repos, today, refresh, showcase } = useApp();
  const toast = useToast();
  const saved = findReflection(data.journal, period);
  const base: Reflection = saved ? reflectionFromText(saved.text) : { wentWell: "", learned: "", focusNext: "" };
  // Form hanya dirender setelah data dimuat di browser, jadi membaca penyimpanan di sini tidak mengganggu hidrasi.
  const [r, setR] = useState<Reflection>(() => loadDraft(browserStorage(showcase), period) ?? base);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const empty = !r.wentWell.trim() && !r.learned.trim() && !r.focusNext.trim();
  const unsaved = !sameReflection(r, base);
  const edit = (next: Reflection) => { setR(next); storeDraft(browserStorage(showcase), period, sameReflection(next, base) ? null : next); };
  const field = (k: keyof Reflection, label: string) => (
    <div className="fld"><label htmlFor={`rv-${k}`}>{label}</label><textarea id={`rv-${k}`} className="in" rows={3} maxLength={2000} value={r[k]} onChange={(e) => edit({ ...r, [k]: e.target.value })} /></div>
  );
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await saveReflection(repos.journal, data.journal, period, r, today);
      // Teks yang diketik selagi menyimpan belum ikut tersimpan: drafnya dipertahankan.
      const draft = loadDraft(browserStorage(showcase), period);
      if (draft && sameReflection(draft, r)) storeDraft(browserStorage(showcase), period, null);
      await refresh(); toast("Review saved to Journal");
    }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not save the review."); }
    finally { setBusy(false); }
  };
  return (
    <Widget title="Your reflection" sub="Saved as a Journal entry (tags: review). Re-saving updates the same entry.">
      {field("wentWell", "What went well")}
      {field("learned", "What I learned")}
      {field("focusNext", "Focus next")}
      <p className="sub">Journal entries can be included in assistant requests if you turned on the Journal scope in Settings › Privacy.</p>
      {unsaved && <p className="sub" style={{ marginTop: 6 }}>Unsaved draft, kept only in this browser.</p>}
      {err && <Alert role="alert">{err}</Alert>}
      <div className="df" style={{ marginTop: 8, flexWrap: "wrap", justifyContent: "flex-start" }}>
        <button type="button" className="btn pri" disabled={busy || empty} onClick={save}>{busy ? "Saving…" : saved ? "Update review" : "Save review"}</button>
        {unsaved && !busy && <button type="button" className="btn" onClick={() => edit(base)}>Discard draft</button>}
      </div>
    </Widget>
  );
}
