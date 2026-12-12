import { describe, expect, it } from "vitest";
import { goalProgress } from "./goals";
import type { Goal } from "./types";

const base: Goal = { id: "g", name: "g", description: "", category: "x", status: "Aktif", dueDate: "2027-01-01", method: "milestone", milestones: [], log: [] };
const ms = (done: boolean[]) => done.map((d, i) => ({ id: "m" + i, title: "m", dueDate: "", done: d }));

describe("goalProgress — milestone", () => {
  it("2 dari 5 = 40%", () => {
    const p = goalProgress({ ...base, milestones: ms([true, true, false, false, false]) });
    expect(p.pct).toBe(40);
    expect(p.label).toBe("2 dari 5 milestone selesai");
  });
  it("tanpa milestone = 0%", () => expect(goalProgress(base)).toEqual({ pct: 0, label: "Belum ada milestone" }));
});

describe("goalProgress — nilai terukur", () => {
  const v: Goal = { ...base, method: "nilai", target: 10, current: 7, unit: "km" };
  it("7 dari 10 km = 70%", () => {
    const p = goalProgress(v);
    expect(p.pct).toBe(70);
    expect(p.label).toBe("7 dari 10 km");
  });
  it("dibatasi 100%", () => expect(goalProgress({ ...v, current: 15 }).pct).toBe(100));
  it("tidak negatif", () => expect(goalProgress({ ...v, current: -3 }).pct).toBe(0));
  it("terhubung ke akun memakai saldo akun", () => {
    const g: Goal = { ...base, method: "nilai", target: 60_000_000, unit: "Rp", linkedAccountId: "a4", current: 0 };
    const p = goalProgress(g, 23_000_000);
    expect(p.pct).toBe(38);
    expect(p.label).toBe("Rp 23.000.000 dari Rp 60.000.000");
  });
  it("target 0 tidak membagi nol", () => expect(goalProgress({ ...v, target: 0 }).pct).toBe(0));
});
