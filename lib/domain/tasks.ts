import { diffDays, formatDate, type DateFormat } from "./time";
import type { Task } from "./types";

export const isOverdue = (t: Task, today: string): boolean => t.status !== "Done" && !!t.dueDate && t.dueDate < today;

export function dueLabel(due: string, done: boolean, today: string, f: DateFormat = "short"): string {
  if (!due) return "No deadline";
  if (done) return formatDate(due, f);
  const n = diffDays(due, today);
  if (n < 0) return `${-n} ${-n === 1 ? "day" : "days"} overdue`;
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  return formatDate(due, f);
}
