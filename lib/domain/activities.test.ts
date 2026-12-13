/** Logika murni Activities: tanggal berulang (cermin SQL), pengingat, label, validasi pengaturan Workspace. */
import { describe, expect, it } from "vitest";
import { billNextDue, deriveReminders, recurLabel, taskNextDue } from "./tasks";
import { readFocusRefs, readLinks, readTop3, validateFocusRefs, validateLinks, validateTop3 } from "./workspace-settings";
import type { Bill, Task } from "./types";
import { parentsFirst } from "../jobs/restore/restore";
import { TABLES, FOREIGN_KEYS, pkOf } from "../jobs/tables";

describe("taskNextDue (mirrors public.task_next_due; the SQL itself is tested in supabase/tests)", () => {
  it("daily/weekly/monthly steps from the OLD due date", () => {
    expect(taskNextDue({ freq: "daily", interval: 1 }, "2026-12-10", "2026-12-10")).toBe("2026-12-11");
    expect(taskNextDue({ freq: "daily", interval: 3 }, "2026-12-10", "2026-12-10")).toBe("2026-12-13");
    expect(taskNextDue({ freq: "weekly", interval: 2 }, "2026-12-10", "2026-12-10")).toBe("2026-12-24");
    expect(taskNextDue({ freq: "monthly", interval: 1 }, "2026-12-10", "2026-12-10")).toBe("2027-01-10");
  });
  it("overdue completion jumps to AFTER the completion day (no pile-up), still on the series grid", () => {
    expect(taskNextDue({ freq: "daily", interval: 1 }, "2026-12-10", "2026-12-13")).toBe("2026-12-14");
    expect(taskNextDue({ freq: "weekly", interval: 1 }, "2026-12-01", "2026-12-13")).toBe("2026-12-15");
    expect(taskNextDue({ freq: "monthly", interval: 1 }, "2026-09-05", "2026-12-13")).toBe("2027-01-05");
  });
  it("month-end is clamped like Postgres (31 Jan -> 28 Feb)", () => {
    expect(taskNextDue({ freq: "monthly", interval: 1 }, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(taskNextDue({ freq: "monthly", interval: 1 }, "2028-01-31", "2028-01-31")).toBe("2028-02-29");
  });
  it("specific weekdays: next selected day after max(due, completion day)", () => {
    const r = { freq: "weekly" as const, interval: 1, days: [1, 3] };      // Mon, Wed
    expect(taskNextDue(r, "2026-12-14", "2026-12-14")).toBe("2026-12-16");   // Mon -> Wed
    expect(taskNextDue(r, "2026-12-16", "2026-12-16")).toBe("2026-12-21");   // Wed -> next Mon
    expect(taskNextDue(r, "2026-12-07", "2026-12-17")).toBe("2026-12-21");   // late: after the completion day
  });
});

describe("billNextDue (mirrors public.bill_next_due)", () => {
  it("one step from the old due date; one-time has none", () => {
    expect(billNextDue("Monthly", "2026-12-03")).toBe("2027-01-03");
    expect(billNextDue("Quarterly", "2026-12-03")).toBe("2027-03-03");
    expect(billNextDue("Yearly", "2026-12-03")).toBe("2027-12-03");
    expect(billNextDue("Monthly", "2026-01-31")).toBe("2026-02-28");
    expect(billNextDue("One-time", "2026-12-03")).toBeNull();
  });
});

describe("recurLabel", () => {
  it("is readable", () => {
    expect(recurLabel(undefined)).toBe("Does not repeat");
    expect(recurLabel({ freq: "daily", interval: 1 })).toBe("Daily");
    expect(recurLabel({ freq: "weekly", interval: 2 })).toBe("Every 2 weeks");
    expect(recurLabel({ freq: "weekly", interval: 1, days: [3, 1], until: "2027-01-01" })).toBe("Weekly on Mon, Wed until 2027-01-01");
  });
});

const T = (o: Partial<Task>): Task => ({ id: "t", title: "t", description: "", status: "Not started", priority: "Medium", area: "", startDate: "", dueDate: "", ...o });
const B = (o: Partial<Bill>): Bill => ({ id: "b", name: "b", amount: 1, dueDate: "2026-12-20", frequency: "One-time", paid: false, ...o });
describe("deriveReminders: real tasks and bills only", () => {
  it("empty data -> no reminders (no sample items)", () => expect(deriveReminders([], [], "2026-12-13")).toEqual([]));
  it("overdue + due-today tasks, unpaid bills within 7 days; done/paid/far items are ignored; sorted by urgency", () => {
    const r = deriveReminders(
      [T({ id: "1", title: "Late", dueDate: "2026-12-10" }), T({ id: "2", title: "Today", dueDate: "2026-12-13" }), T({ id: "3", title: "Later", dueDate: "2026-12-14" }),
        T({ id: "4", title: "Done", dueDate: "2026-12-01", status: "Done" }), T({ id: "5", title: "No date" })],
      [B({ id: "a", name: "Overdue bill", dueDate: "2026-12-12" }), B({ id: "b", name: "Soon", dueDate: "2026-12-20" }), B({ id: "c", name: "Far", dueDate: "2026-12-21" }), B({ id: "d", name: "Paid", dueDate: "2026-12-01", paid: true, paidOn: "2026-12-02" })],
      "2026-12-13");
    expect(r.map((x) => [x.key, x.state])).toEqual([["task:1", "overdue"], ["bill:a", "overdue"], ["task:2", "today"], ["bill:b", "soon"]]);
    expect(r[1]).toMatchObject({ days: -1, amount: 1 });
  });
});

describe("Workspace settings JSON validation (the table has no JSON constraints)", () => {
  it("top3", () => {
    expect(validateTop3({ day: [["a", "x"]], week: [] }).ok).toBe(true);
    expect(validateTop3({ day: [["a", ""]], week: [] }).ok).toBe(true);                 // empty text is allowed (a slot being edited)
    for (const bad of [null, [], { day: [] }, { day: [], week: [], z: 1 }, { day: [["a", "x"], ["b", "x"], ["c", "x"], ["d", "x"]], week: [] }, { day: [["a", "x"]], week: [["a", "y"]] }, { day: [["", "x"]], week: [] }, { day: [["a", "x".repeat(201)]], week: [] }, { day: [["a"]], week: [] }])
      expect(validateTop3(bad).ok, JSON.stringify(bad)).toBe(false);
    expect(readTop3({ day: "bad" })).toBeUndefined();
  });
  it("links accept only http(s) and bounded sizes", () => {
    expect(validateLinks([["A", "https://a.test/x?y=1"], ["B", "http://b.test"]]).ok).toBe(true);
    for (const bad of [[["A", "javascript:alert(1)"]], [["A", "ftp://a.test"]], [["A", "//a.test"]], [["A", "a.test"]], [["", "https://a.test"]], [["x".repeat(81), "https://a.test"]], "x"])
      expect(validateLinks(bad).ok, JSON.stringify(bad)).toBe(false);
    expect(validateLinks(Array.from({ length: 21 }, (_, i) => [`n${i}`, "https://a.test"])).ok).toBe(false);
    expect(readLinks([["A", "javascript:1"]])).toBeUndefined();
  });
  it("focus refs", () => {
    expect(validateFocusRefs(["a", "b"]).ok).toBe(true);
    for (const bad of [["a", "a"], [""], "x", Array.from({ length: 11 }, (_, i) => `f${i}`), [1]]) expect(validateFocusRefs(bad).ok).toBe(false);
    expect(readFocusRefs({})).toBeUndefined();
  });
});

describe("backup table list includes the new tables in FK order", () => {
  it("tasks, task_subtasks, inbox_items and profiles are backed up; parents come before children; profiles pages by owner_id", () => {
    for (const t of ["tasks", "task_subtasks", "inbox_items", "profiles"] as const) expect(TABLES).toContain(t);
    for (const [child, , parent] of FOREIGN_KEYS) if (child !== parent) expect(TABLES.indexOf(parent), `${parent} before ${child}`).toBeLessThan(TABLES.indexOf(child));
    expect(pkOf("profiles")).toBe("owner_id");
    expect(pkOf("tasks")).toBe("id");
    expect(FOREIGN_KEYS.filter(([c]) => c === "tasks" || c === "task_subtasks" || c === "inbox_items").length).toBe(4);
  });
  it("restore orders a repeat chain parents-first even when child ids sort first", () => {
    const rows = [{ id: "a", recur_source_id: "b" }, { id: "b", recur_source_id: "c" }, { id: "c", recur_source_id: null }, { id: "d", recur_source_id: "zzz-missing" }];
    expect(parentsFirst(rows, "recur_source_id").map((r) => r.id)).toEqual(["c", "d", "b", "a"]);
  });
});

import { buildRecurrence, completionMessage, parseSubtaskLines, recurToForm, subtaskProgress } from "./task-form";
describe("task form logic", () => {
  it("buildRecurrence: none, valid rules and per-field errors", () => {
    const f = { rep: "none", every: "1", days: [], until: "" };
    expect(buildRecurrence(f, "")).toEqual({ ok: true, recur: undefined });
    expect(buildRecurrence({ ...f, rep: "daily", every: "2" }, "2026-12-20")).toEqual({ ok: true, recur: { freq: "daily", interval: 2 } });
    expect(buildRecurrence({ ...f, rep: "weekly", days: ["3", "1", "3"], until: "2027-01-01" }, "2026-12-20")).toEqual({ ok: true, recur: { freq: "weekly", interval: 1, days: [1, 3], until: "2027-01-01" } });
    expect(buildRecurrence({ ...f, rep: "weekly", every: "2", days: ["1"] }, "2026-12-20")).toEqual({ ok: true, recur: { freq: "weekly", interval: 2 } });   // weekdays only for every-week
    expect(buildRecurrence({ ...f, rep: "daily" }, "")).toEqual({ ok: false, errors: { due: "A repeating task needs a deadline." } });
    expect(buildRecurrence({ ...f, rep: "daily", every: "0" }, "2026-12-20")).toMatchObject({ ok: false, errors: { every: expect.any(String) } });
    expect(buildRecurrence({ ...f, rep: "daily", every: "1.5" }, "2026-12-20").ok).toBe(false);
    expect(buildRecurrence({ ...f, rep: "daily", until: "2026-12-01" }, "2026-12-20")).toMatchObject({ ok: false, errors: { until: expect.any(String) } });
    expect(buildRecurrence({ ...f, rep: "hourly" }, "2026-12-20").ok).toBe(false);
  });
  it("recurToForm round-trips", () => {
    expect(recurToForm(undefined)).toEqual({ rep: "none", every: "1", days: [], until: "" });
    const r = { freq: "weekly" as const, interval: 1, days: [1, 3], until: "2027-01-01" };
    expect(buildRecurrence(recurToForm(r), "2026-12-20")).toEqual({ ok: true, recur: r });
  });
  it("parseSubtaskLines trims, drops blanks and enforces limits", () => {
    expect(parseSubtaskLines("  a \n\n b\r\n c ")).toEqual({ ok: true, titles: ["a", "b", "c"] });
    expect(parseSubtaskLines("")).toEqual({ ok: true, titles: [] });
    expect(parseSubtaskLines(Array.from({ length: 51 }, (_, i) => `s${i}`).join("\n")).ok).toBe(false);
    expect(parseSubtaskLines("x".repeat(201)).ok).toBe(false);
  });
  it("completionMessage mentions the successor, the end of a series, or nothing extra", () => {
    const t = T({ id: "1", title: "Water" });
    expect(completionMessage(t, null, (d) => d)).toBe("Task completed: Water");
    expect(completionMessage(T({ title: "Water", recur: { freq: "daily", interval: 1 } }), T({ dueDate: "2026-12-14" }), (d) => `D:${d}`)).toBe("Task completed: Water. Next repeat created for D:2026-12-14.");
    expect(completionMessage(T({ title: "Water", recur: { freq: "daily", interval: 1, until: "2026-12-13" } }), null, (d) => d)).toMatch(/last repeat/);
  });
  it("subtaskProgress", () => {
    expect(subtaskProgress(T({}))).toEqual({ done: 0, total: 0 });
    expect(subtaskProgress(T({ subtasks: [{ id: "a", title: "a", done: true }, { id: "b", title: "b", done: false }] }))).toEqual({ done: 1, total: 2 });
  });
});
