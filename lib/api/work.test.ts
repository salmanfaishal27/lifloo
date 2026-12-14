/* eslint-disable @typescript-eslint/no-explicit-any -- fake Notion JSON in tests */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { DB, KEY, OTHER_DB, fakeNotion, selectSchema, type FakePage } from "../notion/fixtures";
import type { WorkRuntime } from "../notion/sync";
import { handleApi, type ApiContext } from "./router";

const SAME = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
const TITLE = "SECRET-TITLE-do-not-log";

function setup(o: { env?: { NOTION_API_KEY?: string; NOTION_DATABASE_ID?: string }; fetchImpl?: typeof fetch; noWork?: boolean } = {}) {
  const fake = createFakeSupabase({ today: "2026-12-14" });
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => "2026-12-14" });
  const clock = { t: 1_800_000_000_000 };
  const work: WorkRuntime = { env: () => o.env ?? { NOTION_API_KEY: KEY, NOTION_DATABASE_ID: DB }, fetchImpl: o.fetchImpl, sleep: async () => {}, now: () => clock.t, cache: {}, pacingMs: 0 };
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client, { today: () => "2026-12-14" }), activities: createSupabaseActivities(fake.client, { today: () => "2026-12-14" }), ...(o.noWork ? {} : { work }) };
  let authed: ApiContext | null = ctx;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SAME) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { getContext: async () => authed });
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null, text };
  };
  const mk = async (b: Record<string, unknown>) => (await call("POST", "/tasks", { title: "T", ...b })).json.data.id as string;
  return { call, mk, clock, signOut: () => { authed = null; }, ctx, advance: (ms: number) => { clock.t += ms; } };
}
const sync = async (s: ReturnType<typeof setup>, ids?: string[]) => (await s.call("POST", "/work/notion/sync", ids ? { taskIds: ids } : {}));
const writes = (n: ReturnType<typeof fakeNotion>) => n.calls.filter((c) => c.method !== "GET" && !c.path.endsWith("/query"));
afterEach(() => vi.restoreAllMocks());

describe("gating", () => {
  it("401 without session, 403 cross-origin on POST, 405 on other methods; Notion never called", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    expect((await s.call("POST", "/work/notion/sync", {}, { ...SAME, Origin: "https://evil.example" })).status).toBe(403);
    expect((await s.call("DELETE", "/work/notion/sync")).status).toBe(405);
    expect((await s.call("PATCH", "/work/notion/status", {})).status).toBe(405);
    s.signOut();
    expect((await s.call("POST", "/work/notion/sync", {})).status).toBe(401);
    expect((await s.call("GET", "/work/notion/status")).status).toBe(401);
    expect(n.calls).toHaveLength(0);
  });
  it("not configured: status says so without calling Notion; sync -> 503 'Notion is not configured'; tasks still work", async () => {
    const n = fakeNotion();
    for (const env of [{}, { NOTION_API_KEY: KEY }, { NOTION_DATABASE_ID: DB }]) {
      const s = setup({ env, fetchImpl: n.f });
      expect((await s.call("GET", "/work/notion/status")).json.data).toEqual({ configured: false });
      const r = await sync(s);
      expect(r.status).toBe(503);
      expect(r.json.error.message).toMatch(/Notion is not configured/);
      expect((await s.call("POST", "/tasks", { title: "x", area: "Work" })).status).toBe(201);
    }
    expect((await setup({ noWork: true }).call("GET", "/work/notion/status")).json.data).toEqual({ configured: false });
    expect(n.calls).toHaveLength(0);
  });
  it("validates sync body (max 50 ids, uuid, unknown keys)", async () => {
    const s = setup({ fetchImpl: fakeNotion().f });
    expect((await s.call("POST", "/work/notion/sync", { extra: 1 })).status).toBe(400);
    expect((await s.call("POST", "/work/notion/sync", { taskIds: ["x"] })).status).toBe(400);
  });
});

