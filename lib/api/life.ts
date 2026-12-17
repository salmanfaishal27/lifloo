/**
 * Route /api/v1 slice 2 (Habits, Check-ins, Goals, Journal, Health, Assets). Validasi ketat di sini; aturan data
 * (tanggal masa depan, batas nominal, kepemilikan) ditegakkan ulang oleh adapter dan database.
 */
import type { Asset, Goal, Habit, JournalEntry } from "../domain/types";
import { isValidDate } from "../domain/time";
import type { HealthOps } from "../domain/health";
import type { ApiContext, Route } from "./router";
import { fail, json } from "./http";
import { arr, bool, date, dateOrEmpty, dateText, int, nested, nullable, num, object, oneOf, patch, str, uuid } from "./validate";

const ok = (data: unknown, status = 200) => json(status, { data });
const created = (data: unknown) => json(201, { data });
const MAX = 1_000_000_000_000;

/* ---- habits ---- */
const habitShape = {
  name: str({ min: 1, max: 120 }), target: str({ max: 120 }), kind: oneOf("bangun", "kurangi"),
  days: arr(int(0, 6), 7),
};
const habitCreate = object(habitShape, { archived: bool, goalId: nullable(uuid), opId: uuid });
const habitPatch = patch({ ...habitShape, archived: bool, goalId: nullable(uuid) });
const checkinCreate = object({ habitId: uuid, date }, { note: str({ max: 500 }), time: str({ max: 5 }) });

/* ---- goals ---- */
const milestoneV = nested(object({ id: str({ max: 64 }), title: str({ min: 1, max: 200 }), done: bool }, { dueDate: dateOrEmpty, doneOn: date }));
const goalShape = {
  name: str({ min: 1, max: 160 }), description: str({ max: 2000 }), category: str({ max: 80 }),
  status: oneOf("Planned", "Active", "Paused", "Done", "Cancelled"), dueDate: dateOrEmpty, method: oneOf("milestone", "nilai"),
  unit: str({ max: 20 }), linkedAccountId: uuid, target: num(0, MAX), current: num(0, MAX),
  milestones: arr(milestoneV, 100), log: arr(dateText(300), 250),
};
const goalCreate = object(
  { name: goalShape.name, status: goalShape.status, method: goalShape.method, dueDate: goalShape.dueDate },
  { description: goalShape.description, category: goalShape.category, unit: goalShape.unit, linkedAccountId: goalShape.linkedAccountId, target: goalShape.target, current: goalShape.current, milestones: goalShape.milestones, log: goalShape.log, opId: uuid },
);
const goalPatch = patch(goalShape);

/* ---- journal ---- */
const journalShape = {
  date, title: str({ max: 200 }), text: str({ min: 1, max: 20_000 }), mood: int(0, 5), tags: arr(str({ min: 1, max: 40 }), 20),
};
const journalCreate = object({ date, text: journalShape.text }, { title: journalShape.title, mood: journalShape.mood, tags: journalShape.tags, opId: uuid });
const journalPatch = patch(journalShape);

/* ---- assets ---- */
const assetShape = {
  name: str({ min: 1, max: 160 }), boughtOn: dateOrEmpty, price: int(0, MAX), warrantyUntil: dateOrEmpty,
  nextServiceDate: dateOrEmpty, nextServiceTitle: str({ max: 160 }), estimatedValue: int(0, MAX),
};
const assetCreate = object(assetShape, { opId: uuid });
const assetPatch = patch(assetShape);

/* ---- health ---- */
const healthLog = nested(object({ kind: oneOf("weight", "sleep", "exercise"), value: num(0, 1440), unit: str({ max: 20 }), label: str({ max: 120 }), opId: uuid }, { date }));
const healthApply = object({ logs: arr(healthLog, 20) }, { water: num(0, 20) });

export const lifeRoutes: Route[] = [
  { method: "GET", re: /^life\/snapshot$/, handle: async (c: ApiContext, a) => {
    const since = a.query.get("checkinsSince");
    if (since !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(since) && isValidDate(since))) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", { checkinsSince: "Use a valid date (YYYY-MM-DD)." });
    const [habits, checkins, goals, journal, assets, health] = await Promise.all([
      c.life.habits.list(), c.life.checkins.list(since ?? undefined), c.life.goals.list(), c.life.journal.list(), c.life.assets.list(), c.life.health.get(),
    ]);
    return ok({ habits, checkins, goals, journal, assets, health });
  } },

  { method: "POST", re: /^habits$/, body: habitCreate, handle: async (c, a) => created(await c.life.habits.create(a.body as Omit<Habit, "id">)) },
  { method: "PATCH", re: /^habits\/([^/]+)$/, body: habitPatch, handle: async (c, a) => ok(await c.life.habits.update(a.params[0], a.body as Partial<Habit>)) },
  { method: "DELETE", re: /^habits\/([^/]+)$/, handle: async (c, a) => { await c.life.habits.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^checkins$/, body: checkinCreate, handle: async (c, a) => {
    const b = a.body as { habitId: string; date: string; note?: string; time?: string };
    return created(await c.life.checkins.add({ habitId: b.habitId, date: b.date, note: b.note ?? "", time: b.time ?? "" }));
  } },
  { method: "DELETE", re: /^checkins\/([^/]+)\/(\d{4}-\d{2}-\d{2})$/, handle: async (c, a) => {
    const f: Record<string, string> = {};
    if (uuid(a.params[0], "habitId", f) === undefined || date(a.params[1], "date", f) === undefined) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", f);
    await c.life.checkins.remove(a.params[0], a.params[1]);
    return ok({ ok: true });
  } },

  { method: "POST", re: /^goals$/, body: goalCreate, handle: async (c, a) => {
    const b = a.body as Partial<Goal>;
    return created(await c.life.goals.create({ description: "", category: "", milestones: [], log: [], ...b } as Omit<Goal, "id">));
  } },
  { method: "PATCH", re: /^goals\/([^/]+)$/, body: goalPatch, handle: async (c, a) => ok(await c.life.goals.update(a.params[0], a.body as Partial<Goal>)) },
  { method: "DELETE", re: /^goals\/([^/]+)$/, handle: async (c, a) => { await c.life.goals.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^journal$/, body: journalCreate, handle: async (c, a) => {
    const b = a.body as Partial<JournalEntry>;
    return created(await c.life.journal.create({ title: "", mood: 0, tags: [], ...b } as Omit<JournalEntry, "id">));
  } },
  { method: "PATCH", re: /^journal\/([^/]+)$/, body: journalPatch, handle: async (c, a) => ok(await c.life.journal.update(a.params[0], a.body as Partial<JournalEntry>)) },
  { method: "DELETE", re: /^journal\/([^/]+)$/, handle: async (c, a) => { await c.life.journal.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^assets$/, body: assetCreate, handle: async (c, a) => created(await c.life.assets.create(a.body as Omit<Asset, "id">)) },
  { method: "PATCH", re: /^assets\/([^/]+)$/, body: assetPatch, handle: async (c, a) => ok(await c.life.assets.update(a.params[0], a.body as Partial<Asset>)) },
  { method: "DELETE", re: /^assets\/([^/]+)$/, handle: async (c, a) => { await c.life.assets.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^health\/apply$/, body: healthApply, handle: async (c, a) => ok(await c.life.health.apply(a.body as HealthOps)) },
];
