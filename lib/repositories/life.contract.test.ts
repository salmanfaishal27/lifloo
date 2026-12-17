/**
 * Tes kontrak slice 2 (Habits, Check-ins, Goals, Journal, Assets, Health): perilaku yang sama pada adapter memory,
 * adapter Supabase (klien palsu), dan jalur HTTP -> route handler -> Supabase (palsu).
 * Fake TIDAK membuktikan RLS/grants/PostgREST nyata (lihat docs/SMOKE-TEST-LIFE.md).
 */
import { describe, expect, it } from "vitest";
import { adherence, buildCheckinSet, goalProgress, moodAverage, searchEntries, streak } from "../domain";
import { LIFE_TODAY, makeLifeHttp, makeLifeMemory, makeLifeSupabase } from "../testing/harness";
import { NotFoundError } from "./errors";

const GONE = "00000000-0000-4000-8000-0000000fffff";
const habit = { name: "Run", days: [1, 3, 5], target: "30 min", kind: "bangun" as const };
const goalBase = { description: "", category: "Finance", status: "Active" as const, dueDate: "2027-06-30", method: "milestone" as const };

for (const make of [makeLifeMemory, makeLifeSupabase, makeLifeHttp] as const) {
  describe(`Life repository contract: ${make().name}`, () => {
    it("habits: create, list, edit, archive, reactivate, remove from the active list", async () => {
      const h = make();
      const a = await h.repos.habits.create(habit);
      expect(a).toMatchObject({ name: "Run", days: [1, 3, 5], target: "30 min", kind: "bangun" });
      expect(a.archived).toBeFalsy();
      const u = await h.repos.habits.update(a.id, { name: "Run 5k", days: [0, 6], kind: "kurangi", target: "max 1" });
      expect(u).toMatchObject({ name: "Run 5k", days: [0, 6], kind: "kurangi", target: "max 1" });
      expect((await h.repos.habits.update(a.id, { archived: true })).archived).toBe(true);
      expect((await h.repos.habits.update(a.id, { archived: false })).archived).toBeFalsy();
      await h.repos.habits.remove(a.id);
      expect((await h.repos.habits.list()).filter((x) => x.id === a.id && !x.archived)).toEqual([]);
      await expect(h.repos.habits.update(GONE, { name: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("habit-goal link: link, relink, unlink, hide archived goal, reject unknown/archived goal", async () => {
      const h = make();
      const g1 = await h.repos.goals.create({ ...goalBase, name: "Fitness", milestones: [], log: [] });
      const g2 = await h.repos.goals.create({ ...goalBase, name: "Reading", milestones: [], log: [] });
      const a = await h.repos.habits.create({ ...habit, goalId: g1.id });
      expect(a.goalId).toBe(g1.id);
      expect((await h.repos.habits.list()).find((x) => x.id === a.id)?.goalId).toBe(g1.id);
      const b = await h.repos.habits.create(habit); // no link by default
      expect(b.goalId ?? null).toBeNull();
      expect((await h.repos.habits.update(a.id, { name: "Run 10k" })).goalId).toBe(g1.id); // unrelated edit keeps the link
      expect((await h.repos.habits.update(a.id, { goalId: g2.id })).goalId).toBe(g2.id);
      expect((await h.repos.habits.update(a.id, { goalId: null })).goalId ?? null).toBeNull();
      expect((await h.repos.habits.list()).find((x) => x.id === a.id)?.goalId ?? null).toBeNull();
      await expect(h.repos.habits.update(a.id, { goalId: GONE })).rejects.toMatchObject({ code: "invalid" });
      await expect(h.repos.habits.create({ ...habit, goalId: GONE })).rejects.toMatchObject({ code: "invalid" });
      // archived (removed) goal can no longer be linked; an existing link stays in the data but the goal is gone from the list
      await h.repos.habits.update(a.id, { goalId: g1.id });
      await h.repos.goals.remove(g2.id);
      await expect(h.repos.habits.update(a.id, { goalId: g2.id })).rejects.toMatchObject({ code: "invalid" });
      await h.repos.goals.remove(g1.id);
      expect((await h.repos.goals.list()).map((g) => g.id)).toEqual([]);
      expect((await h.repos.habits.list()).find((x) => x.id === a.id)).toMatchObject({ name: "Run 10k" }); // habit survives
    });

    it("check-ins: one per habit and day, undo, and streak/adherence come from the domain", async () => {
      const h = make();
      const a = await h.repos.habits.create({ name: "Water", days: [0, 1, 2, 3, 4, 5, 6], target: "2 L", kind: "bangun" });
      for (const d of ["2026-12-13", "2026-12-12", "2026-12-11"]) await h.repos.checkins.add({ habitId: a.id, date: d, note: "ok", time: "07:30" });
      await h.repos.checkins.add({ habitId: a.id, date: "2026-12-13", note: "second tap", time: "09:00" }); // duplicate -> no second row
      const list = await h.repos.checkins.list();
      expect(list).toHaveLength(3);
      expect(list.find((c) => c.date === "2026-12-13")).toMatchObject({ habitId: a.id, note: "ok" });
      const set = buildCheckinSet(list);
      expect(streak(a, set, LIFE_TODAY)).toBe(3);
      expect(adherence(a, set, 7, LIFE_TODAY)).toMatchObject({ scheduled: 7, done: 3, pct: 43 });
      await h.repos.checkins.remove(a.id, "2026-12-13");
      await h.repos.checkins.remove(a.id, "2026-12-13"); // second undo is a no-op
      expect(await h.repos.checkins.list()).toHaveLength(2);
      expect(streak(a, buildCheckinSet(await h.repos.checkins.list()), LIFE_TODAY)).toBe(2); // today not yet done does not break it
    });

    it("goals (milestone): create with milestones, toggle, add, edit, remove milestone, history, progress", async () => {
      const h = make();
      const g = await h.repos.goals.create({
        ...goalBase, name: "Emergency fund", milestones: [{ id: "x1", title: "Open account", dueDate: "2027-01-31", done: false }, { id: "x2", title: "Save 3 months", dueDate: "", done: false }],
        log: [["2026-12-13", "Goal created"]],
      });
      expect(g).toMatchObject({ name: "Emergency fund", status: "Active", method: "milestone", dueDate: "2027-06-30" });
      expect(g.milestones.map((m) => m.title)).toEqual(["Open account", "Save 3 months"]);
      expect(g.log).toEqual([["2026-12-13", "Goal created"]]);
      expect(goalProgress(g).pct).toBe(0);

      const first = g.milestones[0];
      const done = await h.repos.goals.update(g.id, {
        milestones: g.milestones.map((m) => (m.id === first.id ? { ...m, done: true, doneOn: "2026-12-13" } : m)),
        log: [["2026-12-13", 'Milestone "Open account" done'], ...g.log],
      });
      expect(done.milestones.find((m) => m.title === "Open account")).toMatchObject({ done: true, doneOn: "2026-12-13" });
      expect(goalProgress(done).pct).toBe(50);
      expect(done.log).toEqual([["2026-12-13", 'Milestone "Open account" done'], ["2026-12-13", "Goal created"]]);

      const added = await h.repos.goals.update(g.id, {
        milestones: [...done.milestones, { id: `m${Date.now()}`, title: "Review yearly", dueDate: "2027-12-01", done: false }],
        log: [["2026-12-13", 'Milestone "Review yearly" added'], ...done.log],
      });
      expect(added.milestones.map((m) => m.title)).toEqual(["Open account", "Save 3 months", "Review yearly"]);
      expect(added.milestones.find((m) => m.title === "Open account")?.done).toBe(true); // existing state preserved
      expect(added.log).toHaveLength(3);

      const edited = await h.repos.goals.update(g.id, { milestones: added.milestones.map((m) => (m.title === "Review yearly" ? { ...m, title: "Review twice a year" } : m)) });
      expect(edited.milestones.map((m) => m.title)).toContain("Review twice a year");
      const reopened = await h.repos.goals.update(g.id, { milestones: edited.milestones.map((m) => (m.title === "Open account" ? { ...m, done: false, doneOn: undefined } : m)) });
      expect(reopened.milestones.find((m) => m.title === "Open account")?.done).toBe(false);
      const removed = await h.repos.goals.update(g.id, { milestones: reopened.milestones.filter((m) => m.title !== "Save 3 months") });
      expect(removed.milestones.map((m) => m.title)).toEqual(["Open account", "Review twice a year"]);
      expect(removed.log).toHaveLength(3); // history is never shortened
    });

    it("goals (measured value): target, current, status change; remove drops it from the list", async () => {
      const h = make();
      const g = await h.repos.goals.create({ ...goalBase, name: "Run 100 km", method: "nilai", target: 100, current: 10, unit: "km", milestones: [], log: [["2026-12-13", "Goal created"]] });
      expect(g).toMatchObject({ method: "nilai", target: 100, current: 10, unit: "km" });
      expect(goalProgress(g).pct).toBe(10);
      const u = await h.repos.goals.update(g.id, { current: 55.5, status: "Paused", log: [["2026-12-13", "Value updated to 55.5 km"], ...g.log] });
      expect(u).toMatchObject({ current: 55.5, status: "Paused" });
      expect(goalProgress(u).pct).toBe(56);
      expect((await h.repos.goals.list()).map((x) => x.id)).toEqual([g.id]);
      await h.repos.goals.remove(g.id);
      expect(await h.repos.goals.list()).toEqual([]);
      await expect(h.repos.goals.update(GONE, { name: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("journal: create, mood, tags, edit, search, remove", async () => {
      const h = make();
      const a = await h.repos.journal.create({ date: "2026-12-12", title: "Calm day", text: "Walked in the park", mood: 4, tags: ["health", "gratitude"] });
      const b = await h.repos.journal.create({ date: "2026-12-13", title: "", text: "Busy at work, tired", mood: 2, tags: ["work"] });
      await h.repos.journal.create({ date: "2026-12-11", title: "No mood", text: "Just notes", mood: 0, tags: [] });
      expect(a).toMatchObject({ date: "2026-12-12", title: "Calm day", mood: 4, tags: ["health", "gratitude"] });
      const list = await h.repos.journal.list();
      expect(list).toHaveLength(3);
      expect(moodAverage(list)).toBe(3);
      expect(searchEntries(list, { q: "PARK" }).map((e) => e.id)).toEqual([a.id]);
      expect(searchEntries(list, { tag: "work" }).map((e) => e.id)).toEqual([b.id]);
      expect(searchEntries(list, { mood: "2" }).map((e) => e.id)).toEqual([b.id]);
      const u = await h.repos.journal.update(b.id, { text: "Busy, but finished the report", mood: 3, tags: ["work", "win"] });
      expect(u).toMatchObject({ mood: 3, tags: ["work", "win"], text: "Busy, but finished the report" });
      await h.repos.journal.remove(a.id);
      expect((await h.repos.journal.list()).map((e) => e.id)).not.toContain(a.id);
      await expect(h.repos.journal.update(GONE, { title: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("assets: create, warranty and next service, edit, remove", async () => {
      const h = make();
      const a = await h.repos.assets.create({ name: "Laptop", boughtOn: "2025-01-10", price: 15_000_000, warrantyUntil: "2027-01-10", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 9_000_000 });
      expect(a).toMatchObject({ name: "Laptop", price: 15_000_000, warrantyUntil: "2027-01-10", nextServiceDate: "", estimatedValue: 9_000_000 });
      const u = await h.repos.assets.update(a.id, { nextServiceDate: "2026-12-20", nextServiceTitle: "Clean fans", estimatedValue: 8_500_000 });
      expect(u).toMatchObject({ nextServiceDate: "2026-12-20", nextServiceTitle: "Clean fans", estimatedValue: 8_500_000, name: "Laptop" });
      expect(await h.repos.assets.list()).toHaveLength(1);
      await h.repos.assets.remove(a.id);
      expect(await h.repos.assets.list()).toEqual([]);
    });

    it("health: starts empty; weight, sleep, exercise and water entries persist", async () => {
      const h = make();
      expect(await h.repos.health.get()).toEqual({ weight: [], sleep: [], water: 0, exercise: [] });
      await h.repos.health.update((x) => { x.weight.push(["2026-12-10", 70.5]); return x; });
      await h.repos.health.update((x) => { x.weight.push(["2026-12-12", 70.1]); return x; });
      await h.repos.health.update((x) => { x.sleep.push(7); return x; });
      await h.repos.health.update((x) => { x.sleep.push(7); return x; }); // same value twice must not be lost
      await h.repos.health.update((x) => { x.exercise.unshift(["2026-12-12", "Workout", 30, "min"]); return x; });
      await h.repos.health.update((x) => ({ ...x, water: 0.25 }));
      await h.repos.health.update((x) => ({ ...x, water: +(x.water + 0.25).toFixed(2) }));
      const g = await h.repos.health.get();
      expect(g.weight).toEqual([["2026-12-10", 70.5], ["2026-12-12", 70.1]]);
      expect(g.sleep).toEqual([7, 7]);
      expect(g.exercise).toEqual([["2026-12-12", "Workout", 30, "min"]]);
      expect(g.water).toBe(0.5);
    });
  });
}

describe("Habit-goal link when migration 20261219000000 is NOT applied (column missing)", () => {
  for (const make of [makeLifeSupabase, makeLifeHttp] as const) {
    it(`${make().name}: reads and normal writes work; writes that set a link are refused clearly`, async () => {
      const h = make({ missingColumns: { habits: ["goal_id"] } });
      const g = await h.repos.goals.create({ ...goalBase, name: "Fitness", milestones: [], log: [] });
      const a = await h.repos.habits.create(habit); // no goalId -> no goal_id in the write
      expect(a.goalId).toBeUndefined();
      expect((await h.repos.habits.update(a.id, { name: "Run 5k" })).name).toBe("Run 5k");
      expect((await h.repos.habits.list())).toHaveLength(1);
      const refused = { code: "not_connected", message: expect.stringContaining("20261219000000") };
      await expect(h.repos.habits.update(a.id, { goalId: g.id })).rejects.toMatchObject(refused);
      await expect(h.repos.habits.update(a.id, { goalId: null })).rejects.toMatchObject(refused);
      await expect(h.repos.habits.create({ ...habit, goalId: g.id })).rejects.toMatchObject(refused);
      expect((await h.repos.habits.list()).map((x) => x.name)).toEqual(["Run 5k"]); // nothing saved by the refused writes
    });
  }
});
