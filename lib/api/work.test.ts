import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { DB, KEY, fakeNotion, page } from "../notion/fixtures";
import { handleApi, type ApiContext } from "./router";
import type { WorkCacheEntry, WorkRuntime } from "./work";

const SAME = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
const TITLE = "SECRET-TITLE-do-not-log";

function setup(o: { env?: { NOTION_API_KEY?: string; NOTION_DATABASE_ID?: string }; fetchImpl?: typeof fetch; now?: { t: number }; noWork?: boolean } = {}) {
  const fake = createFakeSupabase();
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => "2026-12-14" });
  const cache: { entry?: WorkCacheEntry } = {};
  const clock = o.now ?? { t: 1_000_000 };
  const work: WorkRuntime = { env: () => o.env ?? { NOTION_API_KEY: KEY, NOTION_DATABASE_ID: DB }, fetchImpl: o.fetchImpl, sleep: async () => {}, now: () => clock.t, cache };
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client), activities: createSupabaseActivities(fake.client), ...(o.noWork ? {} : { work }) };
  let authed: ApiContext | null = ctx;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SAME) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { getContext: async () => authed });
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null, text };
  };
  return { call, settings, clock, signOut: () => { authed = null; } };
}
const pages = () => [
  page(1, { title: TITLE, status: "Not started", due: "2026-12-20", prio: "Low" }),
  page(2, { title: "B", status: "Working on it", due: "2026-12-15", prio: "High" }),
  page(3, { title: "C", status: "Finished", due: "2026-12-01" }),
  page(4, { title: "D", status: "Not started", due: null }),
];

afterEach(() => vi.restoreAllMocks());

