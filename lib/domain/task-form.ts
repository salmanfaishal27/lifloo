/** Logika murni formulir tugas (dipisah dari React agar dapat diuji): pengulangan, subtugas, pesan hasil selesai. */
import { isValidDate } from "./time";
import { recurLabel } from "./tasks";
import type { Recurrence, RecurFreq, Task } from "./types";

export const REPEAT_OPTIONS: [string, string][] = [["none", "Does not repeat"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DEFAULT_AREAS = ["Work", "Finance", "Home", "Family", "Health", "Learning"];

export interface RepeatForm { rep: string; every: string; days: string[]; until: string }

/** Nilai formulir -> aturan berulang, atau pesan galat per-field. `none` -> `{ recur: undefined }`. */
export function buildRecurrence(f: RepeatForm, due: string): { ok: true; recur: Recurrence | undefined } | { ok: false; errors: Record<string, string> } {
  if (f.rep === "none" || f.rep === "") return { ok: true, recur: undefined };
  const errors: Record<string, string> = {};
  if (f.rep !== "daily" && f.rep !== "weekly" && f.rep !== "monthly") errors.rep = "Choose how often the task repeats.";
  const every = Number(f.every || "1");
  if (!Number.isInteger(every) || every < 1 || every > 365) errors.every = "Enter a whole number from 1 to 365.";
  if (!due) errors.due = "A repeating task needs a deadline.";
  else if (!isValidDate(due)) errors.due = "Deadline is invalid.";
  if (f.until) {
    if (!isValidDate(f.until)) errors.until = "End date is invalid.";
    else if (due && f.until < due) errors.until = "The end date cannot be before the deadline.";
  }
  const days = f.rep === "weekly" && every === 1 ? [...new Set(f.days.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b) : [];
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, recur: { freq: f.rep as RecurFreq, interval: every, ...(days.length ? { days } : {}), ...(f.until ? { until: f.until } : {}) } };
}

export function recurToForm(r?: Recurrence): RepeatForm {
  return { rep: r?.freq ?? "none", every: String(r?.interval ?? 1), days: (r?.days ?? []).map(String), until: r?.until ?? "" };
}

/** Satu subtugas per baris; baris kosong dibuang, spasi dirapikan, duplikat dipertahankan; melewati batas -> galat. */
export function parseSubtaskLines(text: string, max = 50): { ok: true; titles: string[] } | { ok: false; error: string } {
  const titles = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (titles.length > max) return { ok: false, error: `At most ${max} subtasks.` };
  const long = titles.find((t) => t.length > 200);
  if (long) return { ok: false, error: "Each subtask must be at most 200 characters." };
  return { ok: true, titles };
}

/** Pesan toast setelah menyelesaikan tugas. */
export function completionMessage(task: Task, next: Task | null, fmt: (d: string) => string): string {
  if (next) return `Task completed: ${task.title}. Next repeat created for ${fmt(next.dueDate)}.`;
  if (task.recur) return `Task completed: ${task.title}. This was the last repeat (${recurLabel(task.recur).toLowerCase()}).`;
  return `Task completed: ${task.title}`;
}

export const subtaskProgress = (t: Task): { done: number; total: number } => ({ done: (t.subtasks ?? []).filter((s) => s.done).length, total: (t.subtasks ?? []).length });
