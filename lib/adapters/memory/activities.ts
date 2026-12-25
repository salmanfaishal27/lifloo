/**
 * Adapter in-memory (development/tes) untuk Tugas, Subtugas, Inbox, dan pembayaran Tagihan. Perilakunya meniru
 * RPC database (complete_task, process_inbox_item, pay_bill, unpay_bill) sehingga UI sama di kedua mode.
 */
import { billNextDue, getToday, taskNextDue } from "../../domain";
import type { Bill, InboxItem, Subtask, Task, Transaction } from "../../domain/types";
import { SUBTASK_MAX, type BillRepository, type CrudRepository, type InboxRepository, type TaskRepository } from "../../repositories";
import { ConflictError, InvalidInputError, NotFoundError } from "../../repositories/errors";
import { assertDateOrder, assertOptionalDate, assertRecurrence } from "../../repositories/task-rules";

import { lastId } from "./ids";

export interface MemoryActivityDeps { today?: () => string }

export function createMemoryTasks(initial: Task[], deps: MemoryActivityDeps = {}): TaskRepository & { _all(): Task[]; _add(t: Task): void } {
  const today = deps.today ?? getToday;
  let items: Task[] = structuredClone(initial).map((t) => ({ ...t, subtasks: t.subtasks ?? [] }));
  let n = lastId(items), sn = lastId(items.flatMap((t) => t.subtasks ?? []));
  const find = (id: string): Task => {
    const t = items.find((x) => x.id === id);
    if (!t) throw new NotFoundError("Task");
    return t;
  };
  const save = (t: Task) => { items = items.map((x) => (x.id === t.id ? t : x)); return structuredClone(t); };

  /** Validasi sama dengan adapter database (task-rules.ts). `touched` = bagian yang diubah, `merged` = nilai akhir. */
  function checkFields(touched: Partial<Task>, merged: Partial<Task>): void {
    if (touched.title !== undefined && !touched.title.trim()) throw new InvalidInputError("Task title is required.");
    if (touched.title !== undefined) touched.title = touched.title.trim();
    const start = assertOptionalDate(merged.startDate, "Start date"), due = assertOptionalDate(merged.dueDate, "Deadline");
    assertDateOrder(start, due);
    if ("recur" in touched || touched.dueDate !== undefined || merged.recur) assertRecurrence(merged.recur, due);
  }

  const repo: TaskRepository & { _all(): Task[]; _add(t: Task): void } = {
    _all: () => items,
    _add: (t) => { items = [...items, t]; },
    list: async () => structuredClone(items),
    async create(input) {
      const { opId, ...rest } = structuredClone(input);
      const id = opId ?? `k${++n}`;
      const existing = items.find((x) => x.id === id);
      if (existing) return structuredClone(existing);
      checkFields(rest, rest);
      const subtasks = (rest.subtasks ?? []).map((s) => ({ id: `s${++sn}`, title: s.title, done: false }));
      const t: Task = { ...rest, id, subtasks };
      items = [...items, t];
      return structuredClone(t);
    },
    async update(id, patch) {
      const cur = find(id);
      const { subtasks: _s, opId: _o, ...p } = structuredClone(patch);
      void _s; void _o;
      if (p.status === "Done" && cur.status !== "Done") {
        const { task } = await repo.complete(id);
        const { status: _st, doneOn: _d, ...rest } = p;
        void _st; void _d;
        return save({ ...task, ...rest });
      }
      checkFields(p, { ...cur, ...p });
      const next: Task = { ...cur, ...p };
      if (p.status !== undefined && p.status !== "Done") delete next.doneOn;
      return save(next);
    },
    async remove(id) { items = items.filter((x) => x.id !== id); },
    async complete(id, opId) {
      const cur = find(id);
      const t: Task = cur.status === "Done" ? cur : { ...cur, status: "Done", doneOn: today() };
      save(t);
      const had = items.find((x) => x.recurSourceId === id);
      if (had) return { task: structuredClone(t), next: structuredClone(had) };
      if (!t.recur || !t.dueDate) return { task: structuredClone(t), next: null };
      const due = taskNextDue(t.recur, t.dueDate, t.doneOn ?? today());
      if (!due || (t.recur.until && due > t.recur.until)) return { task: structuredClone(t), next: null };
      const shift = t.startDate ? Math.round((Date.parse(due) - Date.parse(t.dueDate)) / 864e5) : 0;
      const nextTask: Task = {
        ...structuredClone(t), id: opId ?? `k${++n}`, status: "Not started", dueDate: due, recurSourceId: t.id,
        startDate: t.startDate ? new Date(Date.parse(t.startDate) + shift * 864e5).toISOString().slice(0, 10) : "",
        subtasks: (t.subtasks ?? []).map((s) => ({ id: `s${++sn}`, title: s.title, done: false })),
      };
      delete nextTask.doneOn;
      items = [...items, nextTask];
      return { task: structuredClone(t), next: structuredClone(nextTask) };
    },
    async addSubtask(taskId, title) {
      const t = find(taskId);
      const name = title.trim();
      if (!name) throw new InvalidInputError("Subtask is required.");
      if ((t.subtasks ?? []).length >= SUBTASK_MAX) throw new InvalidInputError(`A task can have at most ${SUBTASK_MAX} subtasks.`);
      const s: Subtask = { id: `s${++sn}`, title: name, done: false };
      save({ ...t, subtasks: [...(t.subtasks ?? []), s] });
      return { ...s };
    },
    async updateSubtask(id, patch) {
      const t = items.find((x) => x.subtasks?.some((s) => s.id === id));
      if (!t) throw new NotFoundError("Subtask");
      let out!: Subtask;
      save({ ...t, subtasks: t.subtasks!.map((s) => (s.id === id ? (out = { ...s, ...patch }) : s)) });
      return { ...out };
    },
    async moveSubtask(id, dir) {
      const t = items.find((x) => x.subtasks?.some((s) => s.id === id));
      if (!t) throw new NotFoundError("Subtask");
      const a = [...t.subtasks!];
      const i = a.findIndex((s) => s.id === id), j = i + dir;
      if (j < 0 || j >= a.length) return;
      [a[i], a[j]] = [a[j], a[i]];
      save({ ...t, subtasks: a });
    },
    async removeSubtask(id) {
      const t = items.find((x) => x.subtasks?.some((s) => s.id === id));
      if (t) save({ ...t, subtasks: t.subtasks!.filter((s) => s.id !== id) });
    },
    available: () => true,
  };
  return repo;
}

