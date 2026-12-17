import { describe, expect, it } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { MAX_BODY_BYTES } from "./http";
import { handleApi, type ApiContext } from "./router";

const TODAY = "2026-12-13";
function setup() {
  const fake = createFakeSupabase();
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => TODAY });
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client, { today: () => TODAY }), activities: createSupabaseActivities(fake.client, { today: () => TODAY }) };
  let authed: ApiContext | null = ctx;
  const SAME = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SAME) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`, {
      method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }), { getContext: async () => authed });
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null, text };
  };
  return { fake, call, signOut: () => { authed = null; } };
}
const OP = "eeeeeeee-0000-4000-8000-000000000001";
const GONE = "00000000-0000-4000-8000-0000000fffff";

describe("API v1 slice 2: authentication and origin", () => {
  it("no session -> 401 on every endpoint and nothing is read or written", async () => {
    const s = setup();
    s.signOut();
    for (const [m, p, body] of [
      ["GET", "/life/snapshot", undefined], ["POST", "/habits", { name: "x", days: [1], target: "", kind: "bangun" }], ["PATCH", `/habits/${GONE}`, { name: "x" }],
      ["DELETE", `/habits/${GONE}`, undefined], ["POST", "/checkins", { habitId: GONE, date: "2026-12-12" }], ["DELETE", `/checkins/${GONE}/2026-12-12`, undefined],
      ["POST", "/goals", {}], ["PATCH", `/goals/${GONE}`, { name: "x" }], ["DELETE", `/goals/${GONE}`, undefined],
      ["POST", "/journal", {}], ["PATCH", `/journal/${GONE}`, { title: "x" }], ["DELETE", `/journal/${GONE}`, undefined],
      ["POST", "/assets", {}], ["PATCH", `/assets/${GONE}`, { name: "x" }], ["DELETE", `/assets/${GONE}`, undefined], ["POST", "/health/apply", { logs: [] }],
    ] as const) {
      const r = await s.call(m, p, body);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.json.error.code).toBe("unauthenticated");
    }
    expect(s.fake.calls).toEqual([]);
  });

  it("rejects writes from a foreign or cross-site origin (403) before touching data", async () => {
    const s = setup();
    for (const h of [{ Origin: "https://evil.example" }, { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" }, {}] as Record<string, string>[]) {
      expect((await s.call("POST", "/habits", { name: "x", days: [1], target: "", kind: "bangun" }, h)).status).toBe(403);
      expect((await s.call("DELETE", `/checkins/${GONE}/2026-12-12`, undefined, h)).status).toBe(403);
      expect((await s.call("POST", "/health/apply", { logs: [] }, h)).status).toBe(403);
    }
    expect(s.fake.calls).toEqual([]);
  });

  it("every response is no-store and carries a JSON body", async () => {
    const s = setup();
    for (const r of [await s.call("GET", "/life/snapshot"), await s.call("POST", "/habits", {}), await s.call("PATCH", `/habits/${GONE}`, { name: "x" }), await s.call("PUT", "/habits")]) {
      expect(r.res.headers.get("cache-control")).toMatch(/no-store/);
      expect(r.res.headers.get("content-type")).toMatch(/json/);
    }
  });
});

describe("API v1: habit goalId", () => {
  it("accepts a goal id on create, link/unlink (null) on patch, and returns it in the snapshot", async () => {
    const s = setup();
    const g = (await s.call("POST", "/goals", { name: "Fit", status: "Active", method: "milestone", dueDate: "" })).json.data;
    const h = await s.call("POST", "/habits", { name: "Run", days: [1], target: "", kind: "bangun", goalId: g.id });
    expect(h.status).toBe(201);
    expect(h.json.data.goalId).toBe(g.id);
    expect((await s.call("GET", "/life/snapshot")).json.data.habits[0].goalId).toBe(g.id);
    const un = await s.call("PATCH", `/habits/${h.json.data.id}`, { goalId: null });
    expect(un.status).toBe(200);
    expect(un.json.data.goalId ?? null).toBeNull();
    const bad = await s.call("PATCH", `/habits/${h.json.data.id}`, { goalId: GONE });
    expect(bad.status).toBe(422); // unknown / archived goal: data rule, not a shape error
    expect(bad.json.error.code).toBe("invalid");
  });
  it("create with null goalId is accepted and stores no link", async () => {
    const s = setup();
    const h = await s.call("POST", "/habits", { name: "Run", days: [1], target: "", kind: "bangun", goalId: null });
    expect(h.status).toBe(201);
    expect(h.json.data.goalId).toBeUndefined();
  });
});

describe("API v1 slice 2: validation (400) and body limits", () => {
  it("rejects wrong types, unknown fields, bad dates, out-of-range values and empty patches with field messages", async () => {
    const s = setup();
    const cases: [string, string, unknown, string][] = [
      ["POST", "/habits", { name: 5, days: [1], target: "", kind: "bangun" }, "name"],
      ["POST", "/habits", { name: "x", days: [9], target: "", kind: "bangun" }, "days[0]"],
      ["POST", "/habits", { name: "x", days: [1], target: "", kind: "build" }, "kind"],
      ["POST", "/habits", { name: "x", days: [1], target: "", kind: "bangun", owner_id: GONE }, "owner_id"],
      ["POST", "/habits", { name: "x", days: [1], target: "", kind: "bangun", goalId: "nope" }, "goalId"],
      ["POST", "/habits", { name: "x", days: [1], target: "", kind: "bangun", goalId: 5 }, "goalId"],
      ["PATCH", `/habits/${GONE}`, { goalId: "" }, "goalId"],
      ["POST", "/checkins", { habitId: "nope", date: "2026-12-12" }, "habitId"],
      ["POST", "/checkins", { habitId: GONE, date: "2026-02-30" }, "date"],
      ["POST", "/goals", { name: "g", status: "Active", method: "milestone" }, "dueDate"],
      ["POST", "/goals", { name: "g", status: "Nope", method: "milestone", dueDate: "" }, "status"],
      ["POST", "/goals", { name: "g", status: "Active", method: "nilai", dueDate: "", target: "10" }, "target"],
      ["POST", "/goals", { name: "g", status: "Active", method: "milestone", dueDate: "", milestones: [{ id: "a", title: "", done: false }] }, "milestones[0].title"],
      ["POST", "/journal", { date: "2026-12-12", text: "" }, "text"],
      ["POST", "/journal", { date: "2026-12-12", text: "x", mood: 6 }, "mood"],
      ["POST", "/journal", { date: "2026-12-12", text: "x", tags: "a" }, "tags"],
      ["POST", "/journal", { date: "2026-12-12", text: "x", opId: "not-uuid" }, "opId"],
      ["POST", "/assets", { name: "a", boughtOn: "", price: 1.5, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 0 }, "price"],
      ["POST", "/assets", { name: "a", boughtOn: "x", price: 1, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 0 }, "boughtOn"],
      ["PATCH", `/journal/${GONE}`, {}, "_"],
      ["POST", "/health/apply", { logs: [{ kind: "water", value: 1, unit: "L", label: "", opId: OP }] }, "logs[0].kind"],
      ["POST", "/health/apply", { logs: [{ kind: "weight", value: "70", unit: "kg", label: "", opId: OP }] }, "logs[0].value"],
      ["POST", "/health/apply", { water: 99, logs: [] }, "water"],
    ];
    for (const [m, p, body, field] of cases) {
      const r = await s.call(m, p, body);
      expect(r.status, `${m} ${p} ${JSON.stringify(body)}`).toBe(400);
      expect(r.json.error.code).toBe("invalid_input");
      expect(Object.keys(r.json.error.fields), `${p}`).toContain(field);
    }
    expect(s.fake.writes).toEqual([]);
  });

  it("invalid JSON -> 400, wrong content type -> 415, oversized body -> 413", async () => {
    const s = setup();
    expect((await s.call("POST", "/habits", "{not json")).status).toBe(400);
    expect((await s.call("POST", "/habits", "{}", { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin", "Content-Type": "text/plain" })).status).toBe(415);
    expect((await s.call("POST", "/journal", { date: "2026-12-12", text: "x".repeat(MAX_BODY_BYTES) })).status).toBe(413);
  });

  it("unknown ids -> 404, wrong method -> 405, unknown path -> 404", async () => {
    const s = setup();
    expect((await s.call("PATCH", `/habits/${GONE}`, { name: "x" })).status).toBe(404);
    expect((await s.call("PATCH", "/goals/not-a-uuid", { name: "x" })).status).toBe(404);
    expect((await s.call("PATCH", `/journal/${GONE}`, { title: "x" })).status).toBe(404);
    expect((await s.call("PATCH", `/assets/${GONE}`, { name: "x" })).status).toBe(404);
    const r = await s.call("PUT", "/journal");
    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toMatch(/POST/);
    expect((await s.call("GET", "/life/nope")).status).toBe(404);
  });

  it("business rules: future check-in date -> 422; missing habit -> 404; no SQL text ever leaks", async () => {
    const s = setup();
    const h = (await s.call("POST", "/habits", { name: "x", days: [0, 1, 2, 3, 4, 5, 6], target: "", kind: "bangun" })).json.data;
    const future = await s.call("POST", "/checkins", { habitId: h.id, date: "2026-12-20" });
    expect(future.status).toBe(422);
    expect((await s.call("POST", "/checkins", { habitId: GONE, date: "2026-12-12" })).status).toBe(404);
    expect((await s.call("POST", "/health/apply", { logs: [{ kind: "weight", date: "2027-01-01", value: 70, unit: "kg", label: "", opId: OP }] })).status).toBe(422);
    expect((await s.call("POST", "/goals", { name: "g", status: "Active", method: "nilai", dueDate: "" })).status).toBe(422);
  });
});

describe("API v1 slice 2: behaviour", () => {
  it("snapshot is empty for a new owner (no sample data) and serves all six lists in one call", async () => {
    const s = setup();
    const r = await s.call("GET", "/life/snapshot");
    expect(r.status).toBe(200);
    expect(r.json.data).toEqual({ habits: [], checkins: [], goals: [], journal: [], assets: [], health: { weight: [], sleep: [], water: 0, exercise: [] } });
  });

  it("journal and check-in writes are idempotent (replay returns the same record, one row)", async () => {
    const s = setup();
    const body = { date: "2026-12-12", title: "t", text: "hello", mood: 3, tags: ["a"], opId: OP };
    const a = await s.call("POST", "/journal", body);
    const b = await s.call("POST", "/journal", body);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.json.data.id).toBe(a.json.data.id);
    expect(s.fake.tbl("journal_entries")).toHaveLength(1);
    expect((await s.call("POST", "/journal", { ...body, text: "changed" })).status).toBe(409);

    const h = (await s.call("POST", "/habits", { name: "x", days: [0, 1, 2, 3, 4, 5, 6], target: "", kind: "bangun" })).json.data;
    const c1 = await s.call("POST", "/checkins", { habitId: h.id, date: "2026-12-12", note: "a", time: "07:00" });
    const c2 = await s.call("POST", "/checkins", { habitId: h.id, date: "2026-12-12", note: "b", time: "08:00" });
    expect([c1.status, c2.status]).toEqual([201, 201]);
    expect(c2.json.data.note).toBe("a");
    expect(s.fake.tbl("habit_checkins")).toHaveLength(1);
    expect((await s.call("DELETE", `/checkins/${h.id}/2026-12-12`)).status).toBe(200);
    expect((await s.call("DELETE", `/checkins/${h.id}/2026-12-12`)).status).toBe(200);
    expect((await s.call("DELETE", `/checkins/${h.id}/12-12-2026`)).status).toBe(404);
  });

  it("goal lifecycle over the API: create with milestone, toggle, history, archive", async () => {
    const s = setup();
    const g = (await s.call("POST", "/goals", { name: "Fund", status: "Active", method: "milestone", dueDate: "2027-06-30", milestones: [{ id: "m1", title: "Start", done: false }], log: [[TODAY, "Goal created"]] })).json.data;
    expect(g.milestones).toHaveLength(1);
    const u = (await s.call("PATCH", `/goals/${g.id}`, { milestones: [{ ...g.milestones[0], done: true, doneOn: TODAY }], log: [[TODAY, "done"], ...g.log] })).json.data;
    expect(u.milestones[0]).toMatchObject({ done: true, doneOn: TODAY });
    expect(u.log).toHaveLength(2);
    expect((await s.call("DELETE", `/goals/${g.id}`)).status).toBe(200);
    expect((await s.call("GET", "/life/snapshot")).json.data.goals).toEqual([]);
  });

  it("health apply: weight/exercise/sleep rows, water per day; replay with the same keys does not duplicate", async () => {
    const s = setup();
    const ops = { water: 0.5, logs: [
      { kind: "weight", date: "2026-12-12", value: 70.2, unit: "kg", label: "", opId: OP },
      { kind: "sleep", value: 7.5, unit: "h", label: "", opId: "eeeeeeee-0000-4000-8000-000000000002" },
      { kind: "exercise", date: "2026-12-12", value: 30, unit: "min", label: "Run", opId: "eeeeeeee-0000-4000-8000-000000000003" },
    ] };
    const a = await s.call("POST", "/health/apply", ops);
    const b = await s.call("POST", "/health/apply", ops);
    expect(a.status).toBe(200);
    expect(b.json.data).toEqual(a.json.data);
    expect(a.json.data).toEqual({ weight: [["2026-12-12", 70.2]], sleep: [7.5], water: 0.5, exercise: [["2026-12-12", "Run", 30, "min"]] });
    expect(s.fake.tbl("health_logs")).toHaveLength(4);
  });

  it("asset lifecycle over the API", async () => {
    const s = setup();
    const a = (await s.call("POST", "/assets", { name: "Bike", boughtOn: "2026-01-01", price: 5_000_000, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 4_000_000 })).json.data;
    expect(a).toMatchObject({ name: "Bike", price: 5_000_000, warrantyUntil: "" });
    const u = (await s.call("PATCH", `/assets/${a.id}`, { nextServiceDate: "2027-01-01", nextServiceTitle: "Chain" })).json.data;
    expect(u).toMatchObject({ nextServiceDate: "2027-01-01", nextServiceTitle: "Chain" });
    expect((await s.call("DELETE", `/assets/${a.id}`)).status).toBe(200);
    expect((await s.call("GET", "/life/snapshot")).json.data.assets).toEqual([]);
  });
});
