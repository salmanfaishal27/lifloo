/**
 * Adapter Supabase (SERVER) untuk Activities: tugas (+ subtugas, berulang) dan Inbox. Klien per-request (sesi pengguna, RLS owner-only).
 *  - Enum UI <-> DB: status "Not started"/"In progress"/"Done" <-> not_started/in_progress/done; prioritas High/Medium/Low <-> high/medium/low.
 *  - Hapus = ARSIP (archived_at); tabel tak punya hak DELETE.
 *  - SELESAI selalu lewat RPC `complete_task` (penerus tugas berulang dibuat atomik, tepat satu). `update({status:"Done"})`
 *    dialihkan ke RPC yang sama supaya tak ada jalur yang melewatinya.
 *  - Inbox -> tugas lewat RPC `process_inbox_item` (atomik; ulangan = tugas yang sama).
 *  - Ketahanan urutan deploy: bila tabel belum ada (PGRST205 / 42P01) `list()` mengembalikan [] dan `available()` = false;
 *    penulisan ditolak dengan NotConnectedError("Activities database is not set up yet...").
 *  - Payload kecil (PERF-REPORT): snapshot = tugas aktif (maks. TASK_ACTIVE_LIMIT) + selesai <= TASK_DONE_WINDOW_DAYS hari terakhir
 *    (maks. TASK_DONE_LIMIT) + subtugasnya; inbox = terbuka + diproses 14 hari terakhir (maks. 200).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, todayInJakarta } from "../../domain/time";
import type { InboxItem, Priority, Recurrence, Subtask, Task, TaskStatus } from "../../domain/types";
import { SUBTASK_MAX, TASK_ACTIVE_LIMIT, TASK_DONE_LIMIT, TASK_DONE_WINDOW_DAYS, type Repositories } from "../../repositories";
import { ConflictError, InvalidInputError, NotConnectedError, NotFoundError } from "../../repositories/errors";
import { isUuid, newUuid } from "../../uuid";
import {
  archiveRow, assertDate, assertText, asStr, fetchAll, insertIdempotent, isMissingTable, jakartaIso, jakartaParts, toRepoError, updateRow,
  type PgError, type Row,
} from "./db";

const STATUS_TO_DB: Record<TaskStatus, string> = { "Not started": "not_started", "In progress": "in_progress", Done: "done" };
const STATUS_FROM_DB: Record<string, TaskStatus> = { not_started: "Not started", in_progress: "In progress", done: "Done" };
const PRIORITY_TO_DB: Record<Priority, string> = { High: "high", Medium: "medium", Low: "low" };
const PRIORITY_FROM_DB: Record<string, Priority> = { high: "High", medium: "Medium", low: "Low" };
const FREQS = ["daily", "weekly", "monthly"] as const;
const SUB_CHUNK = 80;
const INBOX_LIMIT = 200;
const INBOX_DONE_DAYS = 14;

export interface ActivitiesDeps { today?: () => string; newId?: () => string }
export type ActivitiesRepositories = Pick<Repositories, "tasks" | "inbox">;

function subtaskOf(r: Row): Subtask {
  return { id: asStr(r.id), title: asStr(r.title), done: r.done === true };
}
function recurOf(r: Row): Recurrence | undefined {
  const f = r.recur_freq;
  if (f !== "daily" && f !== "weekly" && f !== "monthly") return undefined;
  const days = Array.isArray(r.recur_days) ? (r.recur_days as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort((a, b) => a - b) : [];
  const interval = typeof r.recur_interval === "number" && r.recur_interval >= 1 ? r.recur_interval : 1;
  return { freq: f, interval, ...(days.length ? { days } : {}), ...(typeof r.recur_until === "string" && r.recur_until ? { until: r.recur_until } : {}) };
}
export function taskOf(r: Row, subs: Subtask[] = []): Task {
  const t: Task = {
    id: asStr(r.id), title: asStr(r.title), description: asStr(r.description),
    status: STATUS_FROM_DB[asStr(r.status)] ?? "Not started", priority: PRIORITY_FROM_DB[asStr(r.priority)] ?? "Medium",
    area: asStr(r.area), startDate: asStr(r.start_date), dueDate: asStr(r.due_date), subtasks: subs,
  };
  if (typeof r.goal_id === "string") t.goalId = r.goal_id;
  const done = jakartaParts(r.completed_at)?.date;
  if (done && t.status === "Done") t.doneOn = done;
  const recur = recurOf(r);
  if (recur) t.recur = recur;
  if (typeof r.recur_source_id === "string") t.recurSourceId = r.recur_source_id;
  return t;
}
function inboxOf(r: Row): InboxItem {
  const i: InboxItem = { id: asStr(r.id), title: asStr(r.title), done: r.done === true };
  if (typeof r.processed_task_id === "string") i.processedTaskId = r.processed_task_id;
  return i;
}

/** Validasi pengulangan (cermin CHECK tasks_recur_*). Mengembalikan kolom DB. */
function recurColumns(recur: Recurrence | undefined, due: string | null): Row {
  if (!recur) return { recur_freq: "none", recur_interval: 1, recur_days: null, recur_until: null };
  if (!FREQS.includes(recur.freq)) throw new InvalidInputError("Repeat must be daily, weekly or monthly.");
  if (!Number.isInteger(recur.interval) || recur.interval < 1 || recur.interval > 365) throw new InvalidInputError("Repeat interval must be a whole number from 1 to 365.");
  if (!due) throw new InvalidInputError("A repeating task needs a deadline.");
  let days: number[] | null = null;
  if (recur.days !== undefined && recur.days.length) {
    if (recur.freq !== "weekly" || recur.interval !== 1) throw new InvalidInputError("Specific weekdays are only available for tasks that repeat every week.");
    if (recur.days.length > 7 || !recur.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) || new Set(recur.days).size !== recur.days.length) {
      throw new InvalidInputError("Select between one and seven distinct weekdays.");
    }
    days = [...recur.days].sort((a, b) => a - b);
  }
  const until = assertDate(recur.until ?? "", "Repeat end date", { allowEmpty: true });
  if (until && until < due) throw new InvalidInputError("The repeat end date cannot be before the deadline.");
  return { recur_freq: recur.freq, recur_interval: recur.interval, recur_days: days, recur_until: until };
}

