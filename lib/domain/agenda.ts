/**
 * Agenda (acara bertanggal, jam opsional) — fungsi murni: jendela snapshot, validasi jam, urutan,
 * grid bulan (Senin = awal minggu) dan penggabungan agenda + tugas jatuh tempo + tagihan jatuh tempo.
 * Tanggal selalu string YYYY-MM-DD (zona Asia/Jakarta lewat `todayInJakarta`), tidak pernah `new Date()` lokal.
 */
import { addDays, dayOfWeek } from "./time";
import type { AgendaItem, Bill, Task } from "./types";

/** Jendela default snapshot: hari ini −31 s/d +92 hari. */
export const AGENDA_BEFORE_DAYS = 31;
export const AGENDA_AFTER_DAYS = 92;
/** Batas baris per permintaan (list default maupun range). */
export const AGENDA_MAX_ROWS = 500;
/** Rentang `range(from,to)` terpanjang (hari, inklusif) agar satu permintaan tetap kecil. */
export const AGENDA_MAX_SPAN_DAYS = 400;
export const AGENDA_TITLE_MAX = 200;

export function agendaWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -AGENDA_BEFORE_DAYS), to: addDays(today, AGENDA_AFTER_DAYS) };
}

/** Jam kosong ("") = tanpa jam; selain itu HH:MM 24 jam. `00:00` adalah jam sah (tengah malam), bukan "kosong". */
export const isAgendaTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Nilai `time` dari database (HH:MM[:SS] atau null) -> "HH:MM" atau "". */
export function timeFromDb(v: unknown): string {
  if (typeof v !== "string") return "";
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(v);
  return m ? `${m[1]}:${m[2]}` : "";
}

/** Urutan: tanggal, lalu jam (tanpa jam di belakang), lalu id (stabil). */
export function compareAgenda(a: AgendaItem, b: AgendaItem): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time !== b.time) {
    if (!a.time) return 1;
    if (!b.time) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface MonthCell { date: string; day: number; inMonth: boolean }

/** Grid bulan `YYYY-MM`: minggu penuh (Senin–Minggu), sel luar bulan ditandai `inMonth:false`. 4–6 baris. */
export function monthGrid(month: string): MonthCell[][] {
  const first = `${month}-01`;
  const lead = (dayOfWeek(first) + 6) % 7;
  let cur = addDays(first, -lead);
  const weeks: MonthCell[][] = [];
  for (;;) {
    const week: MonthCell[] = [];
    for (let i = 0; i < 7; i++) {
      week.push({ date: cur, day: Number(cur.slice(8)), inMonth: cur.startsWith(month) });
      cur = addDays(cur, 1);
    }
    weeks.push(week);
    if (!cur.startsWith(month) && cur > first) break;
  }
  return weeks;
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Tanggal pertama/terakhir grid yang tampil untuk bulan itu (untuk `range`). */
export function monthSpan(month: string): { from: string; to: string } {
  const g = monthGrid(month);
  return { from: g[0][0].date, to: g[g.length - 1][6].date };
}

export type DayEntryKind = "agenda" | "task" | "bill";
export interface DayEntry { kind: DayEntryKind; id: string; title: string; time: string; done: boolean; sub?: string }

type DayData = { agenda: readonly AgendaItem[]; tasks: readonly Task[]; bills: readonly Bill[] };

/** Isi satu hari: agenda (urut jam) lalu tugas jatuh tempo yang belum selesai lalu tagihan belum dibayar. */
export function dayEntries(date: string, data: DayData): DayEntry[] {
  const ag = data.agenda.filter((a) => a.date === date).sort(compareAgenda)
    .map<DayEntry>((a) => ({ kind: "agenda", id: a.id, title: a.title, time: a.time, done: a.done }));
  const tk = data.tasks.filter((t) => t.dueDate === date && t.status !== "Done")
    .map<DayEntry>((t) => ({ kind: "task", id: t.id, title: t.title, time: "", done: false, sub: t.priority }));
  const bl = data.bills.filter((b) => b.dueDate === date && !b.paid)
    .map<DayEntry>((b) => ({ kind: "bill", id: b.id, title: b.name, time: "", done: false }));
  return [...ag, ...tk, ...bl];
}

export const dayHasEntries = (date: string, data: DayData): boolean =>
  data.agenda.some((a) => a.date === date) || data.tasks.some((t) => t.dueDate === date && t.status !== "Done") || data.bills.some((b) => b.dueDate === date && !b.paid);
