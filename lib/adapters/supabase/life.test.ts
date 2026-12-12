/** Tes khusus adapter Supabase slice 2 (klien palsu): kunci idempotensi, arsip, owner_id, terjemahan error, validasi. */
import { describe, expect, it } from "vitest";
import { InvalidInputError, NotFoundError, UnavailableError, ConflictError } from "../../repositories/errors";
import { LIFE_TODAY, makeLifeSupabase } from "../../testing/harness";
import type { HealthRepositoryWithOps } from "./health";

const health = (h: ReturnType<typeof makeLifeSupabase>) => h.repos.health as HealthRepositoryWithOps;

const J = { date: "2026-12-12", title: "t", text: "body", mood: 3 as const, tags: ["a"] };
const OP = "bbbbbbbb-0000-4000-8000-000000000001";

describe("supabase life adapter", () => {
  it("never sends owner_id (database default auth.uid()) and never uses SQL text", async () => {
    const h = makeLifeSupabase();
    const hb = await h.repos.habits.create({ name: "x", days: [1], target: "", kind: "bangun" });
    await h.repos.checkins.add({ habitId: hb.id, date: LIFE_TODAY, note: "", time: "08:00" });
    await h.repos.journal.create(J);
    await h.repos.assets.create({ name: "a", boughtOn: "", price: 0, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 0 });
    await h.repos.goals.create({ name: "g", description: "", category: "", status: "Active", dueDate: "", method: "milestone", milestones: [{ id: "m1", title: "s", dueDate: "", done: false }], log: [[LIFE_TODAY, "Goal created"]] });
    await h.repos.health.update((x) => ({ ...x, water: 1 }));
    expect(h.fake!.writes.length).toBeGreaterThan(5);
    for (const w of h.fake!.writes) expect(JSON.stringify(w.payload)).not.toMatch(/owner_id/);
  });

  it("journal create is idempotent by opId; a reused key with other content is a conflict", async () => {
    const h = makeLifeSupabase();
    const a = await h.repos.journal.create({ ...J, opId: OP });
    const b = await h.repos.journal.create({ ...J, opId: OP });
    expect(b.id).toBe(a.id);
    expect(h.fake!.tbl("journal_entries")).toHaveLength(1);
    await expect(h.repos.journal.create({ ...J, text: "different", opId: OP })).rejects.toBeInstanceOf(ConflictError);
    await expect(h.repos.journal.create({ ...J, opId: "not-a-uuid" })).rejects.toBeInstanceOf(InvalidInputError);
  });

  it("goal create is idempotent by opId and does not duplicate milestones or history", async () => {
    const h = makeLifeSupabase();
    const input = { name: "g", description: "", category: "", status: "Active" as const, dueDate: "", method: "milestone" as const, milestones: [{ id: "m1", title: "s", dueDate: "", done: false }], log: [[LIFE_TODAY, "Goal created"]] as [string, string][], opId: OP };
    const a = await h.repos.goals.create(input);
    const b = await h.repos.goals.create(input);
    expect(b.id).toBe(a.id);
    expect(h.fake!.tbl("milestones")).toHaveLength(1);
    expect(h.fake!.tbl("goal_logs")).toHaveLength(1);
  });

  it("check-in: duplicate returns the existing row; future date, missing or archived habit are rejected", async () => {
    const h = makeLifeSupabase();
    const hb = await h.repos.habits.create({ name: "x", days: [0, 1, 2, 3, 4, 5, 6], target: "", kind: "bangun" });
    const a = await h.repos.checkins.add({ habitId: hb.id, date: "2026-12-12", note: "first", time: "08:15" });
    expect(a).toEqual({ habitId: hb.id, date: "2026-12-12", note: "first", time: "08:15" });
    const b = await h.repos.checkins.add({ habitId: hb.id, date: "2026-12-12", note: "other", time: "10:00" });
    expect(b.note).toBe("first");
    expect(h.fake!.tbl("habit_checkins")).toHaveLength(1);
    await expect(h.repos.checkins.add({ habitId: hb.id, date: "2026-12-14", note: "", time: "08:00" })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.checkins.add({ habitId: "00000000-0000-4000-8000-0000000fffff", date: "2026-12-12", note: "", time: "08:00" })).rejects.toBeInstanceOf(NotFoundError);
    await h.repos.habits.remove(hb.id);
    await expect(h.repos.checkins.add({ habitId: hb.id, date: "2026-12-11", note: "", time: "08:00" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("history is never hard-deleted: remove archives, check-in history survives habit removal", async () => {
    const h = makeLifeSupabase();
    const hb = await h.repos.habits.create({ name: "x", days: [1], target: "", kind: "bangun" });
    await h.repos.checkins.add({ habitId: hb.id, date: "2026-12-12", note: "", time: "08:00" });
    await h.repos.habits.remove(hb.id);
    await h.repos.checkins.removeAllForHabit(hb.id);
    expect(h.fake!.tbl("habits")).toHaveLength(1);
    expect(h.fake!.tbl("habits")[0].archived_at).toBeTruthy();
    expect(await h.repos.checkins.list()).toHaveLength(1);
    const j = await h.repos.journal.create(J);
    await h.repos.journal.remove(j.id);
    expect(h.fake!.tbl("journal_entries")).toHaveLength(1);
    expect(h.fake!.tbl("journal_entries")[0].archived_at).toBeTruthy();
    const g = await h.repos.goals.create({ name: "g", description: "", category: "", status: "Active", dueDate: "", method: "milestone", milestones: [{ id: "m", title: "s", dueDate: "", done: false }], log: [[LIFE_TODAY, "c"]] });
    await h.repos.goals.remove(g.id);
    expect(h.fake!.tbl("goals")).toHaveLength(1);
    expect(h.fake!.tbl("milestones")).toHaveLength(1);
    expect(h.fake!.tbl("goal_logs")).toHaveLength(1);
  });

  it("removing a milestone archives it; goal history only grows", async () => {
    const h = makeLifeSupabase();
    const g = await h.repos.goals.create({ name: "g", description: "", category: "", status: "Active", dueDate: "", method: "milestone", milestones: [{ id: "m", title: "s", dueDate: "", done: false }], log: [[LIFE_TODAY, "c"]] });
    await h.repos.goals.update(g.id, { milestones: [] });
    expect(h.fake!.tbl("milestones")).toHaveLength(1);
    expect(h.fake!.tbl("milestones")[0].archived_at).toBeTruthy();
    expect((await h.repos.goals.list())[0].milestones).toEqual([]);
  });

  it("rejects bad data with clear errors before touching the database", async () => {
    const h = makeLifeSupabase();
    await expect(h.repos.habits.create({ name: " ", days: [1], target: "", kind: "bangun" })).rejects.toThrow(/Habit name/);
    await expect(h.repos.habits.create({ name: "x", days: [], target: "", kind: "bangun" })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.habits.create({ name: "x", days: [7], target: "", kind: "bangun" })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.journal.create({ ...J, text: "  " })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.journal.create({ ...J, date: "2026-02-30" })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.goals.create({ name: "g", description: "", category: "", status: "Active", dueDate: "", method: "nilai", milestones: [], log: [] })).rejects.toThrow(/target/i);
    await expect(h.repos.assets.create({ name: "a", boughtOn: "", price: -1, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 0 })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.assets.create({ name: "a", boughtOn: "", price: 1.5, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 0 })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.health.update((x) => { x.weight.push(["2026-12-10", -3]); return x; })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.health.update((x) => { x.weight.push(["2027-01-01", 70]); return x; })).rejects.toBeInstanceOf(InvalidInputError);
    expect(h.fake!.tbl("habits")).toHaveLength(0);
  });

  it("database failures become a generic UnavailableError without SQL text", async () => {
    const h = makeLifeSupabase({ failOn: { "journal_entries.insert": { code: "XX000", message: "relation journal_entries secret sql" } } });
    const err = await h.repos.journal.create(J).catch((e) => e);
    expect(err).toBeInstanceOf(UnavailableError);
    expect(String(err.message)).not.toMatch(/journal_entries|sql/i);
    const h2 = makeLifeSupabase({ failOn: { "habits.select": { code: "XX000", message: "boom" } } });
    await expect(h2.repos.habits.list()).rejects.toBeInstanceOf(UnavailableError);
  });

  it("goal create that fails halfway archives the half-made goal", async () => {
    const h = makeLifeSupabase({ failOn: { "goal_logs.insert": { code: "XX000", message: "boom" } } });
    await expect(h.repos.goals.create({ name: "g", description: "", category: "", status: "Active", dueDate: "", method: "milestone", milestones: [], log: [[LIFE_TODAY, "c"]] })).rejects.toBeInstanceOf(UnavailableError);
    expect(await h.repos.goals.list()).toEqual([]);
  });

  it("health: water is one row per day, repeated logs with the same key do not duplicate", async () => {
    const h = makeLifeSupabase();
    for (let i = 1; i <= 4; i++) await h.repos.health.update((x) => ({ ...x, water: i * 0.25 }));
    expect(h.fake!.tbl("health_logs").filter((r) => r.kind === "water")).toHaveLength(1);
    const key = "cccccccc-0000-4000-8000-000000000001";
    const log = { kind: "weight" as const, date: "2026-12-12", value: 70, unit: "kg", label: "", opId: key };
    await health(h).apply({ logs: [log] });
    await health(h).apply({ logs: [log] });
    expect(h.fake!.tbl("health_logs").filter((r) => r.kind === "weight")).toHaveLength(1);
  });

  it("reading returns only the latest window (weight 30, sleep 7) in ascending order", async () => {
    const h = makeLifeSupabase();
    const logs = Array.from({ length: 35 }, (_, i) => ({ kind: "weight" as const, date: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, value: 60 + i, unit: "kg", label: "", opId: `dddddddd-0000-4000-8000-${String(i).padStart(12, "0")}` }));
    await health(h).apply({ logs: logs.slice(0, 20) });
    await health(h).apply({ logs: logs.slice(20) });
    const g = await h.repos.health.get();
    expect(g.weight).toHaveLength(30);
    const dates = g.weight.map((w) => w[0]);
    expect([...dates].sort()).toEqual(dates);
  });
});
