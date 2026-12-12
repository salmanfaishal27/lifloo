import { describe, expect, it } from "vitest";
import { addedEntries } from "./diff";
import { healthOps } from "./health";
import { moodAverage, moodCounts, normalizeTags, searchEntries } from "./journal";
import type { HealthData, JournalEntry } from "./types";

describe("addedEntries", () => {
  it("finds pushed, unshifted and window-shifted entries, and ignores no-ops", () => {
    expect(addedEntries([1, 2], [1, 2, 3])).toEqual([3]);
    expect(addedEntries(["b", "c"], ["a", "b", "c"])).toEqual(["a"]);
    expect(addedEntries([1, 2, 3], [2, 3, 4])).toEqual([4]); // shift + push
    expect(addedEntries([1, 2], [1, 2])).toEqual([]);
    expect(addedEntries([], [["x", 1]])).toEqual([["x", 1]]);
  });
  it("falls back to a multiset difference for any other change", () => {
    expect(addedEntries([1, 2, 3], [9, 2, 5])).toEqual([9, 5]);
  });
});

const empty: HealthData = { weight: [], sleep: [], water: 0, exercise: [] };
describe("healthOps", () => {
  let n = 0;
  const id = () => `id${++n}`;
  it("turns additions into new log rows and a water value, never into deletions", () => {
    const next: HealthData = { weight: [["2026-12-10", 70]], sleep: [7.5], water: 0.25, exercise: [["2026-12-11", "Run", 30, "min"]] };
    const ops = healthOps(empty, next, id);
    expect(ops.logs.map((l) => [l.kind, l.value, l.unit, l.label, l.date])).toEqual([
      ["weight", 70, "kg", "", "2026-12-10"], ["sleep", 7.5, "h", "", undefined], ["exercise", 30, "min", "Run", "2026-12-11"],
    ]);
    expect(new Set(ops.logs.map((l) => l.opId)).size).toBe(3);
    expect(ops.water).toBe(0.25);
  });
  it("no change -> no operations; trimmed history is not a deletion", () => {
    expect(healthOps(next(), next(), id)).toEqual({ logs: [] });
    expect(healthOps({ ...empty, sleep: [1, 2, 3] }, { ...empty, sleep: [2, 3] }, id)).toEqual({ logs: [] });
  });
  const next = (): HealthData => ({ weight: [["2026-12-10", 70]], sleep: [7], water: 1, exercise: [] });
});

const e = (id: string, date: string, mood: JournalEntry["mood"], extra: Partial<JournalEntry> = {}): JournalEntry =>
  ({ id, date, title: "", text: "text", mood, tags: [], ...extra });
describe("journal domain", () => {
  it("mood average ignores entries without mood; none -> null", () => {
    expect(moodAverage([e("a", "2026-12-01", 5), e("b", "2026-12-02", 3), e("c", "2026-12-03", 0)])).toBe(4);
    expect(moodAverage([e("a", "2026-12-01", 0)])).toBeNull();
    expect(moodAverage([])).toBeNull();
  });
  it("mood counts skip mood 0", () => {
    expect(moodCounts([e("a", "d", 5), e("b", "d", 5), e("c", "d", 1), e("d", "d", 0)])).toEqual({ 1: 1, 2: 0, 3: 0, 4: 0, 5: 2 });
  });
  it("normalises tags: lowercase, no #, unique, order kept", () => {
    expect(normalizeTags([" #Work ", "work", "Health", "", "#"])).toEqual(["work", "health"]);
  });
  it("search is case-insensitive over title and text, filters tag and mood, newest first", () => {
    const list = [e("a", "2026-12-01", 3, { title: "Park walk", tags: ["health"] }), e("b", "2026-12-05", 4, { text: "PARK again", tags: ["health", "fun"] }), e("c", "2026-12-03", 4, { text: "Work" })];
    expect(searchEntries(list, { q: "park" }).map((x) => x.id)).toEqual(["b", "a"]);
    expect(searchEntries(list, { tag: "fun" }).map((x) => x.id)).toEqual(["b"]);
    expect(searchEntries(list, { mood: "4" }).map((x) => x.id)).toEqual(["b", "c"]);
    expect(searchEntries(list, {}).map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});