function assertStatus(v: unknown): string {
  if (typeof v !== "string" || !(v in STATUS_TO_DB)) throw new InvalidInputError("Status must be Not started, In progress or Done.");
  return STATUS_TO_DB[v as TaskStatus];
}
function assertPriority(v: unknown): string {
  if (typeof v !== "string" || !(v in PRIORITY_TO_DB)) throw new InvalidInputError("Priority must be High, Medium or Low.");
  return PRIORITY_TO_DB[v as Priority];
}

export function createSupabaseActivities(db: SupabaseClient, deps: ActivitiesDeps = {}): ActivitiesRepositories {
  const today = deps.today ?? (() => todayInJakarta());
  const newId = deps.newId ?? newUuid;
  let available = true;

  /** Tabel belum ada -> modul "belum tersedia": kosong, bukan error. Error lain tetap dilempar. */
  async function guarded<T>(empty: T, fn: () => Promise<T>): Promise<T> {
    try { const v = await fn(); available = true; return v; } catch (e) {
      if (e instanceof NotConnectedError) { available = false; return empty; }
      throw e;
    }
  }

  async function subtasksFor(taskIds: string[]): Promise<Map<string, Subtask[]>> {
    const by = new Map<string, Subtask[]>();
    const chunks: string[][] = [];
    for (let i = 0; i < taskIds.length; i += SUB_CHUNK) chunks.push(taskIds.slice(i, i + SUB_CHUNK));
    const parts = await Promise.all(chunks.map((ids) => fetchAll<Row>((a, b) =>
      db.from("task_subtasks").select("*").in("task_id", ids).is("archived_at", null).order("sort_order").order("created_at").order("id").range(a, b), "task_subtasks.list")));
    for (const rows of parts) for (const r of rows) {
      const k = asStr(r.task_id);
      by.set(k, [...(by.get(k) ?? []), subtaskOf(r)]);
    }
    return by;
  }
  async function withSubtasks(rows: Row[]): Promise<Task[]> {
    const by = await subtasksFor(rows.map((r) => asStr(r.id)));
    return rows.map((r) => taskOf(r, by.get(asStr(r.id)) ?? []));
  }
  async function getRow(id: string): Promise<Row> {
    if (!isUuid(id)) throw new NotFoundError("Task");
    const res = await db.from("tasks").select("*").eq("id", id).is("archived_at", null).maybeSingle();
    if (res.error) throw toRepoError(res.error, "tasks.get");
    if (!res.data) throw new NotFoundError("Task");
    return res.data as Row;
  }
  async function getTask(id: string): Promise<Task> {
    return (await withSubtasks([await getRow(id)]))[0];
  }

  async function completeRpc(id: string, opId: string | undefined): Promise<{ nextId: string | null }> {
    if (!isUuid(id)) throw new NotFoundError("Task");
    if (opId !== undefined && !isUuid(opId)) throw new InvalidInputError("Invalid request key.");
    const res = await db.rpc("complete_task", { p_op_id: opId ?? newId(), p_task_id: id });
    if (res.error) {
      const c = (res.error as PgError).code;
      if (c === "23503") throw new NotFoundError("Task");
      if (c === "55000") throw new ConflictError("That task is archived.");
      if (c === "23505") throw new ConflictError("That request key was already used for something else. Reload and try again.");
      throw toRepoError(res.error as PgError, "rpc.complete_task");
    }
    const d = res.data as { next_task_id?: string | null } | null;
    return { nextId: typeof d?.next_task_id === "string" ? d.next_task_id : null };
  }

  /** Bagian dari patch yang menjadi kolom DB, divalidasi terhadap nilai gabungan (cermin CHECK database). */
  function setFor(cur: Row, patch: Partial<Task>): Row {
    const set: Row = {};
    if (patch.title !== undefined) set.title = assertText(patch.title, "Task title", { min: 1, max: 200 });
    if (patch.description !== undefined) set.description = assertText(patch.description, "Description", { max: 4000 });
    if (patch.status !== undefined) set.status = assertStatus(patch.status);
    if (patch.priority !== undefined) set.priority = assertPriority(patch.priority);
    if (patch.area !== undefined) set.area = assertText(patch.area, "Area", { max: 60 });
    if (patch.startDate !== undefined) set.start_date = assertDate(patch.startDate, "Start date", { allowEmpty: true });
    if (patch.dueDate !== undefined) set.due_date = assertDate(patch.dueDate, "Deadline", { allowEmpty: true });
    if ("goalId" in patch) {
      if (patch.goalId !== undefined && !isUuid(patch.goalId)) throw new InvalidInputError("The linked goal was not found.");
      set.goal_id = patch.goalId ?? null;
    }
    const start = (set.start_date !== undefined ? set.start_date : cur.start_date) as string | null;
    const due = (set.due_date !== undefined ? set.due_date : cur.due_date) as string | null;
    if (start && due && start > due) throw new InvalidInputError("The deadline cannot be before the start date.");
    if ("recur" in patch || set.due_date !== undefined) {
      const recur = "recur" in patch ? patch.recur : recurOf(cur);
      Object.assign(set, recurColumns(recur, due));
    }
    return set;
  }

  const tasks: Repositories["tasks"] = {
    available: () => available,
    list: () => guarded<Task[]>([], async () => {
      const cutoff = jakartaIso(addDays(today(), -TASK_DONE_WINDOW_DAYS), "00:00");
      const [active, done] = await Promise.all([
        db.from("tasks").select("*").is("archived_at", null).neq("status", "done").order("due_date").order("created_at").order("id").limit(TASK_ACTIVE_LIMIT),
        db.from("tasks").select("*").is("archived_at", null).eq("status", "done").gte("completed_at", cutoff).order("completed_at", { ascending: false }).order("id").limit(TASK_DONE_LIMIT),
      ]);
      if (active.error) throw toRepoError(active.error as PgError, "tasks.list");
      if (done.error) throw toRepoError(done.error as PgError, "tasks.list");
      return withSubtasks([...((active.data ?? []) as Row[]), ...((done.data ?? []) as Row[])]);
    }),

    async create(input) {
      const due = assertDate(input.dueDate ?? "", "Deadline", { allowEmpty: true });
      const start = assertDate(input.startDate ?? "", "Start date", { allowEmpty: true });
      if (start && due && start > due) throw new InvalidInputError("The deadline cannot be before the start date.");
      if (input.goalId !== undefined && !isUuid(input.goalId)) throw new InvalidInputError("The linked goal was not found.");
      const titles = (input.subtasks ?? []).map((s) => assertText(s.title, "Subtask", { min: 1, max: 200 }));
      if (titles.length > SUBTASK_MAX) throw new InvalidInputError(`A task can have at most ${SUBTASK_MAX} subtasks.`);
      const row: Row = {
        title: assertText(input.title, "Task title", { min: 1, max: 200 }),
        description: assertText(input.description ?? "", "Description", { max: 4000 }),
        status: assertStatus(input.status ?? "Not started"), priority: assertPriority(input.priority ?? "Medium"),
        area: assertText(input.area ?? "", "Area", { max: 60 }), start_date: start, due_date: due, goal_id: input.goalId ?? null,
        ...recurColumns(input.recur, due),
      };
      const created = await insertIdempotent(db, "tasks", row, input.opId, (ex) => ex.title === row.title && (ex.due_date ?? null) === due);
      const id = asStr(created.id);
      let subs: Subtask[] = (await subtasksFor([id])).get(id) ?? [];
      if (titles.length && !subs.length) {
        const ins = await db.from("task_subtasks").insert(titles.map((title, i) => ({ task_id: id, title, sort_order: i }))).select("*");
        if (ins.error) throw toRepoError(ins.error as PgError, "task_subtasks.insert");
        subs = ((ins.data ?? []) as Row[]).map(subtaskOf);
      }
      return taskOf(created, subs);
    },

    async update(id, patch) {
      const cur = await getRow(id);
      const set = setFor(cur, patch);
      // Selesai = RPC (penerus tugas berulang); kolom status tidak ditulis langsung.
      const completing = set.status === "done" && cur.status !== "done";
      if (completing) delete set.status;
      if (Object.keys(set).length) await updateRow(db, "tasks", id, set, "Task");
      if (completing) await completeRpc(id, undefined);
      return getTask(id);
    },

    async remove(id) {
      await archiveRow(db, "tasks", id);
    },

    async complete(id, opId) {
      await getRow(id);
      const { nextId } = await completeRpc(id, opId);
      const [task, next] = await Promise.all([getTask(id), nextId ? getTask(nextId) : Promise.resolve(null)]);
      return { task, next };
    },

    async addSubtask(taskId, title, opId) {
      const t = assertText(title, "Subtask", { min: 1, max: 200 });
      await getRow(taskId);
      const cur = await fetchAll<Row>((a, b) => db.from("task_subtasks").select("*").eq("task_id", taskId).is("archived_at", null).order("sort_order").range(a, b), "task_subtasks.list");
      if (cur.length >= SUBTASK_MAX) throw new InvalidInputError(`A task can have at most ${SUBTASK_MAX} subtasks.`);
      const order = cur.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), -1) + 1;
      const row = await insertIdempotent(db, "task_subtasks", { task_id: taskId, title: t, sort_order: order }, opId, (ex) => ex.title === t && ex.task_id === taskId);
      return subtaskOf(row);
    },

    async updateSubtask(id, patch) {
      const set: Row = {};
      if (patch.title !== undefined) set.title = assertText(patch.title, "Subtask", { min: 1, max: 200 });
      if (patch.done !== undefined) {
        if (typeof patch.done !== "boolean") throw new InvalidInputError("Done must be true or false.");
        set.done = patch.done;
      }
      return subtaskOf(await updateRow(db, "task_subtasks", id, set, "Subtask"));
    },

    async moveSubtask(id, dir) {
      if (!isUuid(id)) throw new NotFoundError("Subtask");
      if (dir !== -1 && dir !== 1) throw new InvalidInputError("Direction must be up or down.");
      const one = await db.from("task_subtasks").select("*").eq("id", id).is("archived_at", null).maybeSingle();
      if (one.error) throw toRepoError(one.error as PgError, "task_subtasks.get");
      if (!one.data) throw new NotFoundError("Subtask");
      const sibs = await fetchAll<Row>((a, b) => db.from("task_subtasks").select("*").eq("task_id", asStr((one.data as Row).task_id)).is("archived_at", null).order("sort_order").order("created_at").order("id").range(a, b), "task_subtasks.list");
      const i = sibs.findIndex((r) => r.id === id), j = i + dir;
      if (i < 0 || j < 0 || j >= sibs.length) return;
      const order = sibs.map((r) => asStr(r.id));
      [order[i], order[j]] = [order[j], order[i]];
      for (let pos = 0; pos < order.length; pos++) {
        const r = sibs.find((x) => x.id === order[pos])!;
        if (Number(r.sort_order) !== pos) await updateRow(db, "task_subtasks", asStr(r.id), { sort_order: pos }, "Subtask");
      }
    },

    async removeSubtask(id) {
      await archiveRow(db, "task_subtasks", id);
    },
  };

  const inbox: Repositories["inbox"] = {
    list: () => guarded<InboxItem[]>([], async () => {
      const since = jakartaIso(addDays(today(), -INBOX_DONE_DAYS), "00:00");
      const res = await db.from("inbox_items").select("*").is("archived_at", null).or(`done.eq.false,updated_at.gte.${since}`).order("created_at", { ascending: false }).order("id").limit(INBOX_LIMIT);
      if (res.error) throw toRepoError(res.error as PgError, "inbox.list");
      return ((res.data ?? []) as Row[]).map(inboxOf);
    }),
    async create(input) {
      const title = assertText(input.title, "Inbox note", { min: 1, max: 300 });
      return inboxOf(await insertIdempotent(db, "inbox_items", { title }, input.opId, (ex) => ex.title === title));
    },
    async update(id, patch) {
      const set: Row = {};
      if (patch.title !== undefined) set.title = assertText(patch.title, "Inbox note", { min: 1, max: 300 });
      if (patch.done !== undefined) {
        if (typeof patch.done !== "boolean") throw new InvalidInputError("Done must be true or false.");
        if (!patch.done) {
          const cur = await db.from("inbox_items").select("processed_task_id").eq("id", id).maybeSingle();
          if (cur.error) throw toRepoError(cur.error as PgError, "inbox.get");
          if ((cur.data as Row | null)?.processed_task_id) throw new InvalidInputError("This note was already turned into a task and cannot be reopened.");
        }
        set.done = patch.done;
      }
      return inboxOf(await updateRow(db, "inbox_items", id, set, "Inbox item"));
    },
    async remove(id) {
      await archiveRow(db, "inbox_items", id);
    },
    async process(id, o = {}) {
      if (!isUuid(id)) throw new NotFoundError("Inbox item");
      if (o.opId !== undefined && !isUuid(o.opId)) throw new InvalidInputError("Invalid request key.");
      const priority = assertPriority(o.priority ?? "Medium");
      const due = assertDate(o.dueDate ?? "", "Deadline", { allowEmpty: true });
      const area = assertText(o.area ?? "", "Area", { max: 60 });
      const res = await db.rpc("process_inbox_item", { p_op_id: o.opId ?? newId(), p_inbox_id: id, p_priority: priority, p_due_date: due, p_area: area });
      if (res.error) {
        const c = (res.error as PgError).code;
        if (isMissingTable(res.error as PgError)) throw toRepoError(res.error as PgError, "rpc.process_inbox_item");
        if (c === "23503") throw new NotFoundError("Inbox item");
        if (c === "55000") throw new ConflictError("That inbox note is archived.");
        if (c === "23505") throw new ConflictError("That request key was already used for something else. Reload and try again.");
        throw toRepoError(res.error as PgError, "rpc.process_inbox_item");
      }
      const taskId = (res.data as { task_id?: unknown } | null)?.task_id;
      if (typeof taskId !== "string") throw new InvalidInputError("The inbox note could not be converted.");
      return getTask(taskId);
    },
  };
  return { tasks, inbox };
}
