"use client";

import { useState } from "react";
import { SelectField, TextAreaField, TextField, useForm, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { Check } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import {
  buildRecurrence, DEFAULT_AREAS, isValidDate, parseSubtaskLines, recurToForm, REPEAT_OPTIONS, WEEKDAYS, type Priority, type TaskStatus,
} from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";
import { newUuid } from "@/lib/uuid";

/** Pilih hari mingguan (hanya bila "Weekly" dan setiap 1 minggu). */
function WeekdayPicker() {
  const f = useForm();
  const days = Array.isArray(f.values.days) ? f.values.days : [];
  return (
    <div className="fld" role="group" aria-label="Repeat on weekdays">
      <label>Repeat on (optional)</label>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {WEEKDAYS.map((n, i) => {
          const on = days.includes(String(i));
          return (
            <button key={n} type="button" className={`btn sm ${on ? "on" : ""}`} aria-pressed={on}
              onClick={() => f.set("days", on ? days.filter((d) => d !== String(i)) : [...days, String(i)])}>{n}</button>
          );
        })}
      </div>
      <div className="hint">Leave empty to repeat on the same weekday as the deadline.</div>
    </div>
  );
}

/** Subtugas milik tugas yang sedang diedit: setiap aksi langsung tersimpan (tambah/centang/ubah nama/urut/hapus). */
function SubtaskEditor({ taskId }: { taskId: string }) {
  const { data, repos, refresh } = useApp();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const subs = data.tasks.find((t) => t.id === taskId)?.subtasks ?? [];
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try { await fn(); await refresh(); } catch (e) { toast(userMessage(e), "alert"); } finally { setBusy(false); }
  }
  const add = () => {
    const v = text.trim();
    if (!v) return;
    return run(async () => { await repos.tasks.addSubtask(taskId, v); setText(""); });
  };
  return (
    <div className="fld" role="group" aria-label="Subtasks">
      <label>Subtasks</label>
      <div className="list">
        {subs.map((s, i) => (
          <div className={`li ${s.done ? "done" : ""}`} key={s.id}>
            <Check on={s.done} label={`${s.done ? "Uncheck" : "Check"} subtask: ${s.title}`} onToggle={() => run(() => repos.tasks.updateSubtask(s.id, { done: !s.done }))} />
            <input className="in grow" defaultValue={s.title} aria-label={`Subtask ${i + 1} title`}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.title) run(() => repos.tasks.updateSubtask(s.id, { title: v })); else e.target.value = s.title; }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }} />
            <button type="button" className="ibtn" disabled={i === 0 || busy} aria-label={`Move subtask up: ${s.title}`} onClick={() => run(() => repos.tasks.moveSubtask(s.id, -1))}><Icon name="up" size={15} /></button>
            <button type="button" className="ibtn" disabled={i === subs.length - 1 || busy} aria-label={`Move subtask down: ${s.title}`} onClick={() => run(() => repos.tasks.moveSubtask(s.id, 1))}><Icon name="down" size={15} /></button>
            <button type="button" className="ibtn" disabled={busy} aria-label={`Delete subtask: ${s.title}`} onClick={() => run(() => repos.tasks.removeSubtask(s.id))}><Icon name="x" size={15} /></button>
          </div>
        ))}
        {!subs.length && <div className="sub">No subtasks yet.</div>}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <input className="in" placeholder="Add a subtask…" aria-label="New subtask" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn" disabled={busy || !text.trim()} onClick={add} aria-label="Add subtask"><Icon name="plus" size={16} /></button>
      </div>
      <div className="hint">Subtask changes are saved immediately.</div>
    </div>
  );
}

export function useTaskDialogs() {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();

  function taskDialog(id?: string) {
    const t = id ? data.tasks.find((x) => x.id === id) : undefined;
    const areas = [...new Set([...DEFAULT_AREAS, ...data.tasks.map((x) => x.area).filter(Boolean)])];
    // Kunci idempotensi dibuat SEKALI saat dialog dibuka: "coba lagi"/klik ganda tidak menggandakan tugas.
    const opId = newUuid();
    const r = recurToForm(t?.recur);
    dlg.open({
      title: t ? "Edit task" : "New task", submit: "Save", wide: true,
      initial: t
        ? { t: t.title, d: t.description, st: t.status, pr: t.priority, area: t.area, start: t.startDate, due: t.dueDate, goal: t.goalId ?? "", ...r, subs: "" }
        : { t: "", d: "", st: "Not started", pr: "Medium", area: "Work", start: "", due: today, goal: "", ...recurToForm(undefined), subs: "" },
      render: (f) => (
        <>
          <TextField name="t" label="Title" req />
          <TextAreaField name="d" label="Description" />
          <div className="row2">
            <SelectField name="pr" label="Priority" options={["High", "Medium", "Low"]} />
            <SelectField name="st" label="Status" options={["Not started", "In progress", "Done"]} />
          </div>
          <div className="row2">
            <TextField name="start" label="Start date" type="date" />
            <TextField name="due" label="Deadline" type="date" />
          </div>
          <div className="row2">
            <SelectField name="area" label="Area / project" options={areas.includes(f.str("area")) || !f.str("area") ? areas : [...areas, f.str("area")]} />
            <SelectField name="goal" label="Linked goal" options={[["", "— None —"], ...data.goals.filter((g) => g.status !== "Cancelled").map((g): [string, string] => [g.id, g.name])]} />
          </div>
          <div className="row2">
            <SelectField name="rep" label="Repeat" options={REPEAT_OPTIONS} hint={f.str("rep") !== "none" ? "The next one is created when you complete this task." : undefined} />
            {f.str("rep") !== "none" && <TextField name="every" label={`Every (${f.str("rep") === "daily" ? "days" : f.str("rep") === "weekly" ? "weeks" : "months"})`} num />}
          </div>
          {f.str("rep") !== "none" && (
            <div className="row2">
              {f.str("rep") === "weekly" && f.str("every") === "1" ? <WeekdayPicker /> : <span />}
              <TextField name="until" label="Repeat until (optional)" type="date" />
            </div>
          )}
          {t ? <SubtaskEditor taskId={t.id} /> : <TextAreaField name="subs" label="Subtasks (one per line, optional)" rows={3} />}
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const start = String(d.start), due = String(d.due);
        if (!String(d.t).trim()) e.t = "Task title is required.";
        if (start && !isValidDate(start)) e.start = "Start date is invalid.";
        if (due && !isValidDate(due)) e.due = "Deadline is invalid.";
        if (start && due && start > due) e.due = "Deadline cannot be before the start date.";
        const rec = buildRecurrence({ rep: String(d.rep), every: String(d.every), days: Array.isArray(d.days) ? d.days : [], until: String(d.until ?? "") }, due);
        if (!rec.ok) Object.assign(e, rec.errors);
        const subs = parseSubtaskLines(String(d.subs ?? ""));
        if (!subs.ok) e.subs = subs.error;
        if (Object.keys(e).length) return e;
        if (!rec.ok || !subs.ok) return;
        const fields = {
          title: String(d.t).trim(), description: String(d.d).trim(), status: d.st as TaskStatus, priority: d.pr as Priority, area: String(d.area),
          startDate: start, dueDate: due, goalId: d.goal ? String(d.goal) : undefined, recur: rec.recur,
        };
        if (t) {
          await repos.tasks.update(t.id, fields);
        } else {
          await repos.tasks.create({ ...fields, opId, subtasks: subs.titles.map((title, i) => ({ id: `n${i}`, title, done: false })) });
        }
        await refresh();
        toast("Task saved");
      },
    });
  }

  return { taskDialog };
}
