import { describe, expect, it, vi } from "vitest";
import { NOTION_VERSION, NotionError, normalizeNotionId, queryPages, retrieveSchema, type RawSchema } from "./client";
import { buildStatusMapper, detectSchema, normalizePage, safeNotionUrl, sortTasks, validateWorkSettings } from "./work";
import { DB, DS, KEY, fakeNotion, page, statusSchema } from "./fixtures";

const toSchema = (m: Record<string, unknown>): RawSchema => ({ properties: Object.entries(m).map(([name, v]) => ({ name, ...(v as object) })) as RawSchema["properties"] });
const deps = (f: typeof fetch, extra = {}) => ({ apiKey: KEY, fetchImpl: f, sleep: async () => {}, ...extra });

describe("schema detection", () => {
  it("picks title, status(type status), due by name hint, priority, assignee", () => {
    const d = detectSchema(toSchema(statusSchema))!;
    expect([d.title.name, d.status?.name, d.due?.name, d.priority?.name, d.assignee?.name]).toEqual(["Name", "Status", "Deadline", "Priority", "Owner"]);
  });
  it("falls back to a select named status, and first date when no hint", () => {
    const d = detectSchema(toSchema({ Task: { id: "t", type: "title" }, Stage: { id: "a", type: "select", select: { options: [] } }, Status: { id: "b", type: "select", select: { options: [] } }, When: { id: "c", type: "date" } }))!;
    expect(d.status?.name).toBe("Status");
    expect(d.due?.name).toBe("When");
    expect(d.priority).toBeUndefined();
    expect(d.assignee).toBeUndefined();
  });
  it("prefers tenggat/target over other dates; tolerates missing optionals", () => {
    const d = detectSchema(toSchema({ Judul: { id: "t", type: "title" }, Dibuat: { id: "a", type: "date" }, Tenggat: { id: "b", type: "date" } }))!;
    expect(d.due?.name).toBe("Tenggat");
    expect(d.status).toBeUndefined();
  });
  it("returns null without a title property", () => { expect(detectSchema(toSchema({ X: { id: "a", type: "date" } }))).toBeNull(); });
  it("overrides win, case-insensitively; bad override warns and falls back", () => {
    const d = detectSchema(toSchema(statusSchema), { dueProp: "created", priorityProp: "Nope" })!;
    expect(d.due?.name).toBe("Created");
    expect(d.priority?.name).toBe("Priority");
    expect(d.warnings).toHaveLength(1);
    expect(d.warnings[0]).not.toMatch(/secret/i);
  });
  it("validates override shape", () => {
    expect(validateWorkSettings({ statusProp: "S", doneValues: ["Shipped"] }).ok).toBe(true);
    for (const bad of [null, [], { x: 1 }, { statusProp: "" }, { doneValues: "a" }, { doneValues: [1] }]) expect(validateWorkSettings(bad).ok).toBe(false);
  });
});

describe("status grouping", () => {
  const st = detectSchema(toSchema(statusSchema))!.status;
  it("uses Notion status groups (custom names)", () => {
    const m = buildStatusMapper(st, {});
    expect([m("Not started"), m("Working on it"), m("Finished"), m(null)]).toEqual(["todo", "doing", "done", "todo"]);
  });
  it("select status maps by common names", () => {
    const m = buildStatusMapper({ id: "x", name: "Status", type: "select" }, {});
    expect([m("Done"), m("In progress"), m("Backlog"), m("Selesai")]).toEqual(["done", "doing", "todo", "done"]);
  });
  it("doneValues override replaces done detection", () => {
    const m = buildStatusMapper(st, { doneValues: ["Not started"] });
    expect([m("Not started"), m("Finished")]).toEqual(["done", "todo"]);
  });
});

describe("normalization", () => {
  const d = detectSchema(toSchema(statusSchema))!;
  const m = buildStatusMapper(d.status, {});
  it("maps a page; date with time -> YYYY-MM-DD", () => {
    const t = normalizePage(page(1, { title: "Ship <b>report</b>", status: "Working on it", due: "2026-12-20T09:00:00.000+07:00", prio: "High" }), d, m)!;
    expect(t).toMatchObject({ id: "pg-1", title: "Ship <b>report</b>", status: "Working on it", statusGroup: "doing", due: "2026-12-20", priority: "High", url: "https://www.notion.so/Task-1" });
  });
  it("handles empty title, no status, no due; skips trashed and bad urls", () => {
    expect(normalizePage(page(2, { title: "", due: null }), d, m)).toMatchObject({ title: "(Untitled)", status: "No status", statusGroup: "todo" });
    expect(normalizePage(page(2, { due: null }), d, m)!.due).toBeUndefined();
    expect(normalizePage(page(3, { trash: true }), d, m)).toBeNull();
    expect(normalizePage(page(4, { url: "javascript:alert(1)" }), d, m)).toBeNull();
    expect(normalizePage(page(5, { url: "https://evil.example/notion.so" }), d, m)).toBeNull();
    expect(normalizePage({ object: "database" }, d, m)).toBeNull();
  });
  it("sorts by due then priority, undated last", () => {
    const mk = (id: string, due?: string, priority?: string) => ({ id, title: id, status: "", statusGroup: "todo" as const, due, priority, url: "", editedAt: "" });
    expect(sortTasks([mk("n"), mk("b", "2026-12-02", "Low"), mk("a", "2026-12-02", "High"), mk("c", "2026-12-01")]).map((t) => t.id)).toEqual(["c", "a", "b", "n"]);
  });
});

