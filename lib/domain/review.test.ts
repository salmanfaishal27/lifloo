import { describe, expect, it } from "vitest";
import { buildCheckinSet } from "./habits";
import { buildReview, delta, expenseByCategory, isoWeekKey, longestStreakInRange, reviewPeriod, reviewTitle, shiftReviewPeriod, weekStartOf, type ReviewInput } from "./review";
import type { Habit, Transaction } from "./types";

const tx = (id: string, date: string, kind: Transaction["kind"], amount: number, category = "Food"): Transaction =>
  ({ id, date, kind, amount, accountId: "a1", category, subcategory: "", note: "" });
const habit = (days: number[], id = "h1"): Habit => ({ id, name: id, days, target: "", kind: "bangun" });
const base = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  transactions: [], tasks: [], habits: [], checkinSet: buildCheckinSet([]), budgets: [], bills: [], journal: [], goals: [], agenda: [],
  coverage: { txFrom: null, doneTasksFrom: null, checkinsFrom: null, activities: true, agenda: true }, ...over,
});

describe("reviewPeriod: weeks start on Monday", () => {
  it("maps every weekday of a week to the same Mon–Sun range", () => {
    for (const d of ["2026-12-14", "2026-12-16", "2026-12-20"]) { // Mon, Wed, Sun
      const p = reviewPeriod("weekly", d, "2026-12-31");
      expect([p.start, p.end]).toEqual(["2026-12-14", "2026-12-20"]);
    }
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday belongs to the previous Monday's week
  });
  it("crosses month and year boundaries", () => {
    const p = reviewPeriod("weekly", "2027-01-01", "2027-02-01"); // Friday
    expect([p.start, p.end]).toEqual(["2026-12-28", "2027-01-03"]);
    expect(p.prev).toEqual({ start: "2026-12-21", end: "2026-12-27" });
  });
  it("labels ISO weeks including week 53 and year rollover", () => {
    expect(isoWeekKey("2026-12-14")).toBe("2026-W51");
    expect(isoWeekKey("2026-12-28")).toBe("2026-W53");
    expect(isoWeekKey("2027-01-03")).toBe("2026-W53");
    expect(isoWeekKey("2027-01-04")).toBe("2027-W01");
    expect(isoWeekKey("2024-12-30")).toBe("2025-W01");
    expect(reviewTitle(reviewPeriod("weekly", "2026-12-14", "2026-12-14"))).toBe("Weekly review 2026-W51");
  });
});

describe("reviewPeriod: months", () => {
  it("handles 28/29/30/31-day months and the previous month", () => {
    expect(reviewPeriod("monthly", "2028-02-10", "2028-03-01")).toMatchObject({ start: "2028-02-01", end: "2028-02-29", key: "2028-02", prev: { start: "2028-01-01", end: "2028-01-31" } });
    expect(reviewPeriod("monthly", "2026-02-10", "2026-03-01").end).toBe("2026-02-28");
    expect(reviewPeriod("monthly", "2026-11-30", "2026-12-01").end).toBe("2026-11-30");
    expect(reviewPeriod("monthly", "2027-01-15", "2027-01-31").prev).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });
  it("in-progress period compares with the same elapsed days of the previous one", () => {
    const p = reviewPeriod("monthly", "2026-12-12", "2026-12-12");
    expect(p).toMatchObject({ inProgress: true, effEnd: "2026-12-12", prev: { start: "2026-11-01", end: "2026-11-12" } });
    const w = reviewPeriod("weekly", "2026-12-16", "2026-12-16"); // Wednesday: 3 days elapsed
    expect(w.prev).toEqual({ start: "2026-12-07", end: "2026-12-09" });
  });
  it("a finished period is not in progress and uses the full previous period", () => {
    const p = reviewPeriod("weekly", "2026-12-07", "2026-12-16");
    expect(p).toMatchObject({ inProgress: false, effEnd: "2026-12-13", prev: { start: "2026-11-30", end: "2026-12-06" } });
  });
  it("the last day of the period is finished, the first day is in progress", () => {
    expect(reviewPeriod("weekly", "2026-12-20", "2026-12-20").inProgress).toBe(false);
    expect(reviewPeriod("weekly", "2026-12-14", "2026-12-14").inProgress).toBe(true);
  });
  it("shiftReviewPeriod goes back/forward and flags future periods", () => {
    const cur = reviewPeriod("monthly", "2026-12-12", "2026-12-12");
    expect(shiftReviewPeriod(cur, -1, "2026-12-12").key).toBe("2026-11");
    expect(shiftReviewPeriod(cur, -12, "2026-12-12").key).toBe("2025-12");
    expect(shiftReviewPeriod(cur, 1, "2026-12-12").future).toBe(true);
    expect(shiftReviewPeriod(reviewPeriod("weekly", "2027-01-01", "2027-01-01"), -1, "2027-01-01").key).toBe("2026-W52");
  });
  it("timezone-independent: pure string arithmetic", () => {
    const old = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try { expect(reviewPeriod("weekly", "2026-12-14", "2026-12-14").start).toBe("2026-12-14"); } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
  });
});

