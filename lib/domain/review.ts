/**
 * Review berkala (Phase 10, Batch 3a): periode minggu (Senin–Minggu) / bulan kalender dan ringkasan angka
 * deterministik dari data yang sudah dimuat. Murni: tanpa jaringan, tanpa `new Date()` lokal, tanpa AI.
 * Angka memakai fungsi domain yang sudah dites (finance/habits/goals/journal); bagian yang datanya tidak
 * dimuat (di luar jendela snapshot atau modul tidak tersedia) ditandai `available:false`, bukan angka palsu.
 */
import { budgetPercent, budgetStatus, loanTotals, moneyRole, spentInCategory, sumByKind, type BudgetStatus, type LoanTotals } from "./finance";
import { goalProgress } from "./goals";
import { hasCheckin, isScheduled, adherenceInRange, streak, type CheckinSet } from "./habits";
import { moodAverage, moodCounts } from "./journal";
import { addDays, dayOfWeek, diffDays, inRange, monthOf, type DateRange } from "./time";
import { shiftMonth } from "./agenda";
import type { AgendaItem, Bill, Budget, Goal, Habit, JournalEntry, Task, Transaction } from "./types";

export type ReviewKind = "weekly" | "monthly";
/** 0 = Minggu … 6 = Sabtu. Keputusan pemilik: Senin. */
export const REVIEW_WEEK_START = 1;
export const REVIEW_TOP_CATEGORIES = 5;
export const REVIEW_TAG = "review";

export interface ReviewPeriod {
  kind: ReviewKind;
  /** Awal & akhir PENUH periode (inklusif). */
  start: string;
  end: string;
  /** Akhir efektif = min(end, today); periode berjalan baru "sampai hari ini". */
  effEnd: string;
  inProgress: boolean;
  /** Belum dimulai (start > today). */
  future: boolean;
  /** Periode pembanding dengan jumlah hari berlalu yang sama (apel-ke-apel). */
  prev: { start: string; end: string };
  /** `2026-W50` atau `2026-11` */
  key: string;
}

const lastDayOfMonth = (month: string): string => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** Awal minggu yang memuat `date`. */
export function weekStartOf(date: string, weekStart: number = REVIEW_WEEK_START): string {
  return addDays(date, -((dayOfWeek(date) - weekStart + 7) % 7));
}