export function createMemoryInbox(initial: InboxItem[], tasks: TaskRepository): InboxRepository {
  let items = structuredClone(initial);
  let n = lastId(items);
  const find = (id: string): InboxItem => {
    const x = items.find((i) => i.id === id);
    if (!x) throw new NotFoundError("Inbox item");
    return x;
  };
  return {
    list: async () => structuredClone(items),
    async create(input) {
      const { opId, ...rest } = structuredClone(input);
      const id = opId ?? `i${++n}`;
      const ex = items.find((x) => x.id === id);
      if (ex) return structuredClone(ex);
      if (!rest.title?.trim()) throw new InvalidInputError("Inbox note is required.");
      const rec: InboxItem = { ...rest, title: rest.title.trim(), id };
      items = [...items, rec];
      return structuredClone(rec);
    },
    async update(id, patch) {
      const cur = find(id);
      if (patch.done === false && cur.processedTaskId) throw new InvalidInputError("This note was already turned into a task and cannot be reopened.");
      const { opId: _o, ...p } = patch;
      void _o;
      const next = { ...cur, ...p };
      items = items.map((x) => (x.id === id ? next : x));
      return structuredClone(next);
    },
    async remove(id) { items = items.filter((x) => x.id !== id); },
    async process(id, o = {}) {
      const cur = find(id);
      if (cur.processedTaskId) {
        const existing = (await tasks.list()).find((t) => t.id === cur.processedTaskId);
        if (existing) return existing;
      }
      const t = await tasks.create({
        title: cur.title, description: "", status: "Not started", priority: o.priority ?? "Medium", area: o.area ?? "", startDate: "", dueDate: o.dueDate ?? "", opId: o.opId,
      });
      items = items.map((x) => (x.id === id ? { ...x, done: true, processedTaskId: t.id } : x));
      return t;
    },
  };
}

