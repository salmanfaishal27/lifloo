"use client";

import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";

/** Aksi tugas bersama (Overview & Activities). */
export function useTaskActions() {
  const { data, repos, refresh, today } = useApp();
  const toast = useToast();

  async function toggleDone(id: string) {
    const k = data.tasks.find((t) => t.id === id);
    if (!k) return;
    if (k.status === "Selesai") {
      await repos.tasks.update(id, { status: "Belum mulai", doneOn: undefined });
      toast("Tugas dibuka kembali");
    } else {
      await repos.tasks.update(id, { status: "Selesai", doneOn: today });
      toast("Tugas selesai: " + k.title);
    }
    await refresh();
  }

  return { toggleDone };
}
