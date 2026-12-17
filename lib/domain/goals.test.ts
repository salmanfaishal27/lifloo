import { describe, expect, it } from "vitest";
import { goalHabitStats, goalProgress, goalProgressFromHabits, habitsForGoal, linkableGoals } from "./goals";
import { buildCheckinSet } from "./habits";
import type { Goal, Habit } from "./types";

const base: Goal = { id: "g", name: "g", description: "", category: "x", status: "Active", dueDate: "2027-01-01", method: "milestone", milestones: [], log: [] };
const ms = (done: boolean[]) => done.map((d, i) => ({ id: "m" + i, title: "m", dueDate: "", done: d }));

describe("goalProgress — milestone", () => {
  it("2 of 5 = 40%", () => {
    const p = goalProgress({ ...base, milestones: ms([true, true, false, false, false]) });
    expect(p.pct).toBe(40);
    expect(p.label).toBe("2 of 5 milestones done");
  });
  it("no milestones = 0%", () => expect(goalProgress(base)).toEqual({ pct: 0, label: "No milestones yet" }));
});

describe("goalProgress — nilai terukur", () => {
  const v: Goal = { ...base, method: "nilai", target: 10, current: 7, unit: "km" };
  it("7 of 10 km = 70%", () => {
    const p = goalProgress(v);
    expect(p.pct).toBe(70);
    expect(p.label).toBe("7 of 10 km");
  });
  it("capped at 100%", () => expect(goalProgress({ ...v, current: 15 }).pct).toBe(100));
  it("never negative", () => expect(goalProgress({ ...v, current: -3 }).pct).toBe(0));
  it("linked to an account uses its balance", () => {
    const g: Goal = { ...base, method: "nilai", target: 60_000_000, unit: "Rp", linkedAccountId: "a4", current: 0 };
    const p = goalProgress(g, 23_000_000);
    expect(p.pct).toBe(38);
    expect(p.label).toBe("Rp 23,000,000 of Rp 60,000,000");
  });
  it("target 0 does not divide by zero", () => expect(goalProgress({ ...v, target: 0 }).pct).toBe(0));
});

describe("goal-habit links", () => {
  const day = [0, 1, 2, 3, 4, 5, 6];
  const h = (id: string, name: string, extra: Partial<Habit> = {}): Habit => ({ id, name, days: day, target: "", kind: "bangun", goalId: "g1", ...extra });
  const today = "2026-12-13";

  it("habitsForGoal keeps only active habits linked to the goal, sorted by name", () => {
    const hs = [h("h2", "Swim"), h("h1", "Run"), h("h3", "Old", { archived: true }), h("h4", "Other", { goalId: "g2" }), h("h5", "None", { goalId: undefined }), h("h6", "Null", { goalId: null })];
    expect(habitsForGoal(hs, "g1").map((x) => x.id)).toEqual(["h1", "h2"]);
    expect(habitsForGoal(hs, "nope")).toEqual([]);
  });

  it("linkableGoals offers Planned/Active only, but keeps the currently linked goal", () => {
    const g = (id: string, status: Goal["status"]): Goal => ({ ...base, id, status });
    const gs = [g("a", "Planned"), g("b", "Active"), g("c", "Paused"), g("d", "Done"), g("e", "Cancelled")];
    expect(linkableGoals(gs).map((x) => x.id)).toEqual(["a", "b"]);
    expect(linkableGoals(gs, "d").map((x) => x.id)).toEqual(["a", "b", "d"]);
  });

  it("goalHabitStats pools adherence over 30 days and reports the best streak", () => {
    const set = buildCheckinSet([
      { habitId: "h1", date: "2026-12-13", note: "", time: "" }, { habitId: "h1", date: "2026-12-12", note: "", time: "" }, { habitId: "h1", date: "2026-12-11", note: "", time: "" },
      { habitId: "h2", date: "2026-12-13", note: "", time: "" },
    ]);
    const s = goalHabitStats([h("h1", "Run"), h("h2", "Swim"), h("h9", "Other", { goalId: "g2" })], "g1", set, today);
    expect(s.habits.map((x) => x.id)).toEqual(["h1", "h2"]);
    expect(s).toMatchObject({ scheduled: 60, done: 4, pct: 7, bestStreak: 3 });
    expect(goalHabitStats([h("h1", "Run")], "g1", set, today)).toEqual(goalHabitStats([h("h1", "Run")], "g1", set, today)); // deterministic
  });

  it("no linked habit = no stats and no derived progress", () => {
    const s = goalHabitStats([], "g1", buildCheckinSet([]), today);
    expect(s).toEqual({ habits: [], scheduled: 0, done: 0, pct: null, bestStreak: 0 });
    expect(goalProgressFromHabits(s)).toBeNull();
  });

  it("goalProgressFromHabits derives pct and label from adherence", () => {
    const set = buildCheckinSet([{ habitId: "h1", date: "2026-12-13", note: "", time: "" }]);
    const s = goalHabitStats([h("h1", "Run", { days: [0, 1, 2, 3, 4, 5, 6] })], "g1", set, today);
    expect(goalProgressFromHabits(s)).toEqual({ pct: 3, label: "1 of 30 scheduled habit days done (30 days)" });
  });
});
