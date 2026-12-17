"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Empty, PageHead, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextAreaField, TextField, useForm, FormError, type Errors } from "@/components/modal/form";
import { addDays, adherence, dayOfWeek, DAY_SHORT, hasCheckin, isScheduled, linkableGoals, streak, timeInJakarta, type Habit } from "@/lib/domain";

function DayPicker() {
  const f = useForm();
  const sel = (f.values.day as string[] | undefined) ?? [];
  if (f.str("freq") !== "tertentu") return null;
  return (
    <div className="fld">
      <span className="lbl" id="dl">Days</span>
      <div className="chips" role="group" aria-labelledby="dl">
        {DAY_SHORT.map((x, i) => (
          <label key={x} className="chk" style={{ minHeight: 44, border: "1px solid var(--bd2)", borderRadius: 10, padding: "0 10px" }}>
            <input type="checkbox" checked={sel.includes(String(i))} onChange={(e) => f.set("day", e.target.checked ? [...sel, String(i)] : sel.filter((v) => v !== String(i)))} />{x}
          </label>
        ))}
      </div>
      <FormError name="day" />
    </div>
  );
}

export function HabitsView() {
  const { data, today, repos, refresh, fmt, checkinSet } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const hs = data.habits.filter((h) => !h.archived);
  const arch = data.habits.filter((h) => h.archived);

  function habitDialog(id?: string) {
    const h = id ? data.habits.find((x) => x.id === id) : undefined;
    const goalOptions: [string, string][] = linkableGoals(data.goals, h?.goalId).map((g) => [g.id, g.status === "Planned" || g.status === "Active" ? g.name : `${g.name} (${g.status})`]);
    dlg.open({
      title: h ? "Edit habit" : "New habit", submit: "Save",
      initial: h
        ? { n: h.name, kind: h.kind, freq: h.days.length === 7 ? "harian" : "tertentu", day: h.days.map(String), tg: h.target, gl: h.goalId ?? "" }
        : { n: "", kind: "bangun", freq: "harian", day: ["1", "3", "5"], tg: "", gl: "" },
      render: () => (
        <>
          <TextField name="n" label="Habit name" req />
          <SelectField name="kind" label="Type" options={[["bangun", "Build (positive)"], ["kurangi", "Reduce / quit"]]} />
          <SelectField name="freq" label="Schedule" options={[["harian", "Every day"], ["tertentu", "Specific days"]]} />
          <DayPicker />
          <TextField name="tg" label="Target" req placeholder="e.g. 30 min, 2 L, max. 60 min" />
          {goalOptions.length > 0 && <SelectField name="gl" label="Goal (optional)" hint="Link this habit to a goal to see its consistency on the goal." options={[["", "No goal"], ...goalOptions]} />}
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Habit name is required.";
        const dd = d.freq === "harian" ? [0, 1, 2, 3, 4, 5, 6] : ([] as string[]).concat(d.day).map(Number);
        if (!dd.length) e.day = "Select at least one day.";
        if (!String(d.tg).trim()) e.tg = "Target is required so progress can be calculated.";
        if (Object.keys(e).length) return e;
        const rec = { name: String(d.n).trim(), kind: d.kind as Habit["kind"], days: dd, target: String(d.tg).trim() };
        const goalId = String(d.gl ?? "") || null;
        if (h) await repos.habits.update(h.id, goalId !== (h.goalId ?? null) ? { ...rec, goalId } : rec); // only touch the link when it changed
        else await repos.habits.create(goalId ? { ...rec, goalId } : rec);
        await refresh();
        toast("Habit saved");
      },
    });
  }

  function checkinDialog(h: Habit) {
    if (hasCheckin(h, date, checkinSet)) { toast(`This habit is already checked in for ${fmt(date)}. No duplicate check-ins.`, "info"); return; }
    dlg.open({
      title: `${h.kind === "kurangi" ? "Held back: " : "Check-in: "}${h.name}`, submit: "Save check-in", initial: { note: "" },
      render: () => (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>Date {fmt(date)} · target {h.target}</p>
          <TextAreaField name="note" label="Short note" placeholder="Optional" />
        </>
      ),
      onSubmit: async (d) => {
        const time = timeInJakarta();
        await repos.checkins.add({ habitId: h.id, date, note: String(d.note).trim(), time });
        await refresh();
        toast(`Check-in saved at ${time}. ${h.name} streak: ${streak(h, new Set([...checkinSet, `${h.id}|${date}`]), today)} days.`, "flame");
      },
    });
  }

  const card = (h: Habit) => {
    const sc = isScheduled(h, date), c = hasCheckin(h, date, checkinSet);
    const a7 = adherence(h, checkinSet, 7, today), a30 = adherence(h, checkinSet, 30, today);
    const note = data.checkins.find((x) => x.habitId === h.id && x.date === date);
    const goalName = h.goalId ? data.goals.find((g) => g.id === h.goalId)?.name : undefined; // archived/removed goal = link hidden
    return (
      <Widget key={h.id} title={h.name} sub={`${h.days.length === 7 ? "Every day" : h.days.map((x) => DAY_SHORT[x]).join(", ")} · target ${h.target}`}
        right={<span style={{ display: "flex", gap: 6, alignItems: "center" }}>{h.kind === "kurangi" && <Badge kind="in" icon="down">Reducing</Badge>}<b style={{ display: "flex", alignItems: "center", gap: 3, color: "var(--ac2)" }}><Icon name="flame" size={17} />{streak(h, checkinSet, today)}</b></span>}>
        <div className="dots" role="img" aria-label={`Last 7 days: ${days.map((x) => `${fmt(x)} ${hasCheckin(h, x, checkinSet) ? "done" : isScheduled(h, x) ? "missed" : "off"}`).join(", ")}`}>
          {days.map((x) => {
            const s = isScheduled(h, x), y = hasCheckin(h, x, checkinSet);
            return <span key={x} className={y ? "y" : s ? "" : "off"} title={`${fmt(x)}: ${y ? "checked in" : s ? "missed" : "not scheduled"}`}>{y ? <Icon name="check" size={13} /> : s ? "·" : "–"}</span>;
          })}
        </div>
        <div className="sub" style={{ display: "flex", gap: 6, margin: "3px 0 8px" }}>
          {days.map((x) => <span key={x} style={{ width: 24, textAlign: "center", fontSize: 10.5 }}>{DAY_SHORT[dayOfWeek(x)][0]}</span>)}
        </div>
        <Metric label={`7-day adherence: ${a7.done} of ${a7.scheduled} scheduled`} value={`${a7.pct}%`} pct={a7.pct} />
        {goalName && <p className="sub" style={{ margin: "6px 0 0" }}><Icon name="target" size={12} /> Goal: {goalName}</p>}
        <p className="sub" style={{ margin: "6px 0 10px" }}>30 days: {a30.done}/{a30.scheduled} ({a30.pct}%) · Streaks count scheduled days only.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!sc ? <button type="button" className="btn sm" disabled>Not scheduled on {fmt(date)}</button>
            : c ? <button type="button" className="btn sm on" onClick={async () => { await repos.checkins.remove(h.id, date); await refresh(); toast("Check-in undone", "info"); }}><Icon name="check" size={14} /> Checked in · Undo</button>
            : <button type="button" className="btn pri sm" onClick={() => checkinDialog(h)}>{h.kind === "kurangi" ? "Held back" : "Check-in"}</button>}
          <button type="button" className="ibtn" onClick={() => habitDialog(h.id)} aria-label={`Edit habit ${h.name}`}><Icon name="edit" size={16} /></button>
          <button type="button" className="ibtn" onClick={async () => { await repos.habits.update(h.id, { archived: true }); await refresh(); toast("Habit archived", "arch"); }} aria-label={`Archive habit ${h.name}`}><Icon name="arch" size={16} /></button>
          <button type="button" className="ibtn" aria-label={`Delete habit ${h.name}`}
            onClick={() => dlg.confirm("Delete habit?", <><b>{h.name}</b> and all of its check-in history will be deleted. Consider archiving to keep the history. (With saved data, deleting archives the habit and keeps its check-in history.)</>, "Delete", async () => {
              await repos.habits.remove(h.id); await repos.checkins.removeAllForHabit(h.id); await refresh(); toast("Habit deleted", "trash");
            })}><Icon name="trash" size={16} /></button>
        </div>
        {c && note?.note && <p className="sub" style={{ marginTop: 8 }}>Note: {note.note} ({note.time})</p>}
      </Widget>
    );
  };

  return (
    <>
      <PageHead sub="Daily check-ins and consistency based on each habit's schedule.">
        <button type="button" className="btn pri keep" onClick={() => habitDialog()}><Icon name="plus" size={15} /><span className="lb">New habit</span></button>
      </PageHead>
      <div className="lbl" style={{ marginBottom: 6 }}>Check-in date</div>
      <div className="ds" role="group" aria-label="Choose check-in date">
        {days.map((x) => (
          <button key={x} type="button" aria-pressed={date === x} onClick={() => setDate(x)}>
            <span>{x === today ? "Today" : DAY_SHORT[dayOfWeek(x)]}</span><b>{+x.slice(8)}</b>
          </button>
        ))}
      </div>
      {!hs.length && !arch.length && (
        <Empty>
          <p style={{ marginBottom: 10 }}>No habits yet. Start with one small daily habit; streaks and adherence are calculated from your check-ins.</p>
          <button type="button" className="btn pri" onClick={() => habitDialog()}><Icon name="plus" size={15} /> Create your first habit</button>
        </Empty>
      )}
      <div className="g">{hs.map(card)}</div>
      {arch.length > 0 && (
        <div className="sec" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>Archived habits</h2>
          <section className="w" aria-label="Archived habits">
            <div className="list">
              {arch.map((h) => (
                <div className="li" key={h.id}>
                  <span className="grow t">{h.name}</span>
                  <button type="button" className="btn sm" onClick={async () => { await repos.habits.update(h.id, { archived: false }); await refresh(); toast("Habit reactivated", "arch"); }}>Reactivate</button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
