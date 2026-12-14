"use client";

import { useState } from "react";
import { Alert, Check, Empty, PageHead, Tabs } from "@/components/ui/blocks";
import { Badge, PriorityBadge, TaskStatusBadge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { dueLabel, isOverdue, recurLabel, subtaskProgress } from "@/lib/domain";
import { NotionBar, NotionTaskControl, useNotion } from "@/components/features/work/notion";
import { CalendarTab } from "./calendar-tab";
import { useTaskDialogs } from "./dialogs";
import { useTaskActions } from "./use-task-actions";

type Filter = "semua" | "Not started" | "In progress" | "Done";

export function ActivitiesView() {
  const { data, today, repos, refresh, mode } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const { taskDialog } = useTaskDialogs();
  const { toggleDone, toggleSubtask } = useTaskActions();
  const unavailable = data.modules?.activities === false;
  const [tab, setTab] = useState<"tugas" | "kalender" | "rutin">("tugas");
  const [tf, setTf] = useState<Filter>("semua");
  const [area, setArea] = useState("");
  const fmtKey = data.workspace.prefs.dateFormat;
  const notion = useNotion(mode === "supabase", data.tasks.map((t) => `${t.id}${t.status}${t.title}${t.dueDate}${t.area}`).join("|"));

  const l = data.tasks
    .filter((t) => (tf === "semua" || t.status === tf) && (!area || t.area === area))
    .sort((a, b) => Number(a.status === "Done") - Number(b.status === "Done") || (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  const od = data.tasks.filter((t) => isOverdue(t, today));
  const areas = [...new Set(data.tasks.map((t) => t.area))];
  const cnt = (s: Filter) => (s === "semua" ? data.tasks.length : data.tasks.filter((t) => t.status === s).length);

  return (
    <>
      <PageHead sub={tab === "kalender" ? "Events, tasks and bills by day. Tick an event when it is done." : "Tasks with priority, deadline, and status. Sorted by deadline. Completed tasks from the last 60 days are shown."}>
        {tab === "tugas" && <button type="button" className="btn pri keep" onClick={() => taskDialog()}><Icon name="plus" size={15} /><span className="lb">New task</span></button>}
      </PageHead>
      {unavailable && (
        <Alert kind="wn" icon="alert" role="alert">
          <b>Activities database is not set up yet.</b> Tasks and inbox notes cannot be saved until the database update is applied. Nothing you add will be kept.
        </Alert>
      )}
      <Tabs<"tugas" | "kalender" | "rutin"> label="Activities sections" value={tab} onChange={setTab} tabs={[
        { key: "tugas", label: "Tasks" }, { key: "kalender", label: "Calendar" }, { key: "rutin", label: "Routines & recurring", chip: "Should", disabled: true },
      ]} />
      {tab === "kalender" ? <CalendarTab /> : <>
      <NotionBar n={notion} areas={(notion.status?.areas ?? ["Work"]).join(", ")} />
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
                    {t.area && <span>· {t.area}</span>}
                    {t.recur && <span className="chip" title="Repeats"><Icon name="clock" size={11} /> {recurLabel(t.recur)}</span>}
                    {!!t.subtasks?.length && <span>· {subtaskProgress(t).done}/{subtaskProgress(t).total} subtasks</span>}
                    {t.goalId && <span className="chip"><Icon name="target" size={11} /> {data.goals.find((g) => g.id === t.goalId)?.name}</span>}
                  </div>
                  <div style={{ marginTop: 4 }}><NotionTaskControl n={notion} taskId={t.id} /></div>
                  {!!t.subtasks?.length && (
                    <ul className="sub" style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 2 }} aria-label={`Subtasks of ${t.title}`}>
                      {t.subtasks.map((s) => (
                        <li key={s.id} style={{ display: "flex", alignItems: "center", gap: 6, textDecoration: s.done ? "line-through" : undefined }}>
                          <Check on={s.done} label={`${s.done ? "Uncheck" : "Check"} subtask: ${s.title}`} onToggle={() => toggleSubtask(s.id, !s.done)} /> {s.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><PriorityBadge value={t.priority} /><TaskStatusBadge value={t.status} /></div>
                <button type="button" className="ibtn" onClick={() => taskDialog(t.id)} aria-label={`Edit task ${t.title}`}><Icon name="edit" size={16} /></button>
                <button type="button" className="ibtn" aria-label={`Delete task ${t.title}`}
                  onClick={() => dlg.confirm("Delete task?", <><b>{t.title}</b> will be removed from your lists (it is archived, not erased).</>, "Delete", async () => {
                    await repos.tasks.remove(t.id);
                    await repos.workspace.update({ focusRefs: data.workspace.focusRefs.filter((r) => r !== t.id) });
                    await refresh(); toast("Task deleted", "trash");
                  })}><Icon name="trash" size={16} /></button>
              </div>
            );
          })}
          {!l.length && <Empty>{data.tasks.length ? "No tasks match this filter." : unavailable ? "Tasks are unavailable until the database update is applied." : "No tasks yet. Add your first task."}</Empty>}
        </div>
      </section>
      </>}
    </>
  );
}
