"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Check, Empty, PageHead } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextAreaField, TextField, useForm, type Errors } from "@/components/modal/form";
import { accountBalance, addDays, goalHabitStats, goalProgress, goalProgressFromHabits, habitsForGoal, isValidDate, parseAmount, type Goal, type GoalStatus, type Habit } from "@/lib/domain";

function StatusBadge({ s }: { s: GoalStatus }) {
  if (s === "Active") return <Badge kind="ok" icon="dot">Active</Badge>;
  if (s === "Done") return <Badge kind="ok" icon="check">Done</Badge>;
  if (s === "Paused") return <Badge kind="wn" icon="pause">Paused</Badge>;
  if (s === "Cancelled") return <Badge kind="mu" icon="x">Cancelled</Badge>;
  return <Badge kind="in" icon="clock">Planned</Badge>;
}

/** Pilih habit aktif yang ditautkan ke goal ini (tautan dibuat/dilepas saat Save). */
function HabitPicker({ habits, goalId, goalNames }: { habits: Habit[]; goalId?: string; goalNames: Map<string, string> }) {
  const f = useForm();
  const sel = (f.values.hb as string[] | undefined) ?? [];
  if (!habits.length) return null;
  return (
    <div className="fld">
      <span className="lbl" id="hbl">Habits (optional)</span>
      <div className="chips" role="group" aria-labelledby="hbl">
        {habits.map((h) => {
          const other = h.goalId && h.goalId !== goalId ? goalNames.get(h.goalId) : undefined;
          return (
            <label key={h.id} className="chk" style={{ minHeight: 44, border: "1px solid var(--bd2)", borderRadius: 10, padding: "0 10px" }}>
              <input type="checkbox" checked={sel.includes(h.id)} onChange={(e) => f.set("hb", e.target.checked ? [...sel, h.id] : sel.filter((v) => v !== h.id))} />
              {h.name}{other ? ` (now: ${other})` : ""}
            </label>
          );
        })}
      </div>
      <span className="sub">Checked habits count toward this goal. A habit belongs to one goal at a time.</span>
    </div>
  );
}