/** Tagihan memory + pembayaran (meniru pay_bill/unpay_bill). Membutuhkan akses ke repositori transaksi. */
export function createMemoryBillPayments(
  bills: CrudRepository<Bill>, transactions: CrudRepository<Transaction>, deps: MemoryActivityDeps = {},
): Pick<BillRepository, "pay" | "unpay" | "reminders"> & { _successors: Map<string, string> } {
  const today = deps.today ?? getToday;
  /** id tagihan -> id penerus (meniru id turunan di database). */
  const successors = new Map<string, string>();
  const payments = new Map<string, string>(); // billId -> transactionId aktif
  const keys = new Map<string, { billId: string; txId: string }>(); // opId -> hasil
  return {
    _successors: successors,
    async pay(id, o) {
      const prior = o.opId ? keys.get(o.opId) : undefined;
      if (prior) {
        if (prior.billId !== id) throw new ConflictError("That request key was already used for a different payment. Reload and try again.");
        return { billId: id, transactionId: prior.txId, nextBillId: successors.get(id) ?? null, created: false };
      }
      const b = (await bills.list()).find((x) => x.id === id);
      if (!b) throw new NotFoundError("Bill");
      if (b.paid) throw new ConflictError("This bill is already paid or archived, or that payment was cancelled. Reload and try again.");
      const category = b.category;
      if (!category) throw new InvalidInputError("This bill needs an expense category before it can be paid (edit the bill), and the account and category must not be archived.");
      const date = o.paidOn || today();
      const tx = await transactions.create({ kind: "expense", date, amount: b.amount, accountId: o.accountId, category, subcategory: "", note: `Bill: ${b.name}` });
      await bills.update(id, { paid: true, paidOn: date });
      payments.set(id, tx.id);
      if (o.opId) keys.set(o.opId, { billId: id, txId: tx.id });
      let nextId: string | null = null;
      const due = billNextDue(b.frequency, b.dueDate);
      if (due) {
        const existing = successors.get(id);
        if (existing && (await bills.list()).some((x) => x.id === existing)) { await bills.update(existing, { dueDate: due }); nextId = existing; }
        else {
          const nb = await bills.create({ name: b.name, amount: b.amount, dueDate: due, frequency: b.frequency, paid: false, subscription: b.subscription, category: b.category });
          successors.set(id, nb.id);
          nextId = nb.id;
        }
      }
      return { billId: id, transactionId: tx.id, nextBillId: nextId, created: true };
    },
    async unpay(id) {
      const all = await bills.list();
      const b = all.find((x) => x.id === id);
      if (!b) throw new NotFoundError("Bill");
      if (!b.paid) return { billId: id, transactionId: null, undone: false, nextBillArchived: false };
      const nextId = successors.get(id);
      const next = nextId ? all.find((x) => x.id === nextId) : undefined;
      let archive = false;
      if (next) {
        if (next.paid || payments.has(next.id) || next.name !== b.name || next.amount !== b.amount || next.dueDate !== billNextDue(b.frequency, b.dueDate)) {
          throw new ConflictError("The next period of this bill was already paid or changed. Undo or tidy that first.");
        }
        archive = true;
      }
      const txId = payments.get(id) ?? null;
      if (txId) await transactions.remove(txId);
      payments.delete(id);
      await bills.update(id, { paid: false, paidOn: undefined });
      if (archive && nextId) await bills.remove(nextId);
      return { billId: id, transactionId: txId, undone: true, nextBillArchived: archive };
    },
    async reminders() {
      const t = today();
      return (await bills.list()).filter((b) => !b.paid).map((b) => {
        const days = Math.round((Date.parse(b.dueDate) - Date.parse(t)) / 864e5);
        return { billId: b.id, name: b.name, amount: b.amount, dueDate: b.dueDate, frequency: b.frequency, subscription: !!b.subscription, daysUntil: days, state: (days < 0 ? "overdue" : days === 0 ? "today" : days <= 7 ? "soon" : "upcoming") as "overdue" };
      });
    },
  };
}
