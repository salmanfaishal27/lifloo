import { rp, clamp } from "./money";
import { adherence, streak, type CheckinSet } from "./habits";
import type { Goal, Habit } from "./types";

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

/* ---------- Tautan goal <-> habit (Phase 10, Batch 8) ---------- */

/** Habit AKTIF (tidak diarsipkan) yang ditautkan ke goal ini, urut nama. Murni dan deterministik. */
export function habitsForGoal(habits: readonly Habit[], goalId: string): Habit[] {
  return habits.filter((h) => !h.archived && h.goalId === goalId).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Goal yang dapat dipilih di dialog habit: hanya Planned/Active; goal yang sudah tertaut tetap muncul agar tidak hilang diam-diam. */
export function linkableGoals(goals: readonly Goal[], currentGoalId?: string | null): Goal[] {
  return goals.filter((g) => g.status === "Planned" || g.status === "Active" || g.id === currentGoalId);
}

export interface GoalHabitStats {
  habits: Habit[];
  /** Total hari terjadwal / selesai pada jendela (semua habit tertaut). */
  scheduled: number;
  done: number;
  /** Adherence gabungan (done ÷ scheduled, dibulatkan); null bila tidak ada hari terjadwal (mis. tanpa habit). */
  pct: number | null;
  /** Streak terpanjang yang sedang berjalan di antara habit tertaut. */
  bestStreak: number;
}

/**
 * Ringkasan habit tertaut: adherence gabungan `days` hari terakhir (berakhir `today`) dan streak terbaik.
 * Tidak menyimpan apa pun dan tidak mengubah progres goal; `goalProgressFromHabits` memakainya bila diminta.
 */
export function goalHabitStats(habits: readonly Habit[], goalId: string, set: CheckinSet, today: string, days = 30): GoalHabitStats {
  const linked = habitsForGoal(habits, goalId);
  let scheduled = 0, done = 0, best = 0;
  for (const h of linked) {
    const a = adherence(h, set, days, today);
    scheduled += a.scheduled; done += a.done;
    best = Math.max(best, streak(h, set, today));
  }
  return { habits: linked, scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : null, bestStreak: best };
}

/** Progres goal yang BERASAL dari habit tertaut (opsional, tidak menggantikan `goalProgress`). null bila belum ada data. */
export function goalProgressFromHabits(stats: GoalHabitStats): GoalProgress | null {
  if (stats.pct === null) return null;
  return { pct: stats.pct, label: `${stats.done} of ${stats.scheduled} scheduled habit days done (30 days)` };
}