describe("upsert", () => {
  it("auto-syncs a Work task on create (page + LIFLOO ID + body), and not other areas", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ title: "Ship report", area: "work", description: "Details", dueDate: "2026-12-20", subtasks: [{ title: "a" }, { title: "b" }] });
    expect(writes(n)).toHaveLength(1);
    const body = writes(n)[0].body;
    expect(body.parent).toEqual({ type: "data_source_id", data_source_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
    expect(body.properties["LIFLOO ID"].rich_text[0].text.content).toBe(id);
    expect(body.properties.Status).toEqual({ status: { name: "Backlog" } });
    expect(body.children.map((b: any) => b.type)).toEqual(["paragraph", "to_do", "to_do"]);
    const before = n.calls.length;
    await s.mk({ title: "Home chore", area: "Home" });
    expect(n.calls.length).toBe(before);
  });
  it("update vs unchanged (hash): second sync makes no write; edit -> one PATCH of properties only", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Work" });
    const r1 = await sync(s);
    expect(r1.json.data.results).toEqual([{ taskId: id, status: "unchanged" }]);
    const w0 = writes(n).length;
    await s.call("PATCH", `/tasks/${id}`, { status: "In progress", description: "new body ignored" });
    const patches = writes(n).slice(w0);
    expect(patches).toHaveLength(1);
    expect(patches[0].method).toBe("PATCH");
    expect(Object.keys(patches[0].body)).toEqual(["properties"]);
    expect(patches[0].body.properties.Status).toEqual({ status: { name: "Working" } });
    await s.call("PATCH", `/tasks/${id}`, { description: "only description" });
    expect(writes(n)).toHaveLength(w0 + 1);   // description is not mirrored on update
  });
  it("manual 'Send to Notion' for a non-Work task, then it keeps syncing; results per task", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Home" });
    expect(writes(n)).toHaveLength(0);
    const r = await sync(s, [id, "99999999-9999-4999-8999-999999999999"]);
    expect(r.json.data.results).toEqual([{ taskId: "99999999-9999-4999-8999-999999999999", status: "failed", message: "Task not found." }, { taskId: id, status: "created" }]);
    await s.call("POST", `/tasks/${id}/complete`, {});
    expect(n.pages[0].props.Status).toEqual({ status: { name: "Finished" } });
  });
  it("dedupe: a lost mapping is rebuilt from LIFLOO ID, no duplicate page", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Work" });
    await s.ctx.settings.setNotionMap!({});   // mapping lost
    const r = await sync(s, [id]);
    expect(r.json.data.results[0].status).toBe("updated");
    expect(n.pages).toHaveLength(1);
  });
  it("ignores a same-ID page that lives in another database", async () => {
    const foreign: FakePage = { id: "ffffffff-0000-4000-8000-000000000001", parentDb: OTHER_DB, trashed: false, children: [], props: {} };
    const n = fakeNotion({ pages: [foreign] });
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Home" });   // no auto-sync
    foreign.props["LIFLOO ID"] = { rich_text: [{ text: { content: id } }] };
    const r = await sync(s, [id]);
    expect(r.json.data.results[0].status).toBe("created");
    expect(n.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    expect(n.pages).toHaveLength(2);
    expect(foreign.props.Status).toBeUndefined();
  });
  it("select-type Status maps by name heuristics", async () => {
    const n = fakeNotion({ schema: selectSchema });
    const s = setup({ fetchImpl: n.f });
    await s.mk({ area: "Work", status: "In progress" });
    expect(writes(n)[0].body.properties.Status).toEqual({ select: { name: "Sedang berjalan" } });
  });
  it("missing schema property -> failed with exact missing names; no write", async () => {
    const { Due: _d, ...noDue } = (await import("../notion/fixtures")).statusSchema;
    void _d;
    const n = fakeNotion({ schema: noDue });
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Work" });
    expect(writes(n)).toHaveLength(0);
    const r = await sync(s, [id]);
    expect(r.json.data.results[0]).toMatchObject({ status: "failed", message: expect.stringContaining("Due (type Date)") });
    const st = (await s.call("GET", "/work/notion/status")).json.data;
    expect(st).toMatchObject({ configured: true, schemaOk: false, missingProps: ["Due (type Date)"] });
  });
  it("caps: 50 tasks per call and a per-run request budget", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const noWork = setup({ env: {}, fetchImpl: n.f });
    void noWork;
    for (let i = 0; i < 45; i++) await s.ctx.activities.tasks.create({ title: `t${i}`, description: "", status: "Not started", priority: "Medium", area: "Work", startDate: "", dueDate: "" } as never);
    const r = await sync(s);
    const res = r.json.data.results as { status: string; message?: string }[];
    expect(res.length).toBeLessThanOrEqual(50);
    expect(res.some((x) => x.status === "created")).toBe(true);
    expect(res.some((x) => x.status === "failed" && /Too many items/.test(x.message ?? ""))).toBe(true);   // 40-call budget (2 schema + ~19 tasks x 2)
    expect(n.calls.length).toBeLessThanOrEqual(40);
    expect((await sync(s, Array.from({ length: 51 }, () => "11111111-1111-4111-8111-111111111111"))).status).toBe(400);
  });
});

