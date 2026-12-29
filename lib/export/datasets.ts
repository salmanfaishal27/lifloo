import { accountBalance, loanTotals, sumByKind, type LoanTotals } from "../domain/finance";
import type { Account, AgendaItem, Asset, Bill, Budget, Category, Goal, Habit, HabitCheckin, HealthData, InboxItem, JournalEntry, Task, Transaction } from "../domain/types";
import type { Cell } from "./csv";

/** Satu tabel ekspor (satu sheet / satu berkas CSV). */
export interface Table { key: string; title: string; columns: string[]; rows: Cell[][] }
export type ModuleStatus = "exported" | "not_set_up";

export interface ExportData {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  bills: Bill[];
  /** undefined = modul tidak diminta pada cakupan ini. */
  tasks?: Task[];
  inbox?: InboxItem[];
  /** false = tabel Activities belum dibuat di database. */
  activitiesAvailable?: boolean;
  habits?: Habit[];
  checkins?: HabitCheckin[];
  goals?: Goal[];
  journal?: JournalEntry[];
  assets?: Asset[];
  health?: HealthData;
  /** Agenda: hanya rentang `agendaRange` yang diekspor (permintaan berjendela); false = tabel tak tersedia; truncated = ada potongan penuh (500 baris). */
  agenda?: AgendaItem[];
  agendaAvailable?: boolean;
  agendaRange?: { from: string; to: string };
  agendaTruncated?: boolean;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Saldo awal SEBENARNYA (snapshot berjendela mengoreksi `openingBalance`; nilai asli ada di `trueOpeningBalance`). */
export const trueOpening = (a: Account): number => a.trueOpeningBalance ?? a.openingBalance;

/** Akun dengan saldo awal asli, supaya `accountBalance` cocok dengan seluruh riwayat. */
const withTrueOpening = (a: Account): Account => ({ ...a, openingBalance: trueOpening(a) });

export function transactionsTable(txs: readonly Transaction[], accounts: readonly Account[]): Table {
  const name = new Map(accounts.map((a) => [a.id, a.name]));
  const sorted = [...txs].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? -1 : 1));
  return {
    key: "transactions", title: "Transactions",
    columns: ["id", "date", "kind", "amount_idr", "account", "to_account", "category", "subcategory", "note", "account_id", "to_account_id"],
    rows: sorted.map((t) => [t.id, t.date, t.kind, t.amount, name.get(t.accountId) ?? t.accountId, t.toAccountId ? (name.get(t.toAccountId) ?? t.toAccountId) : "", t.category, t.subcategory, t.note, t.accountId, t.toAccountId ?? ""]),
  };
}

/** `balances` = true bila `txs` adalah SELURUH riwayat, sehingga saldo saat ini bisa dihitung. */
export function accountsTable(accounts: readonly Account[], txs: readonly Transaction[], balances: boolean): Table {
  return {
    key: "accounts", title: "Accounts",
    columns: ["id", "name", "type", "purpose", "opening_balance_idr", "archived", ...(balances ? ["current_balance_idr"] : [])],
    rows: accounts.map((a) => [a.id, a.name, a.type, a.purpose, trueOpening(a), !!a.archived, ...(balances ? [accountBalance(withTrueOpening(a), txs)] : [])]),
  };
}

export function categoriesTable(cats: readonly Category[]): Table {
  return { key: "categories", title: "Categories", columns: ["name", "kind", "subcategories", "essential", "fixed", "debt"], rows: cats.map((c) => [c.name, c.kind, c.subcategories.join("; "), c.essential, c.fixed, c.debt]) };
}
export function budgetsTable(b: readonly Budget[]): Table {
  return { key: "budgets", title: "Budgets", columns: ["month", "category", "amount_idr"], rows: [...b].sort((x, y) => x.month.localeCompare(y.month) || x.category.localeCompare(y.category)).map((x) => [x.month, x.category, x.amount]) };
}
export function billsTable(b: readonly Bill[]): Table {
  return { key: "bills", title: "Bills", columns: ["id", "name", "amount_idr", "due_date", "frequency", "paid", "paid_on", "subscription", "category"], rows: b.map((x) => [x.id, x.name, x.amount, x.dueDate, x.frequency, x.paid, x.paidOn ?? "", !!x.subscription, x.category ?? ""]) };
}

