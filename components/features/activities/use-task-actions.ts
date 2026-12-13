"use client";

import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { completionMessage } from "@/lib/domain";

/** Shared task actions (Overview & Activities). Completing goes through `tasks.complete` (repeat successor, idempotent). */
export function useTaskActions() {
  const { data, repos, refresh, fmt } = useApp();
  const toast = useToast();

  async function toggleDone(id: string) {
    const k = data.tasks.find((t) => t.id === id);
    if (!k) return;
    if (k.status === "Done") {
      await repos.tasks.update(id, { status: "Not started" });
      await refresh();
      toast("Task reopened");
      return;
    }
    const { task, next } = await repos.tasks.complete(id);
    await refresh();
    toast(completionMessage(task, next, fmt));
  }

  async function toggleSubtask(subtaskId: string, done: boolean) {
    await repos.tasks.updateSubtask(subtaskId, { done });
    await refresh();
  }

  return { toggleDone, toggleSubtask };
}
