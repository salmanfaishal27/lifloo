"use client";

import { useState } from "react";
import { Alert, Check, Empty, PageHead, Tabs } from "@/components/ui/blocks";
import { Badge, PriorityBadge, TaskStatusBadge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { dueLabel, isOverdue } from "@/lib/domain";
import { useTaskDialogs } from "./dialogs";
import { useTaskActions } from "./use-task-actions";

type Filter = "semua" | "Not started" | "In progress" | "Done";

export function ActivitiesView() {
  const { data, today, repos, refresh } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const { taskDialog } = useTaskDialogs();
  const { toggleDone } = useTaskActions();
  const [tf, setTf] = useState<Filter>("semua");
  const [area, setArea] = useState("");
  const fmtKey = data.workspace.prefs.dateFormat;

  const l = data.tasks
    .filter((t) => (tf === "semua" || t.status === tf) && (!area || t.area === area))
    .sort((a, b) => Number(a.status === "Done") - Number(b.status === "Done") || (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  const od = data.tasks.filter((t) => isOverdue(t, today));
  const areas = [...new Set(data.tasks.map((t) => t.area))];
  const cnt = (s: Filter) => (s === "semua" ? data.tasks.length : data.tasks.filter((t) => t.status === s).length);

  return (
    <>
      <PageHead sub="Tasks with priority, deadline, and status. Sorted by deadline.">
        <button type="button" className="btn pri keep" onClick={() => taskDialog()}><Icon name="plus" size={15} /><span className="lb">New task</span></button>
      </PageHead>
      <Tabs<"tugas" | "kalender" | "rutin"> label="Activities sections" value="tugas" tabs={[
        { key: "tugas", label: "Tasks" }, { key: "kalender", label: "Calendar", chip: "Should", disabled: true }, { key: "rutin", label: "Routines & recurring", chip: "Should", disabled: true },
      ]} />
      {od.length > 0 && <Alert role="alert" icon="alert"><b>{od.length} overdue {od.length === 1 ? "task" : "tasks"}:</b> {od.map((t) => t.title).join("; ")}.</Alert>}
      <div className="fbar" style={{ alignItems: "center" }}>
        <div className="chips" role="group" aria-label="Status filter">
          {(["semua", "Not started", "In progress", "Done"] as Filter[]).map((k) => (
            <button key={k} type="button" className={`btn sm ${tf === k ? "on" : ""}`} aria-pressed={tf === k} onClick={() => setTf(k)}>
              {k === "semua" ? "All" : k} ({cnt(k)})
            </button>
          ))}
        </div>
        <select className="in" aria-label="Area filter" style={{ maxWidth: 200 }} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">All areas</option>{areas.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <section className="w" aria-label="Task list">
        <div className="list">
          {l.map((t) => {
            const done = t.status === "Done";
            return (
              <div className={`li ${done ? "done" : ""}`} key={t.id} style={{ flexWrap: "wrap" }}>
                <Check on={done} label={`${done ? "Mark as not done" : "Complete"}: ${t.title}`} onToggle={() => toggleDone(t.id)} />
                <div className="grow" style={{ minWidth: 180 }}>
                  <div className="t">{t.title}</div>
                  <div className="s" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 3 }}>
                    {isOverdue(t, today)
                      ? <Badge kind="er" icon="alert">{dueLabel(t.dueDate, false, today, fmtKey)}</Badge>
                      : <span><Icon name="cal" size={12} /> {dueLabel(t.dueDate, done, today, fmtKey)}</span>}
                    <span>· {t.area}</span>
                    {t.goalId && <span className="chip"><Icon name="target" size={11} /> {data.goals.find((g) => g.id === t.goalId)?.name}</span>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><PriorityBadge value={t.priority} /><TaskStatusBadge value={t.status} /></div>
                <button type="button" className="ibtn" onClick={() => taskDialog(t.id)} aria-label={`Edit task ${t.title}`}><Icon name="edit" size={16} /></button>
                <button type="button" className="ibtn" aria-label={`Delete task ${t.title}`}
                  onClick={() => dlg.confirm("Delete task?", <><b>{t.title}</b> will be permanently deleted.</>, "Delete", async () => {
                    await repos.tasks.remove(t.id);
                    await repos.workspace.update({ focusRefs: data.workspace.focusRefs.filter((r) => r !== t.id) });
                    await refresh(); toast("Task deleted", "trash");
                  })}><Icon name="trash" size={16} /></button>
              </div>
            );
          })}
          {!l.length && <Empty>{data.tasks.length ? "No tasks match this filter." : "No tasks yet."}</Empty>}
        </div>
      </section>
    </>
  );
}