const recurText = (t: Task): string => {
  const r = t.recur;
  if (!r) return "";
  return `${r.freq} every ${r.interval}${r.days?.length ? ` on ${r.days.map((d) => DAYS[d]).join(",")}` : ""}${r.until ? ` until ${r.until}` : ""}`;
};
export function tasksTable(tasks: readonly Task[]): Table {
  return { key: "tasks", title: "Tasks", columns: ["id", "title", "description", "status", "priority", "area", "start_date", "due_date", "done_on", "goal_id", "recurrence", "recur_source_id"],
    rows: tasks.map((t) => [t.id, t.title, t.description, t.status, t.priority, t.area, t.startDate, t.dueDate, t.doneOn ?? "", t.goalId ?? "", recurText(t), t.recurSourceId ?? ""]) };
}
export function subtasksTable(tasks: readonly Task[]): Table {
  const rows: Cell[][] = [];
  for (const t of tasks) (t.subtasks ?? []).forEach((s, i) => rows.push([s.id, t.id, t.title, i + 1, s.title, s.done]));
  return { key: "subtasks", title: "Subtasks", columns: ["id", "task_id", "task_title", "position", "title", "done"], rows };
}
export function inboxTable(items: readonly InboxItem[]): Table {
  return { key: "inbox", title: "Inbox", columns: ["id", "title", "done", "processed_task_id"], rows: items.map((i) => [i.id, i.title, i.done, i.processedTaskId ?? ""]) };
}
export function habitsTable(h: readonly Habit[]): Table {
  return { key: "habits", title: "Habits", columns: ["id", "name", "scheduled_days", "target", "kind", "archived"], rows: h.map((x) => [x.id, x.name, x.days.map((d) => DAYS[d]).join(","), x.target, x.kind, !!x.archived]) };
}
export function checkinsTable(c: readonly HabitCheckin[], habits: readonly Habit[]): Table {
  const name = new Map(habits.map((h) => [h.id, h.name]));
  return { key: "habit_checkins", title: "Habit check-ins", columns: ["habit_id", "habit", "date", "time", "note"], rows: [...c].sort((a, b) => a.date.localeCompare(b.date)).map((x) => [x.habitId, name.get(x.habitId) ?? "", x.date, x.time, x.note]) };
}
export function goalsTable(g: readonly Goal[], accounts: readonly Account[]): Table {
  const name = new Map(accounts.map((a) => [a.id, a.name]));
  return { key: "goals", title: "Goals", columns: ["id", "name", "description", "category", "status", "due_date", "method", "target", "current", "unit", "linked_account"],
    rows: g.map((x) => [x.id, x.name, x.description, x.category, x.status, x.dueDate, x.method, x.target ?? "", x.current ?? "", x.unit ?? "", x.linkedAccountId ? (name.get(x.linkedAccountId) ?? x.linkedAccountId) : ""]) };
}
export function milestonesTable(g: readonly Goal[]): Table {
  const rows: Cell[][] = [];
  for (const x of g) for (const m of x.milestones) rows.push([m.id, x.id, x.name, m.title, m.dueDate, m.done, m.doneOn ?? ""]);
  return { key: "goal_milestones", title: "Goal milestones", columns: ["id", "goal_id", "goal", "title", "due_date", "done", "done_on"], rows };
}
export function goalLogTable(g: readonly Goal[]): Table {
  const rows: Cell[][] = [];
  for (const x of g) for (const [d, text] of x.log) rows.push([x.id, x.name, d, text]);
  return { key: "goal_log", title: "Goal log", columns: ["goal_id", "goal", "date", "text"], rows };
}
export function journalTable(j: readonly JournalEntry[]): Table {
  return { key: "journal", title: "Journal", columns: ["id", "date", "title", "text", "mood_0_5", "tags"], rows: [...j].sort((a, b) => a.date.localeCompare(b.date)).map((x) => [x.id, x.date, x.title, x.text, x.mood, x.tags.join("; ")]) };
}
export function assetsTable(a: readonly Asset[]): Table {
  return { key: "assets", title: "Assets", columns: ["id", "name", "bought_on", "price_idr", "warranty_until", "next_service_date", "next_service_title", "estimated_value_idr"], rows: a.map((x) => [x.id, x.name, x.boughtOn, x.price, x.warrantyUntil, x.nextServiceDate, x.nextServiceTitle, x.estimatedValue]) };
}
/** Sleep tersimpan tanpa tanggal (daftar jam terbaru) dan water = hitungan hari ini; keduanya diekspor apa adanya. */
export function healthTable(h: HealthData): Table {
  const rows: Cell[][] = [];
  for (const [d, kg] of h.weight) rows.push(["weight", d, kg, "kg", ""]);
  for (const [d, name, amount, unit] of h.exercise) rows.push(["exercise", d, amount, unit, name]);
  h.sleep.forEach((v, i) => rows.push(["sleep", "", v, "hours", `entry ${i + 1} (stored without a date)`]));
  rows.push(["water", "", h.water, "glasses", "today's counter (stored without a date)"]);
  return { key: "health", title: "Health", columns: ["kind", "date", "value", "unit", "label"], rows };
}

