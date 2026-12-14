/**
 * Route /api/v1 Activities (tugas, subtugas, inbox) dan pembayaran tagihan. Validasi ketat di sini; aturan data
 * ditegakkan ulang oleh adapter dan database. `opId` (UUID dari klien) = kunci idempotensi.
 */
import type { InboxItem, Task } from "../domain/types";
import { SUBTASK_MAX } from "../repositories";
import type { ApiContext, Route } from "./router";
import { archiveMirror, autoSync, resolveNotion } from "../notion/sync";
import { fail, json } from "./http";
import { arr, bool, date, dateOrEmpty, int, nested, nullable, object, oneOf, patch, str, uuid } from "./validate";

const ok = (data: unknown, status = 200) => json(status, { data });
const created = (data: unknown) => json(201, { data });

const recurV = nested(object({ freq: oneOf("daily", "weekly", "monthly"), interval: int(1, 365) }, { days: arr(int(0, 6), 7), until: date }));
const taskShape = {
  title: str({ min: 1, max: 200 }), description: str({ max: 4000 }),
  status: oneOf("Not started", "In progress", "Done"), priority: oneOf("High", "Medium", "Low"),
  area: str({ max: 60 }), startDate: dateOrEmpty, dueDate: dateOrEmpty,
  goalId: nullable(uuid), recur: nullable(recurV),
};
const subtaskTitle = str({ min: 1, max: 200 });
const taskCreate = object({ title: taskShape.title }, {
  description: taskShape.description, status: taskShape.status, priority: taskShape.priority, area: taskShape.area,
  startDate: taskShape.startDate, dueDate: taskShape.dueDate, goalId: uuid, recur: recurV, opId: uuid,
  subtasks: arr(nested(object({ title: subtaskTitle })), SUBTASK_MAX),
});
const taskPatch = patch(taskShape);
const completeV = object({}, { opId: uuid });
const subCreate = object({ title: subtaskTitle }, { opId: uuid });
const subPatch = patch({ title: subtaskTitle, done: bool });
const subMove = object({ dir: oneOf("up", "down") });
const inboxCreate = object({ title: str({ min: 1, max: 300 }) }, { opId: uuid });
const inboxPatch = patch({ title: str({ min: 1, max: 300 }), done: bool });
const inboxProcess = object({}, { priority: taskShape.priority, dueDate: dateOrEmpty, area: taskShape.area, opId: uuid });
const payV = object({ accountId: uuid }, { paidOn: date, opId: uuid });
const unpayV = object({}, { opId: uuid });

/** null (kosongkan kolom) -> `undefined` dengan kunci tetap ada, sesuai kontrak repositori (`goalId: undefined` = lepas goal). */
function nullsToUndefined(b: Record<string, unknown>): Partial<Task> {
  const out: Record<string, unknown> = { ...b };
  for (const k of ["goalId", "recur"]) if (k in out && out[k] === null) out[k] = undefined;
  return out as Partial<Task>;
}

