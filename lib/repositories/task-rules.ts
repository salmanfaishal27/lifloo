/**
 * Aturan data tugas yang SAMA untuk semua adapter (memory, supabase): pesan galat seragam dan cermin CHECK database
 * (tasks_recur_needs_due, tasks_recur_days_weekly, tasks_recur_until_ok, tasks_dates_order).
 */
import { isValidDate } from "../domain/time";
import type { Recurrence } from "../domain/types";
import { InvalidInputError } from "./errors";

export const RECUR_FREQS = ["daily", "weekly", "monthly"] as const;

export function assertOptionalDate(v: unknown, field: string): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !isValidDate(v)) throw new InvalidInputError(`${field} must be a valid date (YYYY-MM-DD).`);
  return v;
}

export function assertDateOrder(start: string, due: string): void {
  if (start && due && start > due) throw new InvalidInputError("The deadline cannot be before the start date.");
}

/** Validasi pengulangan terhadap tenggat; mengembalikan bentuk normal (hari terurut) atau undefined. */
export function assertRecurrence(recur: Recurrence | undefined, due: string): Recurrence | undefined {
  if (!recur) return undefined;
  if (!RECUR_FREQS.includes(recur.freq)) throw new InvalidInputError("Repeat must be daily, weekly or monthly.");
  if (!Number.isInteger(recur.interval) || recur.interval < 1 || recur.interval > 365) throw new InvalidInputError("Repeat interval must be a whole number from 1 to 365.");
  if (!due) throw new InvalidInputError("A repeating task needs a deadline.");
  const out: Recurrence = { freq: recur.freq, interval: recur.interval };
  if (recur.days !== undefined && recur.days.length) {
    if (recur.freq !== "weekly" || recur.interval !== 1) throw new InvalidInputError("Specific weekdays are only available for tasks that repeat every week.");
    if (recur.days.length > 7 || !recur.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) || new Set(recur.days).size !== recur.days.length) {
      throw new InvalidInputError("Select between one and seven distinct weekdays.");
    }
    out.days = [...recur.days].sort((a, b) => a - b);
  }
  const until = assertOptionalDate(recur.until, "Repeat end date");
  if (until) {
    if (until < due) throw new InvalidInputError("The repeat end date cannot be before the deadline.");
    out.until = until;
  }
  return out;
}
