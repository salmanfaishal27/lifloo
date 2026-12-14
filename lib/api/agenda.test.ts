/** API v1 Agenda: 401, origin, validasi 400 (kunci tak dikenal, jam, tanggal, rentang), idempotensi opId, arsip, tabel hilang, no-store. */
import { describe, expect, it } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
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
const OP = "eeeeeeee-0000-4000-8000-0000000000b1";
const GONE = "00000000-0000-4000-8000-0000000fffff";
const writes = (s: ReturnType<typeof setup>) => s.fake.writes.filter((w) => w.table === "agenda_items");

describe("API v1 agenda: authentication and origin", () => {
  it("no session -> 401 everywhere, nothing touched", async () => {
    const s = setup();
    s.signOut();
    for (const [m, p, b] of [["GET", "/agenda", undefined], ["POST", "/agenda", { title: "x", date: TODAY }], ["PATCH", `/agenda/${GONE}`, { done: true }], ["DELETE", `/agenda/${GONE}`, undefined]] as const) {
      const r = await s.call(m, p, b);
      expect(r.status, `${m} ${p}`).toBe(401);
    }
    expect(s.fake.calls).toEqual([]);
  });
  it("cross-site writes are rejected (403) before any data access; responses are no-store", async () => {
    const s = setup();
    expect((await s.call("POST", "/agenda", { title: "x", date: TODAY }, { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await s.call("DELETE", `/agenda/${GONE}`, undefined, {})).status).toBe(403);
    expect(s.fake.calls).toEqual([]);
    const ok = await s.call("GET", "/agenda");
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get("cache-control")).toMatch(/no-store/);
    expect(ok.json.data).toEqual({ items: [], available: true });
  });
});

describe("API v1 agenda: validation (400, no write)", () => {
  it("rejects unknown keys, bad title/date/time/done/opId on create", async () => {
    const s = setup();
    const bad = async (body: unknown, field: string) => {
      const r = await s.call("POST", "/agenda", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.json.error.fields).toHaveProperty(field);
    };
    await bad({ title: "x", date: TODAY, owner_id: "z" }, "owner_id");
    await bad({ title: "x", date: TODAY, id: GONE }, "id");
    await bad({ date: TODAY }, "title");
    await bad({ title: "x" }, "date");
    await bad({ title: "   ", date: TODAY }, "title");
    await bad({ title: "x".repeat(201), date: TODAY }, "title");
    await bad({ title: "x", date: "2026-02-30" }, "date");
    await bad({ title: "x", date: TODAY, time: "24:00" }, "time");
    await bad({ title: "x", date: TODAY, time: "9:30" }, "time");
    await bad({ title: "x", date: TODAY, time: 930 }, "time");
    await bad({ title: "x", date: TODAY, done: "yes" }, "done");
    await bad({ title: "x", date: TODAY, opId: "not-a-uuid" }, "opId");
    expect(writes(s)).toEqual([]);
  });
  it("PATCH needs at least one known key; unknown keys are rejected", async () => {
    const s = setup();
    expect((await s.call("PATCH", `/agenda/${GONE}`, {})).status).toBe(400);
    expect((await s.call("PATCH", `/agenda/${GONE}`, { archived_at: null })).status).toBe(400);
    expect((await s.call("PATCH", `/agenda/${GONE}`, { time: "7pm" })).status).toBe(400);
    expect(writes(s)).toEqual([]);
  });
  it("GET: from/to must be valid, paired, ordered, within the span; no other parameters", async () => {
    const s = setup();
    const f = async (q: string) => (await s.call("GET", `/agenda${q}`)).status;
    expect(await f("?from=2026-12-01")).toBe(400);
    expect(await f("?to=2026-12-31")).toBe(400);
    expect(await f("?from=2026-12-31&to=2026-12-01")).toBe(400);
    expect(await f("?from=2026-02-30&to=2026-03-01")).toBe(400);
    expect(await f("?from=2026-01-01&to=2027-12-31")).toBe(400);
    expect(await f("?from=2026-12-01&from=2026-12-02&to=2026-12-31")).toBe(400);
    expect(await f("?limit=5")).toBe(400);
    expect(await f("?from=2026-12-01&to=2026-12-31")).toBe(200);
  });
});

describe("API v1 agenda: behaviour", () => {
  it("create (201), same opId replays the same row, empty time stored as none, PATCH, DELETE archives", async () => {
    const s = setup();
    const a = await s.call("POST", "/agenda", { title: " Dentist ", date: "2026-12-20", time: "09:30", opId: OP });
    expect(a.status).toBe(201);
    expect(a.json.data).toMatchObject({ id: OP, title: "Dentist", date: "2026-12-20", time: "09:30", done: false });
    const again = await s.call("POST", "/agenda", { title: "Dentist", date: "2026-12-20", time: "09:30", opId: OP });
    expect(again.json.data.id).toBe(OP);
    expect((await s.call("POST", "/agenda", { title: "Other", date: "2026-12-20", opId: OP })).status).toBe(409);   // same key, different data
    const p = await s.call("PATCH", `/agenda/${OP}`, { time: "", done: true });
    expect(p.json.data).toMatchObject({ time: "", done: true });
    expect((await s.call("GET", "/agenda")).json.data.items).toHaveLength(1);
    expect((await s.call("DELETE", `/agenda/${OP}`)).status).toBe(200);
    expect((await s.call("GET", "/agenda")).json.data.items).toEqual([]);
    expect(s.fake.calls).not.toContain("agenda_items.delete");
    expect((await s.call("PATCH", `/agenda/${GONE}`, { done: true })).status).toBe(404);
  });
  it("missing table: GET -> 200 empty + available:false; writes -> 501 not_connected", async () => {
    const s = setup({ missingTables: ["agenda_items"] });
    expect((await s.call("GET", "/agenda")).json.data).toEqual({ items: [], available: false });
    const w = await s.call("POST", "/agenda", { title: "x", date: TODAY });
    expect(w.status).toBe(501);
    expect(w.json.error.code).toBe("not_connected");
  });
});