export const activitiesRoutes: Route[] = [
  { method: "GET", re: /^activities\/snapshot$/, handle: async (c: ApiContext, a) => {
    if ([...a.query.keys()].length) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", { _: "This endpoint takes no parameters." });
    const [tasks, inbox] = await Promise.all([c.activities.tasks.list(), c.activities.inbox.list()]);
    const available = c.activities.tasks.available ? c.activities.tasks.available() : true;
    return ok({ tasks, inbox, available });
  } },

  { method: "POST", re: /^tasks$/, body: taskCreate, handle: async (c, a) => {
    const b = a.body as Partial<Task> & { subtasks?: { title: string }[] };
    const { subtasks, ...rest } = b;
    const made = await c.activities.tasks.create({
      description: "", status: "Not started", priority: "Medium", area: "", startDate: "", dueDate: "", ...rest,
      subtasks: (subtasks ?? []).map((s, i) => ({ id: `n${i}`, title: s.title, done: false })),
    } as Omit<Task, "id">);
    await autoSync(c, made.id);   // best effort: tidak pernah menggagalkan operasi tugas
    return created(made);
  } },
  { method: "PATCH", re: /^tasks\/([^/]+)$/, body: taskPatch, handle: async (c, a) => {
    const r = await c.activities.tasks.update(a.params[0], nullsToUndefined(a.body as Record<string, unknown>));
    await autoSync(c, a.params[0]);
    return ok(r);
  } },
  { method: "DELETE", re: /^tasks\/([^/]+)$/, handle: async (c, a) => {
    const page = resolveNotion(c) ? (await c.settings.getNotionMap?.().catch(() => ({} as Record<string, { pageId?: string }>)))?.[a.params[0]]?.pageId : undefined;
    await c.activities.tasks.remove(a.params[0]);
    if (page) await archiveMirror(c, a.params[0], page);   // hanya bila terbukti buatan kita; gagal = halaman dibiarkan
    return ok({ ok: true });
  } },
  { method: "POST", re: /^tasks\/([^/]+)\/complete$/, body: completeV, handle: async (c, a) => {
    const r = await c.activities.tasks.complete(a.params[0], (a.body as { opId?: string }).opId);
    await autoSync(c, a.params[0]);
    if (r.next) await autoSync(c, r.next.id);
    return ok(r);
  } },

  { method: "POST", re: /^tasks\/([^/]+)\/subtasks$/, body: subCreate, handle: async (c, a) => {
    const b = a.body as { title: string; opId?: string };
    return created(await c.activities.tasks.addSubtask(a.params[0], b.title, b.opId));
  } },
  { method: "PATCH", re: /^subtasks\/([^/]+)$/, body: subPatch, handle: async (c, a) => ok(await c.activities.tasks.updateSubtask(a.params[0], a.body as { title?: string; done?: boolean })) },
  { method: "POST", re: /^subtasks\/([^/]+)\/move$/, body: subMove, handle: async (c, a) => {
    await c.activities.tasks.moveSubtask(a.params[0], (a.body as { dir: "up" | "down" }).dir === "up" ? -1 : 1);
    return ok({ ok: true });
  } },
  { method: "DELETE", re: /^subtasks\/([^/]+)$/, handle: async (c, a) => { await c.activities.tasks.removeSubtask(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^inbox$/, body: inboxCreate, handle: async (c, a) => {
    const b = a.body as { title: string; opId?: string };
    return created(await c.activities.inbox.create({ title: b.title, done: false, ...(b.opId ? { opId: b.opId } : {}) } as Omit<InboxItem, "id">));
  } },
  { method: "PATCH", re: /^inbox\/([^/]+)$/, body: inboxPatch, handle: async (c, a) => ok(await c.activities.inbox.update(a.params[0], a.body as Partial<InboxItem>)) },
  { method: "DELETE", re: /^inbox\/([^/]+)$/, handle: async (c, a) => { await c.activities.inbox.remove(a.params[0]); return ok({ ok: true }); } },
  { method: "POST", re: /^inbox\/([^/]+)\/process$/, body: inboxProcess, handle: async (c, a) => {
    const b = a.body as { priority?: Task["priority"]; dueDate?: string; area?: string; opId?: string };
    return created(await c.activities.inbox.process(a.params[0], b));
  } },

  { method: "GET", re: /^bills\/reminders$/, handle: async (c) => ok(await c.finance.bills.reminders()) },
  { method: "POST", re: /^bills\/([^/]+)\/pay$/, body: payV, handle: async (c, a) => {
    const b = a.body as { accountId: string; paidOn?: string; opId?: string };
    return ok(await c.finance.bills.pay(a.params[0], b), 200);
  } },
  { method: "POST", re: /^bills\/([^/]+)\/unpay$/, body: unpayV, handle: async (c, a) => ok(await c.finance.bills.unpay(a.params[0], (a.body as { opId?: string }).opId)) },
];
