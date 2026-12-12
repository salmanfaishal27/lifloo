import { addDays, dayOfWeek, type DateRange } from "./time";
import type { Habit, HabitCheckin } from "./types";

export type CheckinSet = ReadonlySet<string>;
export const checkinKey = (habitId: string, date: string): string => `${habitId}|${date}`;
export const buildCheckinSet = (checkins: readonly HabitCheckin[]): CheckinSet =>
  new Set(checkins.map((c) => checkinKey(c.habitId, c.date)));

export const isScheduled = (h: Habit, date: string): boolean => h.days.includes(dayOfWeek(date));
export const hasCheckin = (h: Habit, date: string, set: CheckinSet): boolean => set.has(checkinKey(h.id, date));

/**
 * Streak = jumlah hari TERJADWAL berurutan yang sudah check-in, mundur dari hari ini.
 * Hari tidak terjadwal dilewati (tidak memutus). Hari ini yang terjadwal tetapi belum
 * check-in tidak memutus streak (masih ada waktu).
 */
export function streak(h: Habit, set: CheckinSet, today: string): number {
  let d = today;
  let n = 0;
  if (isScheduled(h, d) && !hasCheckin(h, d, set)) d = addDays(d, -1);
  for (let i = 0; i < 400; i++) {
    if (isScheduled(h, d)) {
      if (hasCheckin(h, d, set)) n++;
      else break;
    }
    d = addDays(d, -1);
  }
  return n;
}

export interface Adherence {
  scheduled: number;
  done: number;
  pct: number;
}

/** Adherence N hari terakhir berakhir di `end`: check-in ÷ hari terjadwal. */
export function adherence(h: Habit, set: CheckinSet, days: number, end: string): Adherence {
  let scheduled = 0;
  let done = 0;
  for (let i = 0; i < days; i++) {
    const d = addDays(end, -i);
    if (isScheduled(h, d)) {
      scheduled++;
      if (hasCheckin(h, d, set)) done++;
    }
  }
  return { scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : 0 };
}

/** Adherence pada rentang tanggal (tanggal setelah `today` tidak dihitung). */
export function adherenceInRange(h: Habit, set: CheckinSet, range: DateRange, today: string): Adherence {
  let scheduled = 0;
  let done = 0;
  for (let d = range[0]; d <= range[1]; d = addDays(d, 1)) {
    if (d > today) break;
    if (isScheduled(h, d)) {
      scheduled++;
      if (hasCheckin(h, d, set)) done++;
    }
  }
  return { scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : 0 };
}
