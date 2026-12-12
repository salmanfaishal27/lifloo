import { diffDays, formatDate, type DateFormat } from "./time";
import type { Task } from "./types";

export const isOverdue = (t: Task, today: string): boolean => t.status !== "Selesai" && !!t.dueDate && t.dueDate < today;

export function dueLabel(due: string, done: boolean, today: string, f: DateFormat = "short"): string {
  if (!due) return "Tanpa deadline";
  if (done) return formatDate(due, f);
  const n = diffDays(due, today);
  if (n < 0) return `Terlambat ${-n} hari`;
  if (n === 0) return "Hari ini";
  if (n === 1) return "Besok";
  return formatDate(due, f);
}
