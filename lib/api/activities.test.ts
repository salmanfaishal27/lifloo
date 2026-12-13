/** API v1 Activities (tugas, subtugas, inbox, bayar/batalkan tagihan) + validasi pengaturan Top 3/links/focus: 401, origin, 400, idempotensi, no-store. */
import { describe, expect, it } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase, FAKE_USER } from "../testing/fake-supabase";
import { handleApi, type ApiContext } from "./router";

const TODAY = "2026-12-13";
function setup(opts?: Parameters<typeof createFakeSupabase>[0]) {
  const fake = createFakeSupabase({ today: TODAY, ...opts });
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => TODAY });
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client, { today: () => TODAY }), activities: createSupabaseActivities(fake.client, { today: () => TODAY }) };
  let authed: ApiContext | null = ctx;
  const SAME = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SAME) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`, {
      method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), { getContext: async () => authed });
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null };
  };
  return { fake, call, signOut: () => { authed = null; } };
}
const OP = "eeeeeeee-0000-4000-8000-000000000001";
const OP2 = "eeeeeeee-0000-4000-8000-000000000002";
const GONE = "00000000-0000-4000-8000-0000000fffff";

describe("API v1 activities: authentication and origin", () => {
  it("no session -> 401 on every endpoint, nothing read or written", async () => {
    const s = setup();
    s.signOut();
    for (const [m, p, body] of [
      ["GET", "/activities/snapshot", undefined], ["POST", "/tasks", { title: "x" }], ["PATCH", `/tasks/${GONE}`, { title: "x" }], ["DELETE", `/tasks/${GONE}`, undefined],
      ["POST", `/tasks/${GONE}/complete`, {}], ["POST", `/tasks/${GONE}/subtasks`, { title: "x" }], ["PATCH", `/subtasks/${GONE}`, { done: true }],
      ["POST", `/subtasks/${GONE}/move`, { dir: "up" }], ["DELETE", `/subtasks/${GONE}`, undefined],
      ["POST", "/inbox", { title: "x" }], ["PATCH", `/inbox/${GONE}`, { done: true }], ["DELETE", `/inbox/${GONE}`, undefined], ["POST", `/inbox/${GONE}/process`, {}],
      ["POST", `/bills/${GONE}/pay`, { accountId: GONE }], ["POST", `/bills/${GONE}/unpay`, {}], ["GET", "/bills/reminders", undefined],
    ] as const) {
      const r = await s.call(m, p, body);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.json.error.code).toBe("unauthenticated");
    }
    expect(s.fake.calls).toEqual([]);
  });

  it("cross-site / missing-origin writes are rejected (403) before any data access; GET works; every response is no-store", async () => {
    const s = setup();
    const evil = await s.call("POST", "/tasks", { title: "x" }, { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" });
    expect(evil.status).toBe(403);
    expect((await s.call("POST", "/tasks", { title: "x" }, {})).status).toBe(403);
    expect(s.fake.calls).toEqual([]);
    const ok = await s.call("GET", "/activities/snapshot");
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get("cache-control")).toMatch(/no-store/);
    expect(ok.json.data).toEqual({ tasks: [], inbox: [], available: true });
    expect((await s.call("POST", "/tasks", { title: "x" })).res.headers.get("cache-control")).toMatch(/no-store/);
  });
});

describe("API v1 activities: validation (400, no write)", () => {
  it("rejects unknown fields, bad types, bad enums, bad dates, bad repeat rules, oversize and too many subtasks", async () => {
    const s = setup();
    const bad: unknown[] = [
      {}, { title: "" }, { title: "   " }, { title: "x".repeat(201) }, { title: "x", owner_id: FAKE_USER }, { title: "x", status: "Finished" }, { title: "x", priority: "urgent" },
      { title: "x", dueDate: "2026-02-30" }, { title: "x", dueDate: "13/12/2026" }, { title: "x", description: "x".repeat(4001) }, { title: "x", area: "x".repeat(61) },
      { title: "x", goalId: "nope" }, { title: "x", opId: "nope" }, { title: "x", recur: { freq: "hourly", interval: 1 } }, { title: "x", recur: { freq: "daily", interval: 0 } },
      { title: "x", recur: { freq: "daily", interval: 366 } }, { title: "x", recur: { freq: "weekly", interval: 1, days: [7] } }, { title: "x", recur: { freq: "daily", interval: 1, extra: 1 } },
      { title: "x", subtasks: Array.from({ length: 51 }, (_, i) => ({ title: `s${i}` })) }, { title: "x", subtasks: [{ title: "" }] }, { title: 5 }, [],
    ];
    for (const b of bad) {
      const r = await s.call("POST", "/tasks", b);
      expect(r.status, JSON.stringify(b).slice(0, 80)).toBe(400);
      expect(r.json.error.code).toBe("invalid_input");
    }
    expect(s.fake.tbl("tasks")).toHaveLength(0);
    // cross-field rules live in the adapter/database and answer 422
    expect((await s.call("POST", "/tasks", { title: "x", recur: { freq: "daily", interval: 1 } })).status).toBe(422);
    expect((await s.call("POST", "/tasks", { title: "x", startDate: "2026-12-20", dueDate: "2026-12-10" })).status).toBe(422);
    expect((await s.call("POST", "/tasks", { title: "x", dueDate: "2026-12-20", recur: { freq: "weekly", interval: 2, days: [1] } })).status).toBe(422);
    expect(s.fake.tbl("tasks")).toHaveLength(0);
  });

  it("PATCH needs at least one field; subtask / inbox / pay bodies are strict", async () => {
    const s = setup();
    const t = (await s.call("POST", "/tasks", { title: "t" })).json.data;
    expect((await s.call("PATCH", `/tasks/${t.id}`, {})).status).toBe(400);
    expect((await s.call("PATCH", `/tasks/${t.id}`, { id: GONE })).status).toBe(400);
    expect((await s.call("POST", `/tasks/${t.id}/subtasks`, { title: "" })).status).toBe(400);
    expect((await s.call("PATCH", `/subtasks/${GONE}`, { done: "yes" })).status).toBe(400);
    expect((await s.call("POST", `/subtasks/${GONE}/move`, { dir: "sideways" })).status).toBe(400);
    expect((await s.call("POST", "/inbox", { title: "x".repeat(301) })).status).toBe(400);
    expect((await s.call("POST", `/inbox/${GONE}/process`, { priority: "urgent" })).status).toBe(400);
    expect((await s.call("POST", `/bills/${GONE}/pay`, {})).status).toBe(400);
    expect((await s.call("POST", `/bills/${GONE}/pay`, { accountId: "x" })).status).toBe(400);
    expect((await s.call("POST", `/bills/${GONE}/pay`, { accountId: GONE, paidOn: "2026-13-40" })).status).toBe(400);
    expect((await s.call("POST", `/bills/${GONE}/pay`, { accountId: GONE, amount: 1 })).status).toBe(400);
    expect((await s.call("POST", `/bills/${GONE}/unpay`, { foo: 1 })).status).toBe(400);
  });
});

describe("API v1 activities: behaviour", () => {
  it("task create is idempotent by opId; PATCH null clears goal/repeat; unknown ids answer 404; archive hides the task", async () => {
    const s = setup();
    const a = await s.call("POST", "/tasks", { title: "Once", opId: OP, dueDate: "2026-12-20", recur: { freq: "daily", interval: 1 } });
    expect(a.status).toBe(201);
    const b = await s.call("POST", "/tasks", { title: "Once", opId: OP, dueDate: "2026-12-20", recur: { freq: "daily", interval: 1 } });
    expect(b.json.data.id).toBe(a.json.data.id);
    expect(s.fake.tbl("tasks")).toHaveLength(1);
    expect((await s.call("POST", "/tasks", { title: "Other content", opId: OP })).status).toBe(409);
    const p = await s.call("PATCH", `/tasks/${a.json.data.id}`, { recur: null });
    expect(p.status).toBe(200);
    expect(p.json.data.recur).toBeUndefined();
    expect((await s.call("PATCH", `/tasks/${GONE}`, { title: "x" })).status).toBe(404);
    expect((await s.call("POST", `/tasks/${GONE}/complete`, {})).status).toBe(404);
    expect((await s.call("DELETE", `/tasks/${a.json.data.id}`)).status).toBe(200);
    expect((await s.call("GET", "/activities/snapshot")).json.data.tasks).toEqual([]);
    expect(s.fake.tbl("tasks")).toHaveLength(1);
  });

  it("complete a repeating task twice -> exactly one successor; the response says what was created", async () => {
    const s = setup();
    const t = (await s.call("POST", "/tasks", { title: "Water plants", dueDate: "2026-12-10", recur: { freq: "daily", interval: 1 } })).json.data;
    const c1 = await s.call("POST", `/tasks/${t.id}/complete`, { opId: OP });
    expect(c1.status).toBe(200);
    expect(c1.json.data.next).toMatchObject({ dueDate: "2026-12-14", status: "Not started" });
    const c2 = await s.call("POST", `/tasks/${t.id}/complete`, { opId: OP2 });
    expect(c2.json.data.next.id).toBe(c1.json.data.next.id);
    expect(s.fake.tbl("tasks")).toHaveLength(2);
  });

  it("subtasks: add / rename / check / move / remove over HTTP", async () => {
    const s = setup();
    const t = (await s.call("POST", "/tasks", { title: "t" })).json.data;
    const a = (await s.call("POST", `/tasks/${t.id}/subtasks`, { title: "a" })).json.data;
    const b = (await s.call("POST", `/tasks/${t.id}/subtasks`, { title: "b", opId: OP })).json.data;
    expect((await s.call("POST", `/tasks/${t.id}/subtasks`, { title: "b", opId: OP })).json.data.id).toBe(b.id);
    expect((await s.call("PATCH", `/subtasks/${a.id}`, { done: true, title: "A" })).json.data).toMatchObject({ done: true, title: "A" });
    expect((await s.call("POST", `/subtasks/${b.id}/move`, { dir: "up" })).status).toBe(200);
    const snap = (await s.call("GET", "/activities/snapshot")).json.data;
    expect(snap.tasks[0].subtasks.map((x: { title: string }) => x.title)).toEqual(["b", "A"]);
    expect((await s.call("DELETE", `/subtasks/${a.id}`)).status).toBe(200);
    expect((await s.call("GET", "/activities/snapshot")).json.data.tasks[0].subtasks).toHaveLength(1);
  });

  it("inbox: capture, process into one task (idempotent), reopen refused with a clear message", async () => {
    const s = setup();
    const i = (await s.call("POST", "/inbox", { title: "Call bank", opId: OP })).json.data;
    const p1 = await s.call("POST", `/inbox/${i.id}/process`, { priority: "High", dueDate: "2026-12-20", opId: OP2 });
    expect(p1.status).toBe(201);
    expect(p1.json.data).toMatchObject({ title: "Call bank", priority: "High", dueDate: "2026-12-20" });
    const p2 = await s.call("POST", `/inbox/${i.id}/process`, { opId: "eeeeeeee-0000-4000-8000-000000000003" });
    expect(p2.json.data.id).toBe(p1.json.data.id);
    expect(s.fake.tbl("tasks")).toHaveLength(1);
    const re = await s.call("PATCH", `/inbox/${i.id}`, { done: false });
    expect(re.status).toBe(422);
    expect(re.json.error.message).toMatch(/already turned into a task/);
  });

  it("pay / unpay a bill over HTTP: one transaction, replay safe, undo", async () => {
    const s = setup();
    const cat = (await s.call("POST", "/categories", { name: "Utilities", kind: "expense", subcategories: [], essential: true, fixed: true, debt: false })).json.data;
    expect(cat.name).toBe("Utilities");
    const acc = (await s.call("POST", "/accounts", { name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 })).json.data;
    const bill = (await s.call("POST", "/bills", { name: "Internet", amount: 385000, dueDate: "2026-12-03", frequency: "Monthly", paid: false, category: "Utilities" })).json.data;
    const p = await s.call("POST", `/bills/${bill.id}/pay`, { accountId: acc.id, paidOn: "2026-12-04", opId: OP });
    expect(p.status).toBe(200);
    expect(p.json.data).toMatchObject({ billId: bill.id, transactionId: OP, created: true });
    const again = await s.call("POST", `/bills/${bill.id}/pay`, { accountId: acc.id, paidOn: "2026-12-04", opId: OP });
    expect(again.json.data).toMatchObject({ created: false, transactionId: OP });
    expect(s.fake.tbl("transactions").filter((t) => !t.archived_at)).toHaveLength(1);
    expect((await s.call("POST", `/bills/${bill.id}/pay`, { accountId: acc.id, opId: OP2 })).status).toBe(409);
    const rem = await s.call("GET", "/bills/reminders");
    expect(rem.json.data.map((r: { name: string; state: string }) => [r.name, r.state])).toEqual([["Internet", "upcoming"]]);
    const u = await s.call("POST", `/bills/${bill.id}/unpay`, { opId: OP2 });
    expect(u.json.data).toMatchObject({ undone: true, nextBillArchived: true, transactionId: OP });
    expect(s.fake.tbl("transactions").filter((t) => !t.archived_at)).toHaveLength(0);
    expect((await s.call("POST", `/bills/${bill.id}/unpay`, { opId: OP2 })).json.data.undone).toBe(false);
    expect((await s.call("POST", `/bills/${GONE}/pay`, { accountId: acc.id })).status).toBe(422);
  });

  it("tables not set up: snapshot answers 200 with available:false; writes answer 501 with the honest message", async () => {
    const s = setup({ missingTables: ["tasks", "task_subtasks", "inbox_items"] });
    const snap = await s.call("GET", "/activities/snapshot");
    expect(snap.status).toBe(200);
    expect(snap.json.data).toEqual({ tasks: [], inbox: [], available: false });
    const w = await s.call("POST", "/tasks", { title: "x" });
    expect(w.status).toBe(501);
    expect(w.json.error.message).toBe("Activities database is not set up yet. Nothing was saved.");
    expect((await s.call("POST", "/inbox", { title: "x" })).status).toBe(501);
  });
});

describe("API v1 settings: Top 3, links and focus are validated for shape and size", () => {
  it("accepts valid values, round-trips them and rejects everything else", async () => {
    const s = setup();
    const ok = await s.call("PATCH", "/settings", { top3: { day: [["d1", "Ship"]], week: [["w1", "Plan"], ["w2", "Read"]] }, links: [["Supabase", "https://supabase.com"]], focusRefs: ["d1"] });
    expect(ok.status).toBe(200);
    expect(ok.json.data.top3).toEqual({ day: [["d1", "Ship"]], week: [["w1", "Plan"], ["w2", "Read"]] });
    expect(ok.json.data.links).toEqual([["Supabase", "https://supabase.com"]]);
    expect(ok.json.data.focusRefs).toEqual(["d1"]);
    const day4 = [["a", "1"], ["b", "2"], ["c", "3"], ["d", "4"]];
    for (const bad of [
      { top3: { day: day4, week: [] } }, { top3: { day: [], week: [] , extra: 1 } }, { top3: { day: [["a", "x".repeat(201)]], week: [] } }, { top3: { day: [["a", "1"]], week: [["a", "2"]] } },
      { top3: { day: [[1, "x"]], week: [] } }, { top3: "no" }, { top3: { day: "x", week: [] } },
      { links: [["x", "javascript:alert(1)"]] }, { links: [["x", "data:text/html,hi"]] }, { links: [["x", "not a url"]] }, { links: [["", "https://a.test"]] },
      { links: [["x", `https://a.test/${"p".repeat(500)}`]] }, { links: Array.from({ length: 21 }, (_, i) => [`n${i}`, "https://a.test"]) },
      { focusRefs: Array.from({ length: 11 }, (_, i) => `f${i}`) }, { focusRefs: ["a", "a"] }, { focusRefs: [""] }, { focusRefs: "x" },
    ]) {
      const r = await s.call("PATCH", "/settings", bad);
      expect(r.status, JSON.stringify(bad).slice(0, 70)).toBe(400);
    }
    const kept = await s.call("GET", "/settings");
    expect(kept.json.data.top3).toEqual({ day: [["d1", "Ship"]], week: [["w1", "Plan"], ["w2", "Read"]] });
  });

  it("corrupt stored JSON is ignored on read (defaults), never crashes the page", async () => {
    const s = setup();
    s.fake.tbl("app_settings").push(
      { id: "00000000-0000-4000-8000-0000000000e1", owner_id: FAKE_USER, key: "top3", value: { day: "oops" } },
      { id: "00000000-0000-4000-8000-0000000000e2", owner_id: FAKE_USER, key: "links", value: [["x", "javascript:alert(1)"]] },
      { id: "00000000-0000-4000-8000-0000000000e3", owner_id: FAKE_USER, key: "focusRefs", value: { a: 1 } },
    );
    const r = await s.call("GET", "/settings");
    expect(r.status).toBe(200);
    expect(r.json.data.top3).toBeUndefined();
    expect(r.json.data.links).toBeUndefined();
    expect(r.json.data.focusRefs).toBeUndefined();
  });
});