describe("failures never break task operations", () => {
  it.each([[401], [403], [404], [429], [500]])("Notion %i on auto-sync: task saved, marked failed, status explains", async (st) => {
    const n = fakeNotion({ script: () => new Response(JSON.stringify({ message: TITLE }), { status: st }) });
    const s = setup({ fetchImpl: n.f });
    const r = await s.call("POST", "/tasks", { title: TITLE, area: "Work" });
    expect(r.status).toBe(201);
    expect(r.text).not.toContain(KEY);
    const snap = (await s.call("GET", "/activities/snapshot")).json.data;
    expect(snap.tasks).toHaveLength(1);
    const status = (await s.call("GET", "/work/notion/status")).json.data;
    expect(status.configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain(TITLE);
  });
  it("manual sync reports safe messages per code", async () => {
    for (const [st, re] of [[401, /rejected the key/], [403, /Read, Insert and Update/], [404, /Connections/], [429, /rate-limiting/]] as const) {
      const n = fakeNotion({ script: () => new Response("{}", { status: st }) });
      const s = setup({ fetchImpl: n.f });
      const id = await s.ctx.activities.tasks.create({ title: "x", description: "", status: "Not started", priority: "Low", area: "Work", startDate: "", dueDate: "" } as never).then((t) => t.id);
      const r = await sync(s, [id]);
      expect(r.status).toBe(200);
      expect(r.json.data.results[0].message).toMatch(re);
    }
  });
  it("a thrown fetch never fails the task operation", async () => {
    const s = setup({ fetchImpl: (async () => { throw new Error(TITLE); }) as unknown as typeof fetch });
    expect((await s.call("POST", "/tasks", { title: "x", area: "Work" })).status).toBe(201);
  });
  it("status endpoint survives a Notion outage (200, schemaOk null)", async () => {
    const s = setup({ fetchImpl: fakeNotion({ script: () => new Response("{}", { status: 500 }) }).f });
    const r = await s.call("GET", "/work/notion/status");
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ configured: true, schemaOk: null });
  });
});

describe("status diagnostics", () => {
  const SECRET = "ntn_DISTINCTIVEsecretMARKER1234567890";
  it("malformed key: precise problem, no outbound call, JSON never contains the secret", async () => {
    for (const k of ["\u2022".repeat(30), "ntn_has space inside" + "x".repeat(20), "short"]) {
      const n = fakeNotion();
      const s = setup({ env: { NOTION_API_KEY: k, NOTION_DATABASE_ID: DB }, fetchImpl: n.f });
      const r = await s.call("GET", "/work/notion/status");
      expect(r.json.data).toMatchObject({ configured: true, schemaOk: null, diagnostics: { key: { present: true, length: k.length, looksLikeNotionToken: false }, database: { present: true, normalizedOk: true } } });
      expect(r.json.data.problem).toContain(`(length ${k.length})`);
      expect(n.calls).toHaveLength(0);
    }
  });
  it("malformed database id: precise problem, no outbound call", async () => {
    const n = fakeNotion();
    const s = setup({ env: { NOTION_API_KEY: SECRET, NOTION_DATABASE_ID: "bad" }, fetchImpl: n.f });
    const d = (await s.call("GET", "/work/notion/status")).json.data;
    expect(d).toMatchObject({ configured: true, schemaOk: null, diagnostics: { database: { present: true, normalizedOk: false } } });
    expect(d.problem).toMatch(/NOTION_DATABASE_ID/);
    expect(n.calls).toHaveLength(0);
  });
  it("valid-looking key: status JSON and logs never contain any part of the secret; thrown fetch -> network message", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const s = setup({ env: { NOTION_API_KEY: SECRET, NOTION_DATABASE_ID: DB }, fetchImpl: (async () => { throw new TypeError(`bad header ${SECRET}`); }) as unknown as typeof fetch });
    const r = await s.call("GET", "/work/notion/status");
    expect(r.json.data).toMatchObject({ configured: true, schemaOk: null, diagnostics: { key: { length: SECRET.length, looksLikeNotionToken: true } } });
    expect(r.json.data.problem).toMatch(/could not be sent/);
    for (const part of [SECRET, SECRET.slice(0, 8), SECRET.slice(-8), "DISTINCTIVE", "MARKER"]) {
      expect(r.text).not.toContain(part);
      expect(JSON.stringify(log.mock.calls)).not.toContain(part);
    }
  });
  it("503 -> unavailable message", async () => {
    const a = await setup({ fetchImpl: fakeNotion({ script: () => new Response("{}", { status: 503 }) }).f }).call("GET", "/work/notion/status");
    expect(a.json.data.problem).toMatch(/not reachable/);
  });
});

