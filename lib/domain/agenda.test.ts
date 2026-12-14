import { describe, expect, it } from "vitest";
import {
  agendaWindow, compareAgenda, dayEntries, dayHasEntries, isAgendaTime, monthGrid, monthSpan, shiftMonth, timeFromDb,
} from "./agenda";
import type { AgendaItem, Bill, Task } from "./types";

const ag = (id: string, date: string, time: string, title = id, done = false): AgendaItem => ({ id, date, time, title, done });

describe("agendaWindow", () => {
  it("is today -31 .. +92 days, across month/year boundaries", () => {
    expect(agendaWindow("2026-12-14")).toEqual({ from: "2026-11-13", to: "2027-03-16" });
    expect(agendaWindow("2028-03-01")).toEqual({ from: "2028-01-30", to: "2028-06-01" });
  });
});

describe("times", () => {
  it("accepts HH:MM only; 00:00 is a real time", () => {
    for (const ok of ["00:00", "09:05", "23:59"]) expect(isAgendaTime(ok)).toBe(true);
    for (const bad of ["", "24:00", "9:05", "09:60", "09:05:00", null, 900]) expect(isAgendaTime(bad)).toBe(false);
  });
  it("maps DB time to HH:MM and null/garbage to empty", () => {
    expect(timeFromDb("09:30:00")).toBe("09:30");
    expect(timeFromDb("00:00:00")).toBe("00:00");
    expect(timeFromDb(null)).toBe("");
    expect(timeFromDb("nope")).toBe("");
  });
});

describe("compareAgenda", () => {
  it("sorts by date, then time with no-time last, then id", () => {
    const l = [ag("c", "2026-12-15", ""), ag("b", "2026-12-14", "10:00"), ag("a", "2026-12-14", "00:00"), ag("d", "2026-12-14", ""), ag("e", "2026-12-14", "10:00")];
    expect(l.sort(compareAgenda).map((x) => x.id)).toEqual(["a", "b", "e", "d", "c"]);
  });
});

describe("monthGrid", () => {
  it("starts on Monday and has whole weeks", () => {
    const g = monthGrid("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(g[0][0].date).toBe("2026-11-30");
    expect(g[0][0].inMonth).toBe(false);
    expect(g[0][1]).toEqual({ date: "2026-12-01", day: 1, inMonth: true });
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g[g.length - 1][6].date).toBe("2027-01-03");
  });
  it.each([
    ["2026-02", 28, 4],
    ["2028-02", 29, 5],
    ["2026-04", 30, 5],
    ["2026-12", 31, 5],
  ])("%s has exactly %i in-month days", (m, days) => {
    const inMonth = monthGrid(m).flat().filter((c) => c.inMonth);
    expect(inMonth).toHaveLength(days);
    expect(inMonth[0].day).toBe(1);
    expect(inMonth[inMonth.length - 1].day).toBe(days);
  });
  it("February 2027 (starts Monday, 28 days) is exactly four weeks", () => {
    expect(monthGrid("2027-02")).toHaveLength(4);
  });
  it("a 31-day month starting Sunday needs six weeks", () => {
    expect(monthGrid("2026-03")).toHaveLength(6); // 1 Mar 2026 = Sunday
  });
  it("monthSpan covers first and last grid cell", () => {
    expect(monthSpan("2026-12")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
  });
  it("shiftMonth wraps years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-03", -14)).toBe("2025-01");
  });
});

describe("dayEntries", () => {
  const tasks = [
    { id: "t1", title: "Open task", dueDate: "2026-12-14", status: "Not started", priority: "High" },
    { id: "t2", title: "Done task", dueDate: "2026-12-14", status: "Done", priority: "Low" },
  ] as unknown as Task[];
  const bills = [
    { id: "b1", name: "Rent", dueDate: "2026-12-14", paid: false },
    { id: "b2", name: "Paid bill", dueDate: "2026-12-14", paid: true },
  ] as unknown as Bill[];
  const agenda = [ag("a2", "2026-12-14", ""), ag("a1", "2026-12-14", "08:00"), ag("x", "2026-12-15", "08:00")];
  it("merges agenda (timed first), open tasks and unpaid bills for the day", () => {
    const e = dayEntries("2026-12-14", { agenda, tasks, bills });
    expect(e.map((x) => `${x.kind}:${x.id}`)).toEqual(["agenda:a1", "agenda:a2", "task:t1", "bill:b1"]);
  });
  it("dayHasEntries ignores done tasks and paid bills", () => {
    expect(dayHasEntries("2026-12-14", { agenda: [], tasks: [tasks[1]], bills: [bills[1]] })).toBe(false);
    expect(dayHasEntries("2026-12-14", { agenda: [], tasks: [tasks[0]], bills: [] })).toBe(true);
  });
});