export function GoalsView() {
  const { data, today, repos, refresh, fmt, checkinSet } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [sel, setSel] = useState("");
  const g = data.goals.find((x) => x.id === sel) ?? data.goals[0];
  const progress = (x: Goal) => {
    const a = data.accounts.find((ac) => ac.id === x.linkedAccountId);
    return goalProgress(x, a ? accountBalance(a, data.transactions) : undefined);
  };

  function goalDialog(id?: string) {
    const e0 = id ? data.goals.find((x) => x.id === id) : undefined;
    const activeHabits = data.habits.filter((h) => !h.archived);
    const goalNames = new Map(data.goals.map((x) => [x.id, x.name]));
    dlg.open({
      title: e0 ? "Edit goal" : "New goal", wide: true, submit: "Save",
      initial: e0
        ? { n: e0.name, d: e0.description, cat: e0.category, st: e0.status, due: e0.dueDate, method: e0.method, target: String(e0.target ?? ""), unit: e0.unit ?? "", cur: String(e0.current ?? 0), hb: habitsForGoal(data.habits, e0.id).map((h) => h.id) }
        : { n: "", d: "", cat: "Finance", st: "Active", due: addDays(today, 365), method: "milestone", target: "", unit: "", cur: "0", hb: [] },
      render: (f) => (
        <>
          <TextField name="n" label="Goal name" req />
          <TextAreaField name="d" label="Description" />
          <div className="row2">
            <SelectField name="cat" label="Category" options={["Finance", "Career", "Health", "Learning", "Family", "Personal"]} />
            <SelectField name="st" label="Status" options={["Planned", "Active", "Paused", "Done", "Cancelled"]} />
          </div>
          <div className="row2">
            <TextField name="due" label="Target date" type="date" req />
            <SelectField name="method" label="Success measure" options={[["milestone", "Milestones completed"], ["nilai", "Measured value"]]} />
          </div>
          {f.str("method") === "nilai" && !e0?.linkedAccountId && (
            <>
              <div className="row2">
                <TextField name="target" label="Target value" req num />
                <TextField name="unit" label="Unit" req placeholder="km, kg, Rp" />
              </div>
              <TextField name="cur" label="Current value" num />
            </>
          )}
          <HabitPicker habits={activeHabits} goalId={e0?.id} goalNames={goalNames} />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Goal name is required.";
        if (!isValidDate(String(d.due))) e.due = "Enter a valid target date.";
        const measured = d.method === "nilai" && !e0?.linkedAccountId;
        let tg = 0, cu = 0;
        if (measured) {
          tg = parseAmount(d.target);
          if (isNaN(tg) || tg <= 0) e.target = "Target must be a number greater than 0.";
          if (!String(d.unit).trim()) e.unit = "Unit is required.";
          cu = parseAmount(d.cur || "0");
          if (isNaN(cu) || cu < 0) e.cur = "Current value must be 0 or more.";
        }
        if (Object.keys(e).length) return e;
        let goalIdForHabits = e0?.id ?? "";
        const rec: Partial<Goal> = { name: String(d.n).trim(), description: String(d.d).trim(), category: String(d.cat), status: d.st as GoalStatus, dueDate: String(d.due), method: d.method as Goal["method"] };
        if (measured) { rec.target = tg; rec.unit = String(d.unit).trim(); rec.current = cu; }
        if (e0) {
          await repos.goals.update(e0.id, { ...rec, log: e0.status !== d.st ? [[today, `Status changed to ${d.st}`], ...e0.log] : e0.log });
        } else {
          const created = await repos.goals.create({ ...(rec as Omit<Goal, "id" | "milestones" | "log">), milestones: [], log: [[today, "Goal created"]] });
          setSel(created.id);
          goalIdForHabits = created.id;
        }
        // Link / unlink habits (only the ones whose link actually changes are written).
        const want = new Set(([] as string[]).concat(d.hb ?? []));
        for (const h of activeHabits) {
          const linkedHere = h.goalId === goalIdForHabits;
          if (want.has(h.id) && !linkedHere) await repos.habits.update(h.id, { goalId: goalIdForHabits });
          else if (!want.has(h.id) && linkedHere) await repos.habits.update(h.id, { goalId: null });
        }
        await refresh();
        toast("Goal saved");
      },
    });
  }

  function milestoneDialog(gid: string, mid?: string) {
    const goal = data.goals.find((x) => x.id === gid)!;
    const m = mid ? goal.milestones.find((x) => x.id === mid) : undefined;
    dlg.open({
      title: m ? "Edit milestone" : "New milestone", submit: "Save", initial: m ? { t: m.title, due: m.dueDate } : { t: "", due: "" },
      render: () => (<><TextField name="t" label="Milestone name" req /><TextField name="due" label="Target date" type="date" /></>),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.t).trim()) e.t = "Milestone name is required.";
        if (d.due && !isValidDate(String(d.due))) e.due = "Invalid date.";
        if (Object.keys(e).length) return e;
        const title = String(d.t).trim(), dueDate = String(d.due);
        if (m) await repos.goals.update(gid, { milestones: goal.milestones.map((x) => (x.id === m.id ? { ...x, title, dueDate } : x)) });
        else await repos.goals.update(gid, { milestones: [...goal.milestones, { id: `m${Date.now()}`, title, dueDate, done: false }], log: [[today, `Milestone "${title}" added`], ...goal.log] });
        await refresh();
        toast("Milestone saved");
      },
    });
  }

  function valueDialog(goal: Goal) {
    dlg.open({
      title: `Update value: ${goal.name}`, submit: "Save", initial: { cur: String(goal.current ?? 0) },
      render: () => <TextField name="cur" label={`Current value (${goal.unit})`} req num hint={`Target: ${goal.target} ${goal.unit}`} />,
      onSubmit: async (d) => {
        const c = parseAmount(d.cur);
        if (isNaN(c) || c < 0) return { cur: "Value must be 0 or more." };
        const next = { ...goal, current: c };
        await repos.goals.update(goal.id, { current: c, log: [[today, `Value updated to ${c} ${goal.unit}`], ...goal.log] });
        await refresh();
        toast(`Progress updated: ${goalProgress(next).pct}%`);
      },
    });
  }

  async function toggleMilestone(goal: Goal, mid: string) {
    const m = goal.milestones.find((x) => x.id === mid)!;
    const done = !m.done;
    const milestones = goal.milestones.map((x) => (x.id === mid ? { ...x, done, doneOn: done ? today : undefined } : x));
    await repos.goals.update(goal.id, { milestones, log: [[today, `Milestone "${m.title}" ${done ? "done" : "reopened"}`], ...goal.log] });
    await refresh();
    toast(`${goal.name} progress: ${goalProgress({ ...goal, milestones }).pct}%`);
  }

  const detail = () => {
    if (!g) {
      return (
        <Empty>
          <p style={{ marginBottom: 10 }}>No goals yet. Create a goal, then add milestones or a measured target to track progress.</p>
          <button type="button" className="btn pri" onClick={() => goalDialog()}><Icon name="plus" size={15} /> Create your first goal</button>
        </Empty>
      );
    }
    const p = progress(g);
    const linked = data.tasks.filter((t) => t.goalId === g.id);
    const hs = goalHabitStats(data.habits, g.id, checkinSet, today);
    const fromHabits = goalProgressFromHabits(hs);
    return (
      <section className="w" aria-label="Goal details">
        <div className="wh"><div><h2>{g.name}</h2><p>{g.category} · target {fmt(g.dueDate)}</p></div><StatusBadge s={g.status} /></div>
        {g.description && <p style={{ marginBottom: 12, color: "#e4e2d8" }}>{g.description}</p>}
        <div className="stat" style={{ marginBottom: 12 }}>
          <span>Progress ({g.method === "milestone" ? "milestone method" : "measured-value method"})</span>
          <b>{p.pct}%</b>
          <div className="bar" style={{ margin: "8px 0" }} role="progressbar" aria-label="Goal progress" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p.pct}%` }} /></div>
          <span>{p.label}{g.linkedAccountId ? ` · linked to account balance of ${data.accounts.find((a) => a.id === g.linkedAccountId)?.name}` : ""}</span>
        </div>
        {g.method === "nilai" && !g.linkedAccountId && (
          <button type="button" className="btn sm" style={{ marginBottom: 12, alignSelf: "flex-start" }} onClick={() => valueDialog(g)}><Icon name="edit" size={14} /> Update current value</button>
        )}
        {g.method === "milestone" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <h3 style={{ fontSize: 14 }}>Milestones</h3>
              <button type="button" className="btn sm" onClick={() => milestoneDialog(g.id)}><Icon name="plus" size={14} /> Milestone</button>
            </div>
            <div className="list">
              {g.milestones.map((m) => (
                <div className={`li ${m.done ? "done" : ""}`} key={m.id}>
                  <Check on={m.done} label={`${m.done ? "Reopen milestone" : "Complete milestone"}: ${m.title}`} onToggle={() => toggleMilestone(g, m.id)} />
                  <div className="grow">
                    <div className="t">{m.title}</div>
                    <div className="s">{m.done ? `Done ${fmt(m.doneOn)}` : `Target ${fmt(m.dueDate)}`}{!m.done && m.dueDate && m.dueDate < today ? " · Past due" : ""}</div>
                  </div>
                  <button type="button" className="ibtn" onClick={() => milestoneDialog(g.id, m.id)} aria-label={`Edit milestone ${m.title}`}><Icon name="edit" size={15} /></button>
                  <button type="button" className="ibtn" aria-label={`Delete milestone ${m.title}`}
                    onClick={() => dlg.confirm("Delete milestone?", <><b>{m.title}</b> will be deleted and goal progress recalculated.</>, "Delete", async () => {
                      await repos.goals.update(g.id, { milestones: g.milestones.filter((x) => x.id !== m.id) }); await refresh();
                    })}><Icon name="trash" size={15} /></button>
                </div>
              ))}
              {!g.milestones.length && <Empty>No milestones yet. Add the first measurable step.</Empty>}
            </div>
          </>
        )}
        <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Linked (Should)</h3>
        <div className="chips">
          {linked.map((t) => <span className="chip" key={t.id}><Icon name="tasks" size={12} /> {t.title}</span>)}
          {g.id === "g3" && <span className="chip"><Icon name="flame" size={12} /> Exercise 30 min</span>}
          {!linked.length && !hs.habits.length && g.id !== "g3" && <span className="sub">No linked tasks or habits yet.</span>}
        </div>
        {hs.habits.length > 0 && (
          <>
            <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Habits</h3>
            <div className="chips">
              {hs.habits.map((h) => <span className="chip" key={h.id}><Icon name="flame" size={12} /> {h.name}</span>)}
            </div>
            {fromHabits && <p className="sub" style={{ marginTop: 6 }}>Habit consistency, last 30 days: {fromHabits.pct}% ({fromHabits.label}) · best streak {hs.bestStreak}. This does not change the goal progress above.</p>}
          </>
        )}
        <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Change history (Should)</h3>
        <div className="list">
          {g.log.map((l, i) => <div className="li" key={i}><span className="sub" style={{ width: 92 }}>{fmt(l[0])}</span><span className="t">{l[1]}</span></div>)}
          {!g.log.length && <div className="sub">No history yet.</div>}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={() => goalDialog(g.id)}><Icon name="edit" size={15} /> Edit goal</button>
          <button type="button" className="btn dng" onClick={() => dlg.confirm("Delete goal?", <><b>{g.name}</b> and its milestones and history will be deleted. Linked tasks are kept.</>, "Delete", async () => {
            for (const t of data.tasks.filter((k) => k.goalId === g.id)) await repos.tasks.update(t.id, { goalId: undefined });
            await repos.goals.remove(g.id); await refresh(); setSel(""); toast("Goal deleted", "trash");
          })}><Icon name="trash" size={15} /> Delete</button>
        </div>
      </section>
    );
  };

  return (
    <>
      <PageHead sub="Goals, milestones, and progress. Select a goal to review it (flow 3).">
        <button type="button" className="btn pri keep" onClick={() => goalDialog()}><Icon name="plus" size={15} /><span className="lb">New goal</span></button>
      </PageHead>
      <div className="split">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {data.goals.map((x) => {
            const p = progress(x);
            const on = x.id === g?.id;
            return (
              <button key={x.id} type="button" className="w" aria-pressed={on} onClick={() => setSel(x.id)}
                style={{ textAlign: "left", borderColor: on ? "var(--ac2)" : "var(--bd)", background: on ? "rgba(116,199,255,.14)" : undefined, cursor: "pointer", padding: 14 }}>
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}><b style={{ fontSize: 14.5 }}>{x.name}</b><StatusBadge s={x.status} /></span>
                <span className="sub" style={{ margin: "4px 0 8px", display: "block" }}>{x.category} · target {fmt(x.dueDate)}</span>
                <span className="bar" style={{ display: "block" }}><i style={{ width: `${p.pct}%`, display: "block" }} /></span>
                <span className="sub" style={{ display: "block", marginTop: 5 }}>{p.pct}% · {p.label}</span>
                {habitsForGoal(data.habits, x.id).length > 0 && <span className="sub" style={{ display: "block", marginTop: 3 }}>{habitsForGoal(data.habits, x.id).length} habit{habitsForGoal(data.habits, x.id).length === 1 ? "" : "s"} linked</span>}
              </button>
            );
          })}
        </div>
        {detail()}
      </div>
    </>
  );
}