/** `income`/`expense` mengikuti `sumByKind`; baris mentah dan pergerakan per akun tetap apa adanya. */
export interface Totals { income: number; expense: number; loans: LoanTotals; transferCount: number; count: number; firstDate: string | null; lastDate: string | null }
export interface AccountTotal { accountId: string; name: string; opening: number; income: number; expense: number; transferIn: number; transferOut: number; closing: number }

export function transactionTotals(txs: readonly Transaction[]): Totals {
  const t: Totals = { income: sumByKind(txs, "income"), expense: sumByKind(txs, "expense"), loans: loanTotals(txs), transferCount: 0, count: txs.length, firstDate: null, lastDate: null };
  for (const x of txs) {
    if (x.kind === "transfer") t.transferCount++;
    if (t.firstDate === null || x.date < t.firstDate) t.firstDate = x.date;
    if (t.lastDate === null || x.date > t.lastDate) t.lastDate = x.date;
  }
  return t;
}

/** Per akun: saldo awal asli + pergerakan = saldo akhir (sama dengan `accountBalance` pada riwayat penuh). */
export function accountTotals(accounts: readonly Account[], txs: readonly Transaction[]): AccountTotal[] {
  return accounts.map((a) => {
    const r: AccountTotal = { accountId: a.id, name: a.name, opening: trueOpening(a), income: 0, expense: 0, transferIn: 0, transferOut: 0, closing: 0 };
    for (const t of txs) {
      if (t.kind === "income" && t.accountId === a.id) r.income += t.amount;
      else if (t.kind === "expense" && t.accountId === a.id) r.expense += t.amount;
      else if (t.kind === "transfer") { if (t.accountId === a.id) r.transferOut += t.amount; if (t.toAccountId === a.id) r.transferIn += t.amount; }
    }
    r.closing = r.opening + r.income - r.expense + r.transferIn - r.transferOut;
    return r;
  });
}

export function agendaTable(a: readonly AgendaItem[]): Table {
  return {
    key: "agenda", title: "Agenda", columns: ["id", "date", "time", "title", "done"],
    rows: [...a].sort((x, y) => (x.date === y.date ? (x.time || "~").localeCompare(y.time || "~") || x.id.localeCompare(y.id) : x.date < y.date ? -1 : 1)).map((x) => [x.id, x.date, x.time, x.title, x.done ? "yes" : "no"]),
  };
}
