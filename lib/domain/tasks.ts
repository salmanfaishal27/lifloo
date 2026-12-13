import { addDays, diffDays, formatDate, parseDate, toIso, type DateFormat } from "./time";
import type { Bill, Recurrence, Task } from "./types";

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

/* ---------- Pengulangan & pengingat ---------- */
/** Tambah bulan dengan klem akhir bulan (31 Jan + 1 bln = 28/29 Feb), sama dengan Postgres. */
function addMonths(s: string, n: number): string {
  const d = parseDate(s);
  const day = d.getUTCDate();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return toIso(first);
}

/**
 * Tenggat kejadian berikutnya — cermin `public.task_next_due` (SQL). Selalu > tenggat lama DAN > `floor`
 * (tanggal selesai) sehingga tugas yang telat tidak menumpuk. null = seri berakhir/tak terdefinisi.
 */
export function taskNextDue(r: Recurrence, due: string, floor: string): string | null {
  if (r.freq === "weekly" && r.days?.length) {
    const base = due > floor ? due : floor;
    for (let i = 1; i <= 7; i++) {
      const v = addDays(base, i);
      if (r.days.includes(parseDate(v).getUTCDay())) return v;
    }
    return null;
  }
  for (let k = 1; k <= 5000; k++) {
    const v = r.freq === "daily" ? addDays(due, k * r.interval) : r.freq === "weekly" ? addDays(due, 7 * k * r.interval) : addMonths(due, k * r.interval);
    if (v > due && v > floor) return v;
  }
  return null;
}

/** Periode tagihan berikutnya — cermin `public.bill_next_due`: tenggat lama + satu langkah (tanpa lompat). */
export function billNextDue(freq: Bill["frequency"], due: string): string | null {
  return freq === "Monthly" ? addMonths(due, 1) : freq === "Quarterly" ? addMonths(due, 3) : freq === "Yearly" ? addMonths(due, 12) : null;
}

/** Ringkas aturan berulang untuk UI, mis. "Every 2 weeks" / "Weekly on Mon, Wed". */
export function recurLabel(r?: Recurrence): string {
  if (!r) return "Does not repeat";
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const unit = { daily: "day", weekly: "week", monthly: "month" }[r.freq];
  const base = r.interval === 1 ? { daily: "Daily", weekly: "Weekly", monthly: "Monthly" }[r.freq] : `Every ${r.interval} ${unit}s`;
  const on = r.freq === "weekly" && r.days?.length ? ` on ${[...r.days].sort().map((d) => names[d]).join(", ")}` : "";
  return base + on + (r.until ? ` until ${r.until}` : "");
}

export interface Reminder {
  key: string;
  kind: "task" | "bill";
  state: "overdue" | "today" | "soon";
  /** Negatif = telat. */
  days: number;
  title: string;
  amount?: number;
  dueDate: string;
}

/**
 * Pengingat NYATA dari tugas aktif + tagihan belum dibayar (tanpa contoh). Tugas: telat dan jatuh tempo hari ini.
 * Tagihan: telat, hari ini, dan 1–7 hari ke depan (aturan yang sama dengan view `v_bill_reminders`).
 */
export function deriveReminders(tasks: Task[], bills: Bill[], today: string): Reminder[] {
  const out: Reminder[] = [];
  for (const t of tasks) {
    if (t.status === "Done" || !t.dueDate) continue;
    const days = diffDays(t.dueDate, today);
    if (days <= 0) out.push({ key: `task:${t.id}`, kind: "task", state: days < 0 ? "overdue" : "today", days, title: t.title, dueDate: t.dueDate });
  }
  for (const b of bills) {
    if (b.paid) continue;
    const days = diffDays(b.dueDate, today);
    if (days <= 7) out.push({ key: `bill:${b.id}`, kind: "bill", state: days < 0 ? "overdue" : days === 0 ? "today" : "soon", days, title: b.name, amount: b.amount, dueDate: b.dueDate });
  }
  const rank = { overdue: 0, today: 1, soon: 2 } as const;
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.days - b.days);
}
