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
      title: t ? "Edit task" : "New task", submit: "Save",
      initial: t
        ? { t: t.title, d: t.description, st: t.status, pr: t.priority, area: t.area, start: t.startDate, due: t.dueDate, rep: t.repeat ?? "Does not repeat", goal: t.goalId ?? "" }
        : { t: "", d: "", st: "Not started", pr: "Medium", area: "Work", start: "", due: today, rep: "Does not repeat", goal: "" },
      render: () => (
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
            <SelectField name="area" label="Area / project" options={["Work", "Finance", "Home", "Family", "Health", "Learning"]} />
            <SelectField name="rep" label="Repeat (Should)" options={["Does not repeat", "Daily", "Weekly", "Monthly"]} />
          </div>
          <SelectField name="goal" label="Linked goal (Should)" options={[["", "— None —"], ...data.goals.map((g): [string, string] => [g.id, g.name])]} />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const start = String(d.start), due = String(d.due);
        if (!String(d.t).trim()) e.t = "Task title is required.";
        if (start && !isValidDate(start)) e.start = "Start date is invalid.";
        if (due && !isValidDate(due)) e.due = "Deadline is invalid.";
        if (start && due && start > due) e.due = "Deadline cannot be before the start date.";
        if (Object.keys(e).length) return e;
        const status = d.st as TaskStatus;
        const rec = {
          title: String(d.t).trim(), description: String(d.d).trim(), status, priority: d.pr as Priority, area: String(d.area),
          startDate: start, dueDate: due, repeat: String(d.rep), goalId: d.goal ? String(d.goal) : undefined,
          doneOn: status === "Done" ? (t?.doneOn ?? today) : undefined,
        };
        if (t) await repos.tasks.update(t.id, rec);
        else await repos.tasks.create(rec);
        await refresh();
        toast("Task saved");
      },
    });
  }

  return { taskDialog };
}
