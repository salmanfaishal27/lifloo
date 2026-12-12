import { describe, expect, it } from "vitest";
import { adherence, adherenceInRange, buildCheckinSet, isScheduled, streak } from "./habits";
import type { Habit, HabitCheckin } from "./types";

// 2026-12-12 = Sabtu (6). 12-11 Jumat(5), 12-10 Kamis(4), 12-09 Rabu(3), 12-08 Selasa(2), 12-07 Senin(1), 12-06 Minggu(0)
const TODAY = "2026-12-12";
const daily: Habit = { id: "h", name: "Harian", days: [0, 1, 2, 3, 4, 5, 6], target: "x", kind: "bangun" };
const mwf: Habit = { id: "h", name: "SeninRabuJumat", days: [1, 3, 5], target: "x", kind: "bangun" };
const ci = (...dates: string[]): HabitCheckin[] => dates.map((date) => ({ habitId: "h", date, note: "", time: "07:00" }));

describe("isScheduled", () => {
  it("memakai hari dalam pekan", () => {
    expect(isScheduled(mwf, "2026-12-11")).toBe(true); // Jumat
    expect(isScheduled(mwf, "2026-12-12")).toBe(false); // Sabtu
  });
});

describe("streak", () => {
  it("menghitung hari berurutan, termasuk hari ini", () => {
    expect(streak(daily, buildCheckinSet(ci("2026-12-12", "2026-12-11", "2026-12-10")), TODAY)).toBe(3);
  });
  it("hari ini belum check-in tidak memutus streak", () => {
    expect(streak(daily, buildCheckinSet(ci("2026-12-11", "2026-12-10")), TODAY)).toBe(2);
  });
  it("hari terjadwal terlewat memutus streak", () => {
    expect(streak(daily, buildCheckinSet(ci("2026-12-12", "2026-12-10")), TODAY)).toBe(1);
  });
  it("hari tidak terjadwal dilewati, tidak memutus", () => {
    // Sen/Rab/Jum: Jum 11, Rab 9, Sen 7 semua check-in; Sabtu 12 libur → 3
    expect(streak(mwf, buildCheckinSet(ci("2026-12-11", "2026-12-09", "2026-12-07")), TODAY)).toBe(3);
  });
  it("check-in pada hari libur tidak menambah streak", () => {
    expect(streak(mwf, buildCheckinSet(ci("2026-12-12", "2026-12-11")), TODAY)).toBe(1);
  });
  it("tanpa check-in = 0", () => expect(streak(daily, buildCheckinSet([]), TODAY)).toBe(0));
});

describe("adherence", () => {
  it("check-in ÷ hari terjadwal (harian, 7 hari)", () => {
    const a = adherence(daily, buildCheckinSet(ci("2026-12-12", "2026-12-11", "2026-12-09")), 7, TODAY);
    expect(a).toEqual({ scheduled: 7, done: 3, pct: 43 });
  });
  it("hanya menghitung hari terjadwal", () => {
    // 7 hari terakhir (6–12 Des) → Sen 7, Rab 9, Jum 11 terjadwal
    const a = adherence(mwf, buildCheckinSet(ci("2026-12-11", "2026-12-09")), 7, TODAY);
    expect(a).toEqual({ scheduled: 3, done: 2, pct: 67 });
  });
  it("tanpa hari terjadwal → 0%", () => {
    expect(adherence({ ...daily, days: [] }, buildCheckinSet([]), 7, TODAY).pct).toBe(0);
  });
  it("rentang tidak menghitung tanggal setelah hari ini", () => {
    const a = adherenceInRange(daily, buildCheckinSet(ci("2026-12-12")), ["2026-12-11", "2026-12-20"], TODAY);
    expect(a).toEqual({ scheduled: 2, done: 1, pct: 50 });
  });
});