describe("GET /work/tasks", () => {
  it("401 without a session; Notion never called", async () => {
    const n = fakeNotion({ pages: pages() });
    const s = setup({ fetchImpl: n.f });
    s.signOut();
    expect((await s.call("GET", "/work/tasks")).status).toBe(401);
    expect((await s.call("GET", "/work/status")).status).toBe(401);
    expect(n.calls).toHaveLength(0);
  });
  it("503 'not configured' when either secret is missing/invalid or runtime absent; Notion never called", async () => {
    const n = fakeNotion();
    for (const env of [{}, { NOTION_API_KEY: KEY }, { NOTION_DATABASE_ID: DB }, { NOTION_API_KEY: KEY, NOTION_DATABASE_ID: "bad" }]) {
      const r = await setup({ env, fetchImpl: n.f }).call("GET", "/work/tasks");
      expect(r.status).toBe(503);
      expect(r.json.error.code).toBe("work_not_configured");
      expect(r.json.error.message).toBe("Notion is not configured. The owner needs to add the NOTION_API_KEY and NOTION_DATABASE_ID secrets.");
    }
    expect((await setup({ noWork: true }).call("GET", "/work/tasks")).status).toBe(503);
    const st = await setup({ env: {}, fetchImpl: n.f }).call("GET", "/work/status");
    expect(st.json.data).toEqual({ configured: false });
    expect(n.calls).toHaveLength(0);
  });
  it("returns normalized, sorted open tasks; no-store; includeDone adds done", async () => {
    const n = fakeNotion({ pages: pages() });
    const s = setup({ fetchImpl: n.f });
    const r = await s.call("GET", "/work/tasks?includeDone=0");
    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toContain("no-store");
    expect(r.json.data.tasks.map((t: { id: string }) => t.id)).toEqual(["pg-2", "pg-1", "pg-4"]);
    expect(r.json.data).toMatchObject({ truncated: false, cached: false, doneCount: 1 });
    expect(typeof r.json.data.fetchedAt).toBe("string");
    const all = await s.call("GET", "/work/tasks?includeDone=1");
    expect(all.json.data.tasks).toHaveLength(4);
    expect(all.json.data.tasks.find((t: { id: string }) => t.id === "pg-3").statusGroup).toBe("done");
  });
  it("caches ~60s (one Notion round per minute), fresh=1 bypasses only after 10s", async () => {
    const n = fakeNotion({ pages: pages() });
    const s = setup({ fetchImpl: n.f });
    await s.call("GET", "/work/tasks");
    const first = n.calls.length;
    s.clock.t += 5_000;
    expect((await s.call("GET", "/work/tasks?fresh=1")).json.data.cached).toBe(true);
    s.clock.t += 10_000;
    expect((await s.call("GET", "/work/tasks")).json.data.cached).toBe(true);
    expect(n.calls.length).toBe(first);
    expect((await s.call("GET", "/work/tasks?fresh=1")).json.data.cached).toBe(false);
    s.clock.t += 70_000;
    expect((await s.call("GET", "/work/tasks")).json.data.cached).toBe(false);
  });
  it("flags truncated at the 300-page cap", async () => {
    const n = fakeNotion({ pages: Array.from({ length: 400 }, (_, i) => page(i, { status: "Not started" })) });
    const r = await setup({ fetchImpl: n.f }).call("GET", "/work/tasks");
    expect(r.json.data.truncated).toBe(true);
    expect(r.json.data.tasks).toHaveLength(300);
  });
  it("validates query parameters", async () => {
    const s = setup({ fetchImpl: fakeNotion().f });
    for (const q of ["?includeDone=2", "?includeDone=1&includeDone=0", "?x=1", "?fresh=yes"]) expect((await s.call("GET", `/work/tasks${q}`)).status, q).toBe(400);
  });
  it("POST/PATCH/DELETE on work routes are not allowed (405)", async () => {
    const s = setup({ fetchImpl: fakeNotion().f });
    for (const m of ["POST", "PATCH", "PUT", "DELETE"]) expect((await s.call(m, "/work/tasks", m === "DELETE" ? undefined : {})).status).toBe(405);
  });
  it.each([[401, 503, "work_unauthorized"], [403, 503, "work_forbidden"], [404, 503, "work_not_found"], [429, 429, "work_rate_limited"], [500, 502, "work_unavailable"]])("Notion %i -> %i %s with a safe message", async (up, st, code) => {
    const n = fakeNotion({ script: () => new Response(JSON.stringify({ message: TITLE }), { status: up }) });
    const r = await setup({ fetchImpl: n.f }).call("GET", "/work/tasks");
    expect(r.status).toBe(st);
    expect(r.json.error.code).toBe(code);
    expect(r.text).not.toContain(TITLE);
    expect(r.text).not.toContain(KEY);
  });
  it("not-shared (404) message points at Connections", async () => {
    const r = await setup({ fetchImpl: fakeNotion({ script: () => new Response("{}", { status: 404 }) }).f }).call("GET", "/work/tasks");
    expect(r.json.error.message).toMatch(/Connections/);
  });
  it("applies workNotion overrides from settings, and PATCH /settings validates them", async () => {
    const n = fakeNotion({ pages: pages() });
    const s = setup({ fetchImpl: n.f });
    expect((await s.call("PATCH", "/settings", { workNotion: { bogus: 1 } })).status).toBe(400);
    expect((await s.call("PATCH", "/settings", { workNotion: { doneValues: ["Not started"] } })).status).toBe(200);
    const r = await s.call("GET", "/work/tasks?includeDone=0");
    expect(r.json.data.tasks.map((t: { id: string }) => t.id)).toEqual(["pg-3", "pg-2"]);   // "Not started" now counts as done
  });
  it("status endpoint exposes property names/types only, never page data", async () => {
    const r = await setup({ fetchImpl: fakeNotion({ pages: pages() }).f }).call("GET", "/work/status");
    expect(r.json.data.configured).toBe(true);
    expect(r.json.data.detected.status).toEqual({ name: "Status", type: "status" });
    expect(r.text).not.toContain(TITLE);
  });
  it("logs only status/duration/count: no titles, bodies or key", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const n = fakeNotion({ pages: pages() });
    await setup({ fetchImpl: n.f }).call("GET", "/work/tasks");
    await setup({ fetchImpl: fakeNotion({ script: () => new Response(TITLE, { status: 500 }) }).f }).call("GET", "/work/tasks");
    const out = [...log.mock.calls, ...err.mock.calls].flat().join("\n");
    expect(out).toContain("notion");
    for (const bad of [TITLE, KEY, "Task 1", "notion.so/Task"]) expect(out).not.toContain(bad);
  });
});
