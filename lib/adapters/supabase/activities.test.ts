/** Tes khusus adapter Supabase Activities (klien palsu): owner_id, idempotensi, arsip, jendela data, tabel hilang, RPC. */
import { describe, expect, it } from "vitest";
import { ACT_TODAY, makeActSupabase } from "../../testing/harness";
import { createFakeSupabase, FAKE_USER } from "../../testing/fake-supabase";
import { createServerRepositories, createSupabaseActivities } from "./index";
import { loadSnapshot, TASK_ACTIVE_LIMIT, TASK_DONE_LIMIT } from "../../repositories";
import { ACTIVITIES_UNAVAILABLE_MESSAGE, ConflictError, InvalidInputError, NotConnectedError } from "../../repositories/errors";

const OP = "bbbbbbbb-0000-4000-8000-000000000001";
const OP2 = "bbbbbbbb-0000-4000-8000-000000000002";
const t0 = { title: "x", description: "", status: "Not started" as const, priority: "Medium" as const, area: "", startDate: "", dueDate: "" };

describe("supabase activities adapter", () => {
  it("never sends owner_id, maps enums to snake_case and keeps dates as date strings", async () => {
    const h = makeActSupabase();
    const t = await h.repos.tasks.create({ ...t0, title: "Rent", priority: "High", status: "In progress", dueDate: "2026-12-20", recur: { freq: "weekly", interval: 1, days: [3, 1] } });
    await h.repos.tasks.addSubtask(t.id, "a");
    await h.repos.inbox.create({ title: "n", done: false });
    for (const w of h.fake!.writes) expect(JSON.stringify(w.payload)).not.toMatch(/owner_id/);
    expect(h.fake!.tbl("tasks")[0]).toMatchObject({ status: "in_progress", priority: "high", due_date: "2026-12-20", recur_freq: "weekly", recur_interval: 1, recur_days: [1, 3] });
    expect(t.recur).toEqual({ freq: "weekly", interval: 1, days: [1, 3] });
  });

  it("create is idempotent by opId (retry returns the same row; same key with other content conflicts)", async () => {
    const h = makeActSupabase();
    const a = await h.repos.tasks.create({ ...t0, title: "Once", opId: OP });
    const b = await h.repos.tasks.create({ ...t0, title: "Once", opId: OP });
    expect(b.id).toBe(a.id);
    expect(h.fake!.tbl("tasks")).toHaveLength(1);
    await expect(h.repos.tasks.create({ ...t0, title: "Different", opId: OP })).rejects.toBeInstanceOf(ConflictError);
    await expect(h.repos.tasks.create({ ...t0, opId: "nope" })).rejects.toBeInstanceOf(InvalidInputError);
    const i = await h.repos.inbox.create({ title: "n", done: false, opId: OP2 });
    expect((await h.repos.inbox.create({ title: "n", done: false, opId: OP2 })).id).toBe(i.id);
    expect(h.fake!.tbl("inbox_items")).toHaveLength(1);
  });

  it("create with subtasks inserts them once even if the create is retried", async () => {
    const h = makeActSupabase();
    const s = [{ id: "n0", title: "one", done: false }, { id: "n1", title: "two", done: false }];
    const a = await h.repos.tasks.create({ ...t0, title: "With subs", opId: OP, subtasks: s });
    await h.repos.tasks.create({ ...t0, title: "With subs", opId: OP, subtasks: s });
    expect(a.subtasks!.map((x) => x.title)).toEqual(["one", "two"]);
    expect(h.fake!.tbl("task_subtasks")).toHaveLength(2);
  });

  it("remove archives (no hard delete) for tasks, subtasks and inbox", async () => {
    const h = makeActSupabase();
    const t = await h.repos.tasks.create(t0);
    const s = await h.repos.tasks.addSubtask(t.id, "s");
    const i = await h.repos.inbox.create({ title: "n", done: false });
    await h.repos.tasks.removeSubtask(s.id); await h.repos.tasks.remove(t.id); await h.repos.inbox.remove(i.id);
    for (const tb of ["tasks", "task_subtasks", "inbox_items"]) {
      expect(h.fake!.tbl(tb)).toHaveLength(1);
      expect(h.fake!.tbl(tb)[0].archived_at).toBeTruthy();
    }
    expect(h.fake!.calls.filter((c) => c.endsWith(".delete"))).toEqual([]);
  });

  it("completing goes through the complete_task RPC (also via update status Done); the status column is not written directly", async () => {
    const h = makeActSupabase();
    const t = await h.repos.tasks.create({ ...t0, dueDate: "2026-12-10", recur: { freq: "daily", interval: 1 } });
    await h.repos.tasks.update(t.id, { status: "Done" });
    expect(h.fake!.calls).toContain("rpc.complete_task");
    expect(h.fake!.writes.filter((w) => w.table === "tasks" && w.op === "update" && JSON.stringify(w.payload).includes('"status"'))).toEqual([]);
    expect((await h.repos.tasks.list()).filter((x) => x.recurSourceId === t.id)).toHaveLength(1);
  });

  it("a task can be linked to a goal and unlinked again (goalId: undefined clears it)", async () => {
    const h = makeActSupabase();
    const goalId = "00000000-0000-4000-8000-0000000000aa";
    h.fake!.tbl("goals").push({ id: goalId, owner_id: FAKE_USER, name: "g", status: "active", method: "milestone" });
    const t = await h.repos.tasks.create({ ...t0, goalId });
    expect(t.goalId).toBe(goalId);
    expect((await h.repos.tasks.update(t.id, { goalId: undefined })).goalId).toBeUndefined();
    await expect(h.repos.tasks.create({ ...t0, goalId: "00000000-0000-4000-8000-0000000fffff" })).rejects.toBeInstanceOf(InvalidInputError);
  });

  it("snapshot window: active tasks + recent done only; row caps hold; subtasks of loaded tasks only", async () => {
    const h = makeActSupabase();
    const old = await h.repos.tasks.create({ ...t0, title: "Old done", status: "Done" });
    h.fake!.tbl("tasks").find((r) => r.id === old.id)!.completed_at = "2026-09-01T05:00:00.000Z";       // > 60 days before ACT_TODAY
    const fresh = await h.repos.tasks.create({ ...t0, title: "Fresh done", status: "Done" });
    expect(fresh.doneOn).toBe(ACT_TODAY);
    const titles = (await h.repos.tasks.list()).map((x) => x.title);
    expect(titles).toContain("Fresh done");
    expect(titles).not.toContain("Old done");
    const rows = h.fake!.tbl("tasks");
    for (let i = 0; i < TASK_ACTIVE_LIMIT + 30; i++) rows.push({ id: `00000000-0000-4000-8000-${String(900000 + i).padStart(12, "0")}`, owner_id: FAKE_USER, title: `a${i}`, status: "not_started", priority: "medium", archived_at: null, created_at: "2026-12-01T00:00:00Z" });
    for (let i = 0; i < TASK_DONE_LIMIT + 30; i++) rows.push({ id: `00000000-0000-4000-8000-${String(800000 + i).padStart(12, "0")}`, owner_id: FAKE_USER, title: `d${i}`, status: "done", priority: "medium", archived_at: null, completed_at: "2026-12-10T05:00:00.000Z", created_at: "2026-12-01T00:00:00Z" });
    const all = await h.repos.tasks.list();
    expect(all.filter((x) => x.status !== "Done")).toHaveLength(TASK_ACTIVE_LIMIT);
    expect(all.filter((x) => x.status === "Done")).toHaveLength(TASK_DONE_LIMIT);
  });

  it("missing tables (migration not applied): reads are empty and flagged, the whole snapshot still loads, writes are refused with an honest message", async () => {
    for (const code of ["PGRST205", "42P01"]) {
      const fake = createFakeSupabase({ failOn: { "tasks.select": { code, message: "relation does not exist" }, "inbox_items.select": { code, message: "relation does not exist" } } });
      const r = createServerRepositories(fake.client);
      const snap = await loadSnapshot(r);
      expect(snap.tasks).toEqual([]);
      expect(snap.inbox).toEqual([]);
      expect(snap.modules).toEqual({ activities: false });
      expect(r.tasks.available!()).toBe(false);
    }
    const fake = createFakeSupabase({ missingTables: ["tasks", "task_subtasks", "inbox_items"] });
    const r = createServerRepositories(fake.client);
    const snap = await loadSnapshot(r);
    expect(snap.modules).toEqual({ activities: false });
    await expect(r.tasks.create(t0)).rejects.toBeInstanceOf(NotConnectedError);
    await expect(r.tasks.create(t0)).rejects.toThrow(ACTIVITIES_UNAVAILABLE_MESSAGE);
    await expect(r.inbox.create({ title: "x", done: false })).rejects.toThrow(ACTIVITIES_UNAVAILABLE_MESSAGE);
    await expect(r.tasks.complete("00000000-0000-4000-8000-000000000001")).rejects.toThrow(ACTIVITIES_UNAVAILABLE_MESSAGE);
    // The rest of the app is unaffected.
    expect(snap.accounts).toEqual([]);
    expect(snap.habits).toEqual([]);
  });

  it("other database failures are NOT swallowed as 'not set up' (they surface as unavailable)", async () => {
    const fake = createFakeSupabase({ failOn: { "tasks.select": { code: "XX000", message: "boom" } } });
    const r = createSupabaseActivities(fake.client);
    await expect(r.tasks.list()).rejects.toThrow(/unavailable/i);
  });

  it("table available again after the migration is applied (flag recovers)", async () => {
    const fake = createFakeSupabase({ missingTables: ["tasks"] });
    const r = createSupabaseActivities(fake.client);
    await r.tasks.list();
    expect(r.tasks.available!()).toBe(false);
    const fake2 = createFakeSupabase();
    const r2 = createSupabaseActivities(fake2.client);
    await r2.tasks.list();
    expect(r2.tasks.available!()).toBe(true);
  });

  it("pay_bill/unpay_bill missing in the database -> honest 'not set up' error, nothing is claimed as paid", async () => {
    const h = makeActSupabase({ missingTables: ["__bill_rpc"] });
    await expect(h.repos.bills.pay("00000000-0000-4000-8000-000000000001", { accountId: "00000000-0000-4000-8000-000000000002" })).rejects.toThrow(/not set up/i);
    await expect(h.repos.bills.unpay("00000000-0000-4000-8000-000000000001")).rejects.toThrow(/not set up/i);
  });

  it("v_bill_reminders missing -> empty list, not an error", async () => {
    const h = makeActSupabase({ failOn: { "v_bill_reminders.select": { code: "PGRST205", message: "no view" } } });
    expect(await h.repos.bills.reminders()).toEqual([]);
  });

  it("pay validates its input before calling the database", async () => {
    const h = makeActSupabase();
    await expect(h.repos.bills.pay("nope", { accountId: "x" })).rejects.toThrow();
    await expect(h.repos.bills.pay("00000000-0000-4000-8000-000000000001", { accountId: "x" })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.bills.pay("00000000-0000-4000-8000-000000000001", { accountId: "00000000-0000-4000-8000-000000000002", paidOn: "2099-01-01" })).rejects.toBeInstanceOf(InvalidInputError);
    expect(h.fake!.calls).not.toContain("rpc.pay_bill");
  });
});
