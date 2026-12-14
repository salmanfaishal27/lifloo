"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkTask } from "@/lib/notion/work";

export interface WorkState {
  status: "idle" | "loading" | "ready" | "not_configured" | "error";
  tasks: WorkTask[];
  truncated: boolean;
  fetchedAt: string | null;
  message: string;
}
const INIT: WorkState = { status: "idle", tasks: [], truncated: false, fetchedAt: null, message: "" };

/**
 * Memuat daftar Work dari /api/v1/work/tasks SETELAH render (tidak pernah di snapshot server). Kegagalan tidak melempar:
 * jadi state `error`/`not_configured` agar halaman lain tetap jalan. Isi hanya disimpan di state React (tidak di storage).
 */
export function useWorkTasks(enabled: boolean, includeDone: boolean) {
  const [state, setState] = useState<WorkState>(INIT);
  const seq = useRef(0);
  const load = useCallback(async (fresh = false) => {
    if (!enabled) return;
    const my = ++seq.current;
    setState((s) => ({ ...s, status: s.status === "ready" ? "ready" : "loading", message: "" }));
    try {
      const res = await fetch(`/api/v1/work/tasks?includeDone=${includeDone ? 1 : 0}${fresh ? "&fresh=1" : ""}`, { credentials: "same-origin", cache: "no-store" });
      const payload = await res.json().catch(() => null) as { data?: { tasks: WorkTask[]; truncated: boolean; fetchedAt: string }; error?: { code?: string; message?: string } } | null;
      if (my !== seq.current) return;
      if (res.ok && payload?.data) { setState({ status: "ready", tasks: payload.data.tasks, truncated: payload.data.truncated, fetchedAt: payload.data.fetchedAt, message: "" }); return; }
      if (payload?.error?.code === "work_not_configured") { setState({ ...INIT, status: "not_configured" }); return; }
      setState((s) => ({ ...s, status: "error", message: payload?.error?.message ?? "Could not load work tasks." }));
    } catch {
      if (my === seq.current) setState((s) => ({ ...s, status: "error", message: "Could not reach the server. Check your connection." }));
    }
  }, [enabled, includeDone]);
  useEffect(() => { void load(); }, [load]);
  return { ...state, refresh: () => load(true) };
}
