"use client";

import { SelectField, TextAreaField, TextField, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { isValidDate, type Priority, type TaskStatus } from "@/lib/domain";

export function useTaskDialogs() {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();

  function taskDialog(id?: string) {
    const t = id ? data.tasks.find((x) => x.id === id) : undefined;
    dlg.open({
      title: t ? "Ubah tugas" : "Tugas baru", submit: "Simpan",
      initial: t
        ? { t: t.title, d: t.description, st: t.status, pr: t.priority, area: t.area, start: t.startDate, due: t.dueDate, rep: t.repeat ?? "Tidak berulang", goal: t.goalId ?? "" }
        : { t: "", d: "", st: "Belum mulai", pr: "Sedang", area: "Pekerjaan", start: "", due: today, rep: "Tidak berulang", goal: "" },
      render: () => (
        <>
          <TextField name="t" label="Judul" req />
          <TextAreaField name="d" label="Deskripsi" />
          <div className="row2">
            <SelectField name="pr" label="Prioritas" options={["Tinggi", "Sedang", "Rendah"]} />
            <SelectField name="st" label="Status" options={["Belum mulai", "Berjalan", "Selesai"]} />
          </div>
          <div className="row2">
            <TextField name="start" label="Tanggal mulai" type="date" />
            <TextField name="due" label="Deadline" type="date" />
          </div>
          <div className="row2">
            <SelectField name="area" label="Area / proyek" options={["Pekerjaan", "Keuangan", "Rumah", "Keluarga", "Kesehatan", "Belajar"]} />
            <SelectField name="rep" label="Berulang (Should)" options={["Tidak berulang", "Harian", "Mingguan", "Bulanan"]} />
          </div>
          <SelectField name="goal" label="Terhubung ke tujuan (Should)" options={[["", "— Tidak ada —"], ...data.goals.map((g): [string, string] => [g.id, g.name])]} />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const start = String(d.start), due = String(d.due);
        if (!String(d.t).trim()) e.t = "Judul tugas wajib diisi.";
        if (start && !isValidDate(start)) e.start = "Tanggal mulai tidak valid.";
        if (due && !isValidDate(due)) e.due = "Deadline tidak valid.";
        if (start && due && start > due) e.due = "Deadline tidak boleh sebelum tanggal mulai.";
        if (Object.keys(e).length) return e;
        const status = d.st as TaskStatus;
        const rec = {
          title: String(d.t).trim(), description: String(d.d).trim(), status, priority: d.pr as Priority, area: String(d.area),
          startDate: start, dueDate: due, repeat: String(d.rep), goalId: d.goal ? String(d.goal) : undefined,
          doneOn: status === "Selesai" ? (t?.doneOn ?? today) : undefined,
        };
        if (t) await repos.tasks.update(t.id, rec);
        else await repos.tasks.create(rec);
        await refresh();
        toast("Tugas tersimpan");
      },
    });
  }

  return { taskDialog };
}