/** Kunci minggu ISO-8601 (Senin awal; Kamis menentukan tahun): `2026-W50`, `2026-W53`, `2027-W01`. */
export function isoWeekKey(date: string): string {
  const monday = weekStartOf(date, 1);
  const thursday = addDays(monday, 3);
  const year = thursday.slice(0, 4);
  const week = Math.floor(diffDays(thursday, `${year}-01-01`) / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function bounds(kind: ReviewKind, anchor: string, weekStart: number): { start: string; end: string } {
  if (kind === "weekly") {
    const start = weekStartOf(anchor, weekStart);
    return { start, end: addDays(start, 6) };
  }
  const m = monthOf(anchor);
  return { start: `${m}-01`, end: lastDayOfMonth(m) };
}

/** Periode yang memuat `anchor`. `today` menentukan status berjalan/depan dan batas pembanding. */
export function reviewPeriod(kind: ReviewKind, anchor: string, today: string, weekStart: number = REVIEW_WEEK_START): ReviewPeriod {
  const { start, end } = bounds(kind, anchor, weekStart);
  const effEnd = end < today ? end : today;
  const elapsed = Math.max(0, diffDays(effEnd, start) + 1);
  const prevFull = kind === "weekly"
    ? { start: addDays(start, -7), end: addDays(start, -1) }
    : (() => { const pm = shiftMonth(monthOf(start), -1); return { start: `${pm}-01`, end: lastDayOfMonth(pm) }; })();
  // Periode berjalan dibanding periode lalu dengan jumlah hari yang sama; periode selesai dibanding periode penuh.
  const inProgress = start <= today && today < end;
  const prevEnd = inProgress ? addDays(prevFull.start, Math.max(0, elapsed - 1)) : prevFull.end;
  return {
    kind, start, end, effEnd, inProgress, future: start > today,
    prev: { start: prevFull.start, end: prevEnd < prevFull.end ? prevEnd : prevFull.end },
    key: kind === "weekly" ? isoWeekKey(start) : monthOf(start),
  };
}

/** Geser n periode (negatif = mundur). */
export function shiftReviewPeriod(p: ReviewPeriod, n: number, today: string, weekStart: number = REVIEW_WEEK_START): ReviewPeriod {
  const anchor = p.kind === "weekly" ? addDays(p.start, 7 * n) : `${shiftMonth(monthOf(p.start), n)}-01`;
  return reviewPeriod(p.kind, anchor, today, weekStart);
}

/** Judul entri jurnal refleksi: `Weekly review 2026-W50` / `Monthly review 2026-11`. */
export const reviewTitle = (p: Pick<ReviewPeriod, "kind" | "key">): string => `${p.kind === "weekly" ? "Weekly" : "Monthly"} review ${p.key}`;

/** Rentang tanggal yang harus tercakup data untuk periode + pembandingnya. */
export const reviewNeedRange = (p: ReviewPeriod): DateRange => [p.prev.start, p.end];

/* ---------- Perbandingan ---------- */

export interface Delta {
  diff: number;
  /** Persen perubahan terhadap periode lalu; null bila pembanding 0 (pembagi nol). */
  pct: number | null;
  dir: "up" | "down" | "flat";
}
export function delta(cur: number, prev: number): Delta {
  const diff = cur - prev;
  return { diff, pct: prev === 0 ? null : Math.round((diff / Math.abs(prev)) * 100), dir: diff > 0 ? "up" : diff < 0 ? "down" : "flat" };
}

/** Pengeluaran per kategori dalam rentang (transfer, income & pinjaman tidak dihitung; jumlahnya = total pengeluaran + `loanTotals().shared`), urut jumlah turun lalu nama (stabil saat seri). */
export function expenseByCategory(txs: readonly Transaction[], range: DateRange): { category: string; amount: number }[] {
  const by = new Map<string, number>();
  for (const t of txs) if (moneyRole(t) === "expense" && inRange(t.date, range)) by.set(t.category, (by.get(t.category) ?? 0) + t.amount);
  return [...by].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
}

/* ---------- Masukan & hasil ---------- */

/** Apa yang benar-benar dimuat. `null` = seluruh riwayat dimuat (tanpa batas bawah). */
export interface ReviewCoverage {
  txFrom: string | null;
  doneTasksFrom: string | null;
  checkinsFrom: string | null;
  /** false = modul tabel belum ada di database. */
  activities: boolean;
  agenda: boolean;
}
export interface ReviewInput {
  transactions: readonly Transaction[];
  tasks: readonly Task[];
  habits: readonly Habit[];
  checkinSet: CheckinSet;
  budgets: readonly Budget[];
  bills: readonly Bill[];
  journal: readonly JournalEntry[];
  goals: readonly Goal[];
  agenda: readonly AgendaItem[];
  coverage: ReviewCoverage;
}

type Avail<T> = ({ available: true } & T) | { available: false; reason: string };
const OUTSIDE = "n/a — outside the loaded window";
const covered = (from: string | null, needStart: string): boolean => from === null || needStart >= from;

export interface TasksReview {
  completed: number;
  /** null bila periode pembanding di luar jendela yang dimuat. */
  prevCompleted: number | null; completedDelta: Delta | null;
  dueInPeriod: number; dueDone: number;
  /** Jatuh tempo dalam periode, belum selesai, dan sudah lewat hari ini. */
  overdue: number;
}
export interface HabitRow { id: string; name: string; done: number; scheduled: number; pct: number | null; prevPct: number | null; longestStreak: number; currentStreak: number | null }
export interface HabitsReview { rows: HabitRow[]; done: number; scheduled: number; pct: number | null; prevPct: number | null }
/** `sharePct` = bagian dari belanja sebelum patungan yang diganti, supaya tidak pernah melebihi 100%. */
export interface CategoryRow { category: string; amount: number; sharePct: number; prevAmount: number }
export interface BudgetRow { category: string; budget: number; spent: number; pct: number; status: BudgetStatus }
export interface MoneyReview {
  income: number; expense: number; net: number;
  prev: { available: boolean; income: number; expense: number; net: number };
  incomeDelta: Delta | null; expenseDelta: Delta | null; netDelta: Delta | null;
  topCategories: CategoryRow[];
  loans: LoanTotals;
  txCount: number;
  budgetMonth: string;
  /** null bila transaksi bulan anggaran tidak lengkap dimuat. */
  budgets: BudgetRow[] | null;
  billsPaid: { count: number; amount: number };
  billsUnpaid: { count: number; amount: number; overdue: number };
}
export interface JournalReview {
  entries: number; prevEntries: number; entriesDelta: Delta;
  moodAvg: number | null; prevMoodAvg: number | null;
  moodTrend: "up" | "down" | "flat" | null;
  moodCounts: Record<1 | 2 | 3 | 4 | 5, number>;
}
export interface GoalRow { id: string; name: string; pct: number; milestonesDone: number; updates: number }
export interface GoalsReview { milestonesDone: number; prevMilestonesDone: number; updates: number; active: number; rows: GoalRow[] }
export interface AgendaReview { events: number; done: number; prevEvents: number }

export interface Review {
  period: ReviewPeriod;
  /** Rentang yang dihitung (start..effEnd) dan pembanding. */
  range: DateRange;
  prevRange: DateRange;
  tasks: Avail<TasksReview>;
  habits: Avail<HabitsReview>;
  money: Avail<MoneyReview>;
  journal: Avail<JournalReview>;
  goals: Avail<GoalsReview>;
  agenda: Avail<AgendaReview>;
  /** Tugas dibuat: tidak dicatat per tugas (tidak ada kolom tanggal dibuat) — ditampilkan jujur sebagai tidak tersedia. */
  tasksCreated: null;
}

const pctOf = (done: number, scheduled: number): number | null => (scheduled ? Math.round((done / scheduled) * 100) : null);

/** Hari terjadwal berurutan terpanjang yang di-check-in di dalam rentang (hari tak terjadwal tidak memutus). */
export function longestStreakInRange(h: Habit, set: CheckinSet, range: DateRange, today: string): number {
  let best = 0, run = 0;
  for (let d = range[0]; d <= range[1] && d <= today; d = addDays(d, 1)) {
    if (!isScheduled(h, d)) continue;
    if (hasCheckin(h, d, set)) { run++; if (run > best) best = run; } else run = 0;
  }
  return best;
}

export function buildReview(period: ReviewPeriod, data: ReviewInput, today: string): Review {
  const range: DateRange = [period.start, period.effEnd];
  const prevRange: DateRange = [period.prev.start, period.prev.end];
  const cov = data.coverage;
  const empty = period.future || range[1] < range[0];
  const unavailableFuture = "This period has not started yet.";

  /* Tasks */
  let tasks: Review["tasks"];
  if (empty) tasks = { available: false, reason: unavailableFuture };
  else if (!cov.activities) tasks = { available: false, reason: "Tasks module is not available yet." };
  else {
    const doneOk = covered(cov.doneTasksFrom, period.start);
    const prevDoneOk = covered(cov.doneTasksFrom, period.prev.start);
    if (!doneOk) tasks = { available: false, reason: OUTSIDE };
    else {
      const countDone = (r: DateRange) => data.tasks.filter((t) => t.doneOn && inRange(t.doneOn, r)).length;
      const completed = countDone(range);
      const prevCompleted = prevDoneOk ? countDone(prevRange) : null;
      const due = data.tasks.filter((t) => t.dueDate && inRange(t.dueDate, range));
      tasks = {
        available: true, completed, prevCompleted,
        completedDelta: prevCompleted === null ? null : delta(completed, prevCompleted),
        dueInPeriod: due.length,
        dueDone: due.filter((t) => t.status === "Done").length,
        overdue: due.filter((t) => t.status !== "Done" && t.dueDate < today).length,
      };
    }
  }

  /* Habits */
  let habits: Review["habits"];
  const active = data.habits.filter((h) => !h.archived);
  if (empty) habits = { available: false, reason: unavailableFuture };
  else if (!covered(cov.checkinsFrom, period.start)) habits = { available: false, reason: OUTSIDE };
  else {
    const prevOk = covered(cov.checkinsFrom, period.prev.start);
    const rows = active.map<HabitRow>((h) => {
      const a = adherenceInRange(h, data.checkinSet, range, today);
      const p = prevOk ? adherenceInRange(h, data.checkinSet, prevRange, today) : null;
      return {
        id: h.id, name: h.name, done: a.done, scheduled: a.scheduled, pct: pctOf(a.done, a.scheduled), prevPct: p ? pctOf(p.done, p.scheduled) : null,
        longestStreak: longestStreakInRange(h, data.checkinSet, range, today),
        currentStreak: period.start <= today && today <= period.end ? streak(h, data.checkinSet, today) : null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const done = rows.reduce((s, r) => s + r.done, 0), scheduled = rows.reduce((s, r) => s + r.scheduled, 0);
    let pd = 0, ps = 0;
    if (prevOk) for (const h of active) { const p = adherenceInRange(h, data.checkinSet, prevRange, today); pd += p.done; ps += p.scheduled; }
    habits = { available: true, rows, done, scheduled, pct: pctOf(done, scheduled), prevPct: prevOk ? pctOf(pd, ps) : null };
  }

  /* Money */
  let money: Review["money"];
  if (empty) money = { available: false, reason: unavailableFuture };
  else if (!covered(cov.txFrom, period.start)) money = { available: false, reason: OUTSIDE };
  else {
    const prevOk = covered(cov.txFrom, period.prev.start);
    const sum = (kind: "income" | "expense", r: DateRange) => sumByKind(data.transactions, kind, r);
    const loans = loanTotals(data.transactions, range);
    const income = sum("income", range), expense = sum("expense", range);
    const pIncome = prevOk ? sum("income", prevRange) : 0, pExpense = prevOk ? sum("expense", prevRange) : 0;
    const cats = expenseByCategory(data.transactions, range), spent = expense + loans.shared;
    const prevCats = prevOk ? new Map(expenseByCategory(data.transactions, prevRange).map((c) => [c.category, c.amount])) : new Map<string, number>();
    const budgetMonth = monthOf(period.effEnd);
    const budgetsOk = covered(cov.txFrom, `${budgetMonth}-01`);
    const budgetRows = data.budgets.filter((b) => b.month === budgetMonth && b.amount > 0).map<BudgetRow>((b) => {
      const used = spentInCategory(data.transactions, b.category, budgetMonth);
      const pct = budgetPercent(used, b.amount);
      return { category: b.category, budget: b.amount, spent: used, pct: Math.round(pct), status: budgetStatus(pct) };
    }).sort((a, b) => b.pct - a.pct || a.category.localeCompare(b.category));
    const paid = data.bills.filter((b) => b.paid && b.paidOn && inRange(b.paidOn, range));
    const unpaid = data.bills.filter((b) => !b.paid && inRange(b.dueDate, range));
    money = {
      available: true, income, expense, net: income - expense,
      prev: { available: prevOk, income: pIncome, expense: pExpense, net: pIncome - pExpense },
      incomeDelta: prevOk ? delta(income, pIncome) : null,
      expenseDelta: prevOk ? delta(expense, pExpense) : null,
      netDelta: prevOk ? delta(income - expense, pIncome - pExpense) : null,
      topCategories: cats.slice(0, REVIEW_TOP_CATEGORIES).map((c) => ({ ...c, sharePct: Math.round((c.amount / spent) * 100), prevAmount: prevCats.get(c.category) ?? 0 })),
      loans,
      txCount: data.transactions.filter((t) => t.kind !== "transfer" && inRange(t.date, range)).length,
      budgetMonth,
      budgets: budgetsOk ? budgetRows : null,
      billsPaid: { count: paid.length, amount: paid.reduce((s, b) => s + b.amount, 0) },
      billsUnpaid: { count: unpaid.length, amount: unpaid.reduce((s, b) => s + b.amount, 0), overdue: unpaid.filter((b) => b.dueDate < today).length },
    };
  }

  /* Journal (entri refleksi `review` tidak dihitung) */
  let journal: Review["journal"];
  if (empty) journal = { available: false, reason: unavailableFuture };
  else {
    const entries = data.journal.filter((j) => !j.tags.includes(REVIEW_TAG));
    const cur = entries.filter((j) => inRange(j.date, range)), prev = entries.filter((j) => inRange(j.date, prevRange));
    const moodAvg = moodAverage(cur), prevMoodAvg = moodAverage(prev);
    const trend = moodAvg === null || prevMoodAvg === null ? null : Math.abs(moodAvg - prevMoodAvg) < 0.05 ? "flat" : moodAvg > prevMoodAvg ? "up" : "down";
    journal = { available: true, entries: cur.length, prevEntries: prev.length, entriesDelta: delta(cur.length, prev.length), moodAvg, prevMoodAvg, moodTrend: trend, moodCounts: moodCounts(cur) };
  }

  /* Goals */
  let goals: Review["goals"];
  if (empty) goals = { available: false, reason: unavailableFuture };
  else {
    const inP = (d: string | undefined, r: DateRange) => !!d && inRange(d, r);
    const rows = data.goals.filter((g) => g.status === "Active").map<GoalRow>((g) => ({
      id: g.id, name: g.name, pct: goalProgress(g).pct,
      milestonesDone: g.milestones.filter((m) => m.done && inP(m.doneOn, range)).length,
      updates: g.log.filter(([d]) => inRange(d, range)).length,
    })).sort((a, b) => b.milestonesDone - a.milestonesDone || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const all = data.goals.flatMap((g) => g.milestones);
    goals = {
      available: true, active: rows.length, rows,
      milestonesDone: all.filter((m) => m.done && inP(m.doneOn, range)).length,
      prevMilestonesDone: all.filter((m) => m.done && inP(m.doneOn, prevRange)).length,
      updates: data.goals.reduce((s, g) => s + g.log.filter(([d]) => inRange(d, range)).length, 0),
    };
  }

  /* Agenda */
  let agenda: Review["agenda"];
  if (empty) agenda = { available: false, reason: unavailableFuture };
  else if (!cov.agenda) agenda = { available: false, reason: "Agenda module is not available yet." };
  else {
    const ev = data.agenda.filter((a) => inRange(a.date, range));
    // Pemuat menjamin agenda mencakup periode + pembanding (snapshot atau `agenda.range`); bila gagal, `coverage.agenda=false`.
    agenda = { available: true, events: ev.length, done: ev.filter((a) => a.done).length, prevEvents: data.agenda.filter((a) => inRange(a.date, prevRange)).length };
  }

  return { period, range, prevRange, tasks, habits, money, journal, goals, agenda, tasksCreated: null };
}
