"use client";

import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";

/** Shared task actions (Overview & Activities). */
export function useTaskActions() {
  const { data, repos, refresh, today } = useApp();
  const toast = useToast();

  async function toggleDone(id: string) {
    const k = data.tasks.find((t) => t.id === id);
    if (!k) return;
    if (k.status === "Done") {
      await repos.tasks.update(id, { status: "Not started", doneOn: undefined });
      toast("Task reopened");
    } else {
      await repos.tasks.update(id, { status: "Done", doneOn: today });
      toast("Task completed: " + k.title);
    }
    await refresh();
  }

  return { toggleDone };
}