describe("delta / expenseByCategory", () => {
  it("returns null pct on zero baseline", () => {
    expect(delta(5, 0)).toEqual({ diff: 5, pct: null, dir: "up" });
    expect(delta(0, 0)).toEqual({ diff: 0, pct: null, dir: "flat" });
    expect(delta(50, 100)).toEqual({ diff: -50, pct: -50, dir: "down" });
  });
  it("ignores transfers/income and is stable on ties (by name)", () => {
    const t = [tx("1", "2026-12-01", "expense", 100, "B"), tx("2", "2026-12-02", "expense", 100, "A"), tx("3", "2026-12-02", "transfer", 999, "A"), tx("4", "2026-12-02", "income", 999, "Z")];
    expect(expenseByCategory(t, ["2026-12-01", "2026-12-31"])).toEqual([{ category: "A", amount: 100 }, { category: "B", amount: 100 }]);
  });
});

describe("buildReview", () => {
  const today = "2026-12-16";
  it("empty data gives zeros/empty lists, never NaN", () => {
    const r = buildReview(reviewPeriod("weekly", today, today), base(), today);
    if (!r.money.available || !r.habits.available || !r.journal.available || !r.tasks.available) throw new Error("expected available");
    expect(r.money).toMatchObject({ income: 0, expense: 0, net: 0, topCategories: [], txCount: 0 });
    expect(r.habits).toMatchObject({ rows: [], pct: null });
    expect(r.journal).toMatchObject({ entries: 0, moodAvg: null, moodTrend: null });
    expect(r.tasks).toMatchObject({ completed: 0, overdue: 0 });
    expect(r.tasksCreated).toBeNull();
  });
  it("money: excludes transfers, compares with the same elapsed days, shares of expense", () => {
    const txs = [
      tx("1", "2026-12-14", "income", 1000), tx("2", "2026-12-15", "expense", 300, "Food"), tx("3", "2026-12-15", "expense", 100, "Fun"),
      tx("4", "2026-12-15", "transfer", 5000),
      tx("5", "2026-12-07", "expense", 200, "Food"), tx("6", "2026-12-12", "expense", 9999, "Food"), // 12-12 is outside prev (07..09)
    ];
    const r = buildReview(reviewPeriod("weekly", today, today), base({ transactions: txs }), today);
    if (!r.money.available) throw new Error("x");
    expect(r.money).toMatchObject({ income: 1000, expense: 400, net: 600, txCount: 3 });
    expect(r.money.prev).toMatchObject({ available: true, expense: 200 });
    expect(r.money.expenseDelta).toEqual({ diff: 200, pct: 100, dir: "up" });
    expect(r.money.topCategories[0]).toMatchObject({ category: "Food", amount: 300, sharePct: 75, prevAmount: 200 });
  });
  it("money: outside the loaded window -> unavailable; previous outside -> no delta", () => {
    const cov = { txFrom: "2026-12-10", doneTasksFrom: null, checkinsFrom: null, activities: true, agenda: true };
    const a = buildReview(reviewPeriod("weekly", "2026-12-08", today), base({ coverage: cov }), today);
    expect(a.money).toEqual({ available: false, reason: "n/a — outside the loaded window" });
    const b = buildReview(reviewPeriod("weekly", "2026-12-14", today), base({ coverage: cov }), today);
    if (!b.money.available) throw new Error("x");
    expect(b.money.incomeDelta).toBeNull();
    expect(b.money.prev.available).toBe(false);
  });
  it("budgets use the month-to-date status and flag over budget", () => {
    const r = buildReview(reviewPeriod("monthly", today, today), base({
      transactions: [tx("1", "2026-12-02", "expense", 150, "Food")], budgets: [{ month: "2026-12", category: "Food", amount: 100 }, { month: "2026-11", category: "Fun", amount: 5 }],
    }), today);
    if (!r.money.available) throw new Error("x");
    expect(r.money.budgets).toEqual([{ category: "Food", budget: 100, spent: 150, pct: 150, status: { level: "melebihi", label: "Over budget" } }]);
  });
  it("bills: paid in period vs due-unpaid and overdue", () => {
    const bills = [
      { id: "b1", name: "Rent", amount: 500, dueDate: "2026-12-10", frequency: "Monthly" as const, paid: true, paidOn: "2026-12-15" },
      { id: "b2", name: "Net", amount: 100, dueDate: "2026-12-15", frequency: "Monthly" as const, paid: false },
      { id: "b3", name: "Gym", amount: 50, dueDate: "2026-12-19", frequency: "Monthly" as const, paid: false },
    ];
    const r = buildReview(reviewPeriod("weekly", today, today), base({ bills }), today);
    if (!r.money.available) throw new Error("x");
    expect(r.money.billsPaid).toEqual({ count: 1, amount: 500 });
    expect(r.money.billsUnpaid).toEqual({ count: 1, amount: 100, overdue: 1 }); // Gym is due after effEnd (today)
  });
  it("tasks: completed in period, overdue only for open tasks past due; done-window honesty", () => {
    const t = (id: string, status: "Done" | "Not started", dueDate: string, doneOn?: string) => ({ id, title: id, description: "", status, priority: "Low" as const, area: "", startDate: "", dueDate, doneOn });
    const tasks = [t("1", "Done", "2026-12-14", "2026-12-15"), t("2", "Not started", "2026-12-15"), t("3", "Not started", "2026-12-30"), t("4", "Done", "2026-12-01", "2026-12-08")];
    const r = buildReview(reviewPeriod("weekly", today, today), base({ tasks }), today);
    expect(r.tasks).toMatchObject({ available: true, completed: 1, prevCompleted: 1, dueInPeriod: 2, dueDone: 1, overdue: 1 });
    const old = buildReview(reviewPeriod("weekly", "2026-09-01", today), base({ tasks, coverage: { txFrom: null, doneTasksFrom: "2026-10-17", checkinsFrom: null, activities: true, agenda: true } }), today);
    expect(old.tasks).toEqual({ available: false, reason: "n/a — outside the loaded window" });
    // Periode dimuat, pembandingnya tidak: perbandingan tidak tersedia, bukan "No change".
    const edge = buildReview(reviewPeriod("weekly", today, today), base({ tasks, coverage: { txFrom: "2026-12-14", doneTasksFrom: "2026-12-14", checkinsFrom: "2026-12-14", activities: true, agenda: true } }), today);
    expect(edge.tasks).toMatchObject({ available: true, completed: 1, prevCompleted: null, completedDelta: null });
    expect(edge.habits).toMatchObject({ available: true, prevPct: null });
    expect(edge.money).toMatchObject({ available: true, incomeDelta: null, expenseDelta: null, netDelta: null });
    const off = buildReview(reviewPeriod("weekly", today, today), base({ coverage: { txFrom: null, doneTasksFrom: null, checkinsFrom: null, activities: false, agenda: false } }), today);
    expect(off.tasks.available).toBe(false);
    expect(off.agenda.available).toBe(false);
  });
  it("habits: schedule-aware adherence and streaks; unscheduled days do not break a streak", () => {
    const h = habit([1, 3, 5]); // Mon/Wed/Fri
    const set = buildCheckinSet([{ habitId: "h1", date: "2026-12-14", note: "", time: "" }, { habitId: "h1", date: "2026-12-16", note: "", time: "" }]);
    const r = buildReview(reviewPeriod("weekly", today, today), base({ habits: [h], checkinSet: set }), today);
    if (!r.habits.available) throw new Error("x");
    expect(r.habits.rows[0]).toMatchObject({ done: 2, scheduled: 2, pct: 100, longestStreak: 2, currentStreak: 2 });
    expect(longestStreakInRange(h, buildCheckinSet([]), ["2026-12-14", "2026-12-20"], today)).toBe(0);
    // archived habits are ignored
    expect(buildReview(reviewPeriod("weekly", today, today), base({ habits: [{ ...h, archived: true }] }), today).habits).toMatchObject({ available: true, rows: [], pct: null });
  });
  it("journal: counts entries, ignores review reflections, mood trend vs previous", () => {
    const j = (id: string, date: string, mood: 0 | 1 | 2 | 3 | 4 | 5, tags: string[] = []) => ({ id, date, title: id, text: "", mood, tags });
    const r = buildReview(reviewPeriod("weekly", today, today), base({ journal: [j("a", "2026-12-14", 4), j("b", "2026-12-15", 5), j("c", "2026-12-15", 0, ["review"]), j("d", "2026-12-08", 2)] }), today);
    if (!r.journal.available) throw new Error("x");
    expect(r.journal).toMatchObject({ entries: 2, moodAvg: 4.5, prevMoodAvg: 2, moodTrend: "up", prevEntries: 1 });
  });
  it("goals: milestones done in period and updates", () => {
    const g = { id: "g1", name: "G", description: "", category: "", status: "Active" as const, dueDate: "", method: "milestone" as const, log: [["2026-12-15", "x"]] as [string, string][],
      milestones: [{ id: "m1", title: "", dueDate: "", done: true, doneOn: "2026-12-15" }, { id: "m2", title: "", dueDate: "", done: false }] };
    const r = buildReview(reviewPeriod("weekly", today, today), base({ goals: [g] }), today);
    expect(r.goals).toMatchObject({ available: true, milestonesDone: 1, updates: 1, active: 1, rows: [{ pct: 50, milestonesDone: 1 }] });
  });
  it("a future period has no numbers", () => {
    const r = buildReview(reviewPeriod("weekly", "2027-02-01", today), base(), today);
    expect(r.money.available).toBe(false);
    expect(r.habits.available).toBe(false);
  });
});