describe("status endpoint", () => {
  it("reports per-task state: pending -> synced -> stale; lastSyncAt", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.ctx.activities.tasks.create({ title: "x", description: "", status: "Not started", priority: "Low", area: "Work", startDate: "", dueDate: "" } as never).then((t) => t.id);
    let st = (await s.call("GET", "/work/notion/status")).json.data;
    expect(st).toMatchObject({ schemaOk: true, missingProps: [], areas: ["Work"], tasks: { [id]: "pending" }, lastSyncAt: null });
    await sync(s);
    st = (await s.call("GET", "/work/notion/status")).json.data;
    expect(st.tasks[id]).toBe("synced");
    expect(st.lastSyncAt).toMatch(/^2027|^2026|^2025/);
    expect(st.detected.status).toEqual({ name: "Status", type: "status" });
    await s.ctx.activities.tasks.update(id, { title: "renamed" });   // bypass auto-sync
    st = (await s.call("GET", "/work/notion/status")).json.data;
    expect(st.tasks[id]).toBe("stale");
  });
});

describe("delete", () => {
  it("archives (in_trash) only a page verified as ours; removes the mapping", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Work" });
    expect((await s.call("DELETE", `/tasks/${id}`)).status).toBe(200);
    expect(n.pages[0].trashed).toBe(true);
    expect(await s.ctx.settings.getNotionMap!()).toEqual({});
  });
  it("leaves the page alone when the LIFLOO ID does not match or the parent differs", async () => {
    for (const tamper of ["id", "db"] as const) {
      const n = fakeNotion();
      const s = setup({ fetchImpl: n.f });
      const id = await s.mk({ area: "Work" });
      if (tamper === "id") n.pages[0].props["LIFLOO ID"] = { rich_text: [{ plain_text: "someone-else" }] };
      else n.pages[0].parentDb = OTHER_DB;
      expect((await s.call("DELETE", `/tasks/${id}`)).status).toBe(200);
      expect(n.pages[0].trashed).toBe(false);
      expect(n.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    }
  });
  it("Notion failure on delete does not fail the delete; unmapped task makes no Notion call", async () => {
    const s = setup({ fetchImpl: fakeNotion().f });
    const id = await s.mk({ area: "Home" });
    const n2 = fakeNotion();
    expect((await setup({ fetchImpl: n2.f }).call("DELETE", `/tasks/${id}`)).status).toBeLessThan(500);
    expect(n2.calls).toHaveLength(0);
    const n3 = fakeNotion({ script: (k) => (k > 2 ? new Response("{}", { status: 500 }) : undefined) });
    const s3 = setup({ fetchImpl: n3.f });
    const id3 = await s3.mk({ area: "Work" });
    expect((await s3.call("DELETE", `/tasks/${id3}`)).status).toBe(200);
  });
});

describe("guards & logs", () => {
  it("every write targets the configured database's pages/data source and only detected properties", async () => {
    const n = fakeNotion();
    const s = setup({ fetchImpl: n.f });
    const id = await s.mk({ area: "Work", subtasks: [{ title: "x" }] });
    await s.call("PATCH", `/tasks/${id}`, { title: "again", priority: "Low", dueDate: "2026-12-25" });
    await s.call("POST", `/tasks/${id}/complete`, {});
    await s.call("DELETE", `/tasks/${id}`);
    const known = new Set(["Name", "Status", "Due", "Priority", "LIFLOO ID"]);
    for (const c of n.calls) {
      expect(new URL(c.url).host).toBe("api.notion.com");
      expect(c.method).not.toBe("DELETE");
      if (c.method === "POST" && c.path === "/v1/pages") expect(c.body.parent.data_source_id).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
      if (c.method === "PATCH") expect(n.pages.some((p) => c.path.endsWith(p.id))).toBe(true);
      for (const k of Object.keys(c.body?.properties ?? {})) expect(known.has(k), k).toBe(true);
    }
  });
  it("nothing sensitive reaches logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup({ fetchImpl: fakeNotion().f });
    await s.mk({ title: TITLE, area: "Work", description: "BODY-SECRET" });
    const s2 = setup({ fetchImpl: fakeNotion({ script: () => new Response(TITLE, { status: 500 }) }).f });
    await s2.mk({ title: TITLE, area: "Work" });
    const out = [...log.mock.calls, ...err.mock.calls].flat().join("\n");
    expect(out).toContain("notion");
    for (const bad of [TITLE, KEY, "BODY-SECRET", "notion.so/"]) expect(out).not.toContain(bad);
  });
});