describe("URL validation", () => {
  it("allows only https notion.so hosts", () => {
    expect(safeNotionUrl("https://www.notion.so/a")).toBeTruthy();
    expect(safeNotionUrl("https://notion.so/a")).toBeTruthy();
    for (const u of ["http://www.notion.so/a", "https://notion.so.evil.com/a", "https://user:pw@notion.so/a", "https://notion.so:8443/a", "javascript:alert(1)", "data:text/html,x", "//notion.so/a", "", null, 5]) expect(safeNotionUrl(u), String(u)).toBeNull();
  });
  it("normalizes database ids", () => {
    expect(normalizeNotionId("AAAAAAAABBBBCCCCDDDDEEEEEEEEEEEE")).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(normalizeNotionId("nope")).toBeNull();
    expect(normalizeNotionId(undefined)).toBeNull();
  });
});

describe("client", () => {
  it("sends key only in Authorization with the verified version; schema via data source", async () => {
    const n = fakeNotion();
    const r = await retrieveSchema(deps(n.f), DB);
    expect(r.dataSourceId).toBe(DS);
    expect(n.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([`GET /v1/databases/${DB}`, `GET /v1/data_sources/${DS}`]);
    for (const c of n.calls) {
      expect(c.headers["Notion-Version"]).toBe(NOTION_VERSION);
      expect(c.headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(c.url).not.toContain(KEY);
      expect(c.body ?? "").not.toContain(KEY);
    }
  });
  it("paginates, caps at 3 requests / 300 pages and flags truncated", async () => {
    const pages = Array.from({ length: 450 }, (_, i) => page(i));
    const n = fakeNotion({ pages });
    const q = await queryPages(deps(n.f), DS, ["t", "s"]);
    expect(q.pages).toHaveLength(300);
    expect(q.truncated).toBe(true);
    expect(n.calls).toHaveLength(3);
    expect(n.calls[0].url).toContain("filter_properties=t&filter_properties=s");
    expect(JSON.parse(n.calls[0].body!).page_size).toBe(100);
  });
  it("not truncated when everything fits", async () => {
    const n = fakeNotion({ pages: Array.from({ length: 150 }, (_, i) => page(i)) });
    const q = await queryPages(deps(n.f), DS, []);
    expect(q).toMatchObject({ truncated: false, requests: 2 });
    expect(q.pages).toHaveLength(150);
  });
  it("retries once on 429 honoring Retry-After (capped) and on 5xx", async () => {
    const sleep = vi.fn(async () => {});
    const n = fakeNotion({ pages: [page(1)], script: (k) => (k === 1 ? new Response("{}", { status: 429, headers: { "Retry-After": "120" } }) : undefined) });
    await queryPages({ ...deps(n.f), sleep }, DS, []);
    expect(n.calls).toHaveLength(2);
    expect(sleep).toHaveBeenCalledWith(3000);
    const n2 = fakeNotion({ pages: [page(1)], script: (k) => (k === 1 ? new Response("x", { status: 503 }) : undefined) });
    expect((await queryPages(deps(n2.f), DS, [])).pages).toHaveLength(1);
  });
  it("gives up after one retry", async () => {
    const n = fakeNotion({ script: () => new Response("{}", { status: 429 }) });
    await expect(queryPages(deps(n.f), DS, [])).rejects.toMatchObject({ code: "rate_limited" });
    expect(n.calls).toHaveLength(2);
  });
  it.each([[401, "unauthorized"], [403, "forbidden"], [404, "not_found"], [400, "bad_response"], [500, "unavailable"]])("maps %i -> %s without echoing the body", async (st, code) => {
    const n = fakeNotion({ script: () => new Response(JSON.stringify({ message: "LEAK-TITLE-xyz" }), { status: st }) });
    const err = await retrieveSchema(deps(n.f), DB).catch((e) => e);
    expect(err).toBeInstanceOf(NotionError);
    expect(err.code).toBe(code);
    expect(JSON.stringify(err) + err.message).not.toContain("LEAK");
  });
  it("network failure and timeout -> unavailable", async () => {
    const boom = (async () => { throw new Error("secret in message " + KEY); }) as unknown as typeof fetch;
    const err = await retrieveSchema(deps(boom), DB).catch((e) => e);
    expect(err.code).toBe("unavailable");
    expect(err.message).not.toContain(KEY);
    const hang = ((_u: string, i: RequestInit) => new Promise((_, rej) => i.signal!.addEventListener("abort", () => rej(new Error("abort"))))) as unknown as typeof fetch;
    await expect(retrieveSchema(deps(hang, { timeoutMs: 5 }), DB)).rejects.toMatchObject({ code: "unavailable" });
  });
  it("READ-ONLY guarantee: only the documented retrieve/query calls are ever made", async () => {
    const n = fakeNotion({ pages: [page(1)] });
    const { dataSourceId } = await retrieveSchema(deps(n.f), DB);
    await queryPages(deps(n.f), dataSourceId, ["t"]);
    const allowed = [/^GET \/v1\/databases\/[\w-]+$/, /^GET \/v1\/data_sources\/[\w-]+$/, /^POST \/v1\/data_sources\/[\w-]+\/query$/];
    for (const c of n.calls) {
      const sig = `${c.method} ${new URL(c.url).pathname}`;
      expect(allowed.some((r) => r.test(sig)), sig).toBe(true);
      expect(new URL(c.url).host).toBe("api.notion.com");
    }
    for (const c of n.calls.filter((c) => c.method === "POST")) expect(Object.keys(JSON.parse(c.body!)).sort()).toEqual(["page_size", "sorts"]);
  });
});
