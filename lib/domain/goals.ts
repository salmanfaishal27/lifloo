import { rp, clamp } from "./money";
import type { Goal } from "./types";

export interface GoalProgress {
  pct: number;
  label: string;
  current?: number;
}

/**
 * Progres tujuan, dihitung (tidak disimpan).
 * - metode milestone: milestone selesai ÷ total.
 * - metode nilai: nilai saat ini ÷ target, dibatasi 0–100. Bila tujuan terhubung ke akun,
 *   `linkedBalance` (saldo akun) menjadi nilai saat ini.
 */
export function goalProgress(g: Goal, linkedBalance?: number): GoalProgress {
  if (g.method === "milestone") {
    const total = g.milestones.length;
    const done = g.milestones.filter((m) => m.done).length;
    return {
      pct: total ? Math.round((done / total) * 100) : 0,
      label: total ? `${done} of ${total} milestones done` : "No milestones yet",
    };
  }
  const target = g.target ?? 0;
  const current = g.linkedAccountId ? (linkedBalance ?? 0) : (g.current ?? 0);
  const pct = target > 0 ? clamp(Math.round((current / target) * 100), 0, 100) : 0;
  return {
    pct,
    current,
    label: g.unit === "Rp" ? `${rp(current)} of ${rp(target)}` : `${current} of ${target} ${g.unit ?? ""}`.trim(),
  };
}
