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

type Filter = "semua" | "Belum mulai" | "Berjalan" | "Selesai";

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
    .sort((a, b) => Number(a.status === "Selesai") - Number(b.status === "Selesai") || (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  const od = data.tasks.filter((t) => isOverdue(t, today));
  const areas = [...new Set(data.tasks.map((t) => t.area))];
  const cnt = (s: Filter) => (s === "semua" ? data.tasks.length : data.tasks.filter((t) => t.status === s).length);

  return (
    <>
      <PageHead sub="Tugas dengan prioritas, deadline, dan status. Urut berdasarkan deadline.">
        <button type="button" className="btn pri keep" onClick={() => taskDialog()}><Icon name="plus" size={15} /><span className="lb">Tugas baru</span></button>
      </PageHead>
      <Tabs<"tugas" | "kalender" | "rutin"> label="Bagian Activities" value="tugas" tabs={[
        { key: "tugas", label: "Tugas" }, { key: "kalender", label: "Kalender", chip: "Should", disabled: true }, { key: "rutin", label: "Rutinitas & berulang", chip: "Should", disabled: true },
      ]} />
      {od.length > 0 && <Alert role="alert" icon="alert"><b>{od.length} tugas terlambat:</b> {od.map((t) => t.title).join("; ")}.</Alert>}
      <div className="fbar" style={{ alignItems: "center" }}>
        <div className="chips" role="group" aria-label="Filter status">
          {(["semua", "Belum mulai", "Berjalan", "Selesai"] as Filter[]).map((k) => (
            <button key={k} type="button" className={`btn sm ${tf === k ? "on" : ""}`} aria-pressed={tf === k} onClick={() => setTf(k)}>
              {k === "semua" ? "Semua" : k} ({cnt(k)})
            </button>
          ))}
        </div>
        <select className="in" aria-label="Filter area" style={{ maxWidth: 200 }} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">Semua area</option>{areas.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <section className="w" aria-label="Daftar tugas">
        <div className="list">
          {l.map((t) => {
            const done = t.status === "Selesai";
            return (
              <div className={`li ${done ? "done" : ""}`} key={t.id} style={{ flexWrap: "wrap" }}>
                <Check on={done} label={`${done ? "Batalkan selesai" : "Selesaikan"}: ${t.title}`} onToggle={() => toggleDone(t.id)} />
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
                <button type="button" className="ibtn" onClick={() => taskDialog(t.id)} aria-label={`Ubah tugas ${t.title}`}><Icon name="edit" size={16} /></button>
                <button type="button" className="ibtn" aria-label={`Hapus tugas ${t.title}`}
                  onClick={() => dlg.confirm("Hapus tugas?", <><b>{t.title}</b> akan dihapus permanen.</>, "Hapus", async () => {
                    await repos.tasks.remove(t.id);
                    await repos.workspace.update({ focusRefs: data.workspace.focusRefs.filter((r) => r !== t.id) });
                    await refresh(); toast("Tugas dihapus", "trash");
                  })}><Icon name="trash" size={16} /></button>
              </div>
            );
          })}
          {!l.length && <Empty>Tidak ada tugas untuk filter ini.</Empty>}
        </div>
      </section>
    </>
  );
}
