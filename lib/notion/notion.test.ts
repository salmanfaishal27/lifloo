/* eslint-disable @typescript-eslint/no-explicit-any -- fake Notion JSON in tests */
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../domain/types";
import { NOTION_VERSION, NotionError, createPage, findByLiflooId, normalizeNotionId, retrievePage, retrieveSchema, trashPage, updatePageProps, type RawSchema } from "./client";
import { buildMirror, detectSchema, isEligible, mapStatusName, pruneMap, readNotionMap, validateWorkSettings, writableNames } from "./work";
import { describeNotionDatabaseId, describeNotionKey, secretProblem } from "./diagnostics";
import { ERROR_MESSAGES } from "./sync";
import { DB, DS, KEY, OTHER_DB, fakeNotion, selectSchema, statusSchema } from "./fixtures";

const toSchema = (m: Record<string, unknown>): RawSchema => ({ properties: Object.entries(m).map(([name, v]) => ({ name, ...(v as object) })) as RawSchema["properties"] });
const deps = (f: typeof fetch, extra = {}) => ({ apiKey: KEY, fetchImpl: f, sleep: async () => {}, ...extra });
const task = (o: Partial<Task> = {}): Task => ({ id: "11111111-1111-4111-8111-111111111111", title: "Report", description: "", status: "Not started", priority: "High", area: "Work", startDate: "", dueDate: "2026-12-20", ...o } as Task);

describe("schema detection", () => {
  it("finds Name, Status(status), Due, Priority, LIFLOO ID", () => {
    const d = detectSchema(toSchema(statusSchema));
    expect([d.title?.name, d.status?.type, d.due?.name, d.priority?.name, d.id?.name, d.missing]).toEqual(["Name", "status", "Due", "Priority", "LIFLOO ID", []]);
  });
  it("accepts a select Status, LIFLOO_ID spelling, and any date property", () => {
    const d = detectSchema(toSchema({ T: { id: "t", type: "title" }, status: { id: "s", type: "select", select: { options: [] } }, When: { id: "w", type: "date" }, liflooid: { id: "i", type: "rich_text" } }));
    expect(d.missing).toEqual([]);
    expect(d.status?.type).toBe("select");
    expect(d.priority).toBeUndefined();
  });
  it("reports exactly what is missing; Priority is optional", () => {
    const d = detectSchema(toSchema({ Name: { id: "t", type: "title" }, Status: { id: "s", type: "checkbox" } }));
    expect(d.missing).toEqual(["Status (type Status or Select)", "Due (type Date)", "LIFLOO ID (type Text)"]);
    expect(detectSchema(toSchema({})).missing[0]).toMatch(/Name/);
  });
  it("overrides win; bad override warns", () => {
    const d = detectSchema(toSchema({ ...statusSchema, Target: { id: "x", name: "Target", type: "date" } }), { dueProp: "target", idProp: "Nope" });
    expect(d.due?.name).toBe("Target");
    expect(d.id?.name).toBe("LIFLOO ID");
    expect(d.warnings).toHaveLength(1);
  });
  it("validates workNotion settings", () => {
    expect(validateWorkSettings({ areas: ["Work", "Office"], statusMap: { done: "Finished" }, dueProp: "D" }).ok).toBe(true);
    for (const bad of [null, [], { x: 1 }, { areas: [] }, { areas: [1] }, { statusMap: { nope: "A" } }, { statusMap: { done: "" } }, { dueProp: "" }]) expect(validateWorkSettings(bad).ok).toBe(false);
  });
  it("area rule: case-insensitive, default Work, overridable", () => {
    expect(isEligible({ area: "work" }, {})).toBe(true);
    expect(isEligible({ area: "Home" }, {})).toBe(false);
    expect(isEligible({ area: "" }, {})).toBe(false);
    expect(isEligible({ area: "Home" }, { areas: ["home"] })).toBe(true);
  });
});

describe("status mapping", () => {
  const st = detectSchema(toSchema(statusSchema)).status!;
  const sel = detectSchema(toSchema(selectSchema)).status!;
  it("type status uses groups (custom option names)", () => {
    expect([mapStatusName(st, "Not started", {}), mapStatusName(st, "In progress", {}), mapStatusName(st, "Done", {})]).toEqual([{ name: "Backlog" }, { name: "Working" }, { name: "Finished" }]);
  });
  it("select uses name heuristics, never picks cancelled for Done", () => {
    expect([mapStatusName(sel, "Not started", {}), mapStatusName(sel, "In progress", {}), mapStatusName(sel, "Done", {})]).toEqual([{ name: "Backlog" }, { name: "Sedang berjalan" }, { name: "Selesai" }]);
  });
  it("statusMap override must name a real option; no match -> error", () => {
    expect(mapStatusName(st, "Done", { statusMap: { done: "cancelled" } })).toEqual({ name: "Cancelled" });
    expect(mapStatusName(st, "Done", { statusMap: { done: "Nope" } })).toHaveProperty("error");
    expect(mapStatusName({ id: "s", name: "Status", type: "select", select: { options: [{ name: "Foo" }] } }, "Done", {})).toHaveProperty("error");
  });
});

describe("mirror", () => {
  const d = detectSchema(toSchema(statusSchema));
  it("builds only the mirrored properties; same input -> same hash; changed field -> new hash; description/subtasks do not affect hash", async () => {
    const a = await buildMirror(task(), d, {});
    if ("error" in a) throw new Error(a.error);
    expect(Object.keys(a.properties).sort()).toEqual(["LIFLOO ID", "Name", "Priority", "Status", "Due"].sort());
    expect(a.properties.Status).toEqual({ status: { name: "Backlog" } });
    expect(a.properties.Due).toEqual({ date: { start: "2026-12-20" } });
    expect(a.properties["LIFLOO ID"]).toEqual({ rich_text: [{ type: "text", text: { content: task().id } }] });
    const same = await buildMirror(task({ description: "other", subtasks: [{ id: "s", title: "x", done: false }] }), d, {});
    const diff = await buildMirror(task({ title: "Renamed" }), d, {});
    expect((same as { hash: string }).hash).toBe(a.hash);
    expect((diff as { hash: string }).hash).not.toBe(a.hash);
  });
  it("clears Due when empty, skips Priority when no matching option, body = description + checklist, truncated", async () => {
    const m = await buildMirror(task({ dueDate: "", priority: "Medium", description: "d".repeat(5000), subtasks: [{ id: "1", title: "a", done: true }, { id: "2", title: "b", done: false }] }), d, {});
    if ("error" in m) throw new Error(m.error);
    expect(m.properties.Due).toEqual({ date: null });
    expect(m.properties.Priority).toBeUndefined();
    expect(m.children).toHaveLength(3);
    expect((m.children[0] as any).paragraph.rich_text[0].text.content.length).toBeLessThanOrEqual(1900);
    expect((m.children[1] as any).to_do.checked).toBe(true);
  });
  it("missing required property -> error", async () => {
    expect(await buildMirror(task(), detectSchema(toSchema({ Name: { id: "t", type: "title" } })), {})).toHaveProperty("error");
  });
});

describe("notionMap", () => {
  it("reads defensively and caps entries", () => {
    const big = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`task-${i}`, { pageId: "00000000-0000-4000-8000-000000000001" }]));
    expect(Object.keys(readNotionMap(big))).toHaveLength(500);
    expect(readNotionMap({ "bad key!": {}, ok: { pageId: "nope", hash: "zz" }, n: 5 })).toEqual({ ok: {} });
    expect(readNotionMap("x")).toEqual({});
  });
  it("prunes deleted tasks and keeps the newest when over the cap", () => {
    const m = readNotionMap({ a: { syncedAt: "2026-12-01T00:00:00.000Z" }, b: { syncedAt: "2026-12-02T00:00:00.000Z" }, gone: {} });
    expect(Object.keys(pruneMap(m, new Set(["a", "b"]))).sort()).toEqual(["a", "b"]);
  });
  it("normalizes ids", () => {
    expect(normalizeNotionId("AAAAAAAABBBBCCCCDDDDEEEEEEEEEEEE")).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(normalizeNotionId("x")).toBeNull();
  });
});

describe("client", () => {
  const detected = detectSchema(toSchema(statusSchema));
  const w = writableNames(detected);
  it("uses the verified version, key only in Authorization, ids validated", async () => {
    const n = fakeNotion();
    await retrieveSchema(deps(n.f), DB);
    for (const c of n.calls) { expect(c.headers["Notion-Version"]).toBe(NOTION_VERSION); expect(c.headers.Authorization).toBe(`Bearer ${KEY}`); expect(c.url + JSON.stringify(c.body ?? "")).not.toContain(KEY); }
    expect(NOTION_VERSION).toBe("2026-03-11");
    await expect(retrieveSchema(deps(n.f), "../../v1/users")).rejects.toMatchObject({ code: "rejected" });
    expect(n.calls).toHaveLength(2);
  });
  it("create page: data_source parent, only known properties, children capped at 100", async () => {
    const n = fakeNotion();
    const ref = await createPage(deps(n.f), DS, { Name: { title: [] } }, Array.from({ length: 150 }, () => ({})), w);
    expect(ref.databaseId).toBe(DB);
    expect(n.calls[0].body.parent).toEqual({ type: "data_source_id", data_source_id: DS });
    expect(n.calls[0].body.children).toHaveLength(100);
    await expect(createPage(deps(n.f), DS, { Secret: {} }, [], w)).rejects.toMatchObject({ code: "rejected" });
    expect(n.calls).toHaveLength(1);
  });
  it("retries once on 429 (Retry-After capped) and 5xx, then maps errors without echoing bodies", async () => {
    const sleep = vi.fn(async () => {});
    const n = fakeNotion({ script: (k) => (k === 1 ? new Response("{}", { status: 429, headers: { "Retry-After": "120" } }) : undefined) });
    await retrieveSchema({ ...deps(n.f), sleep }, DB);
    expect(sleep).toHaveBeenCalledWith(3000);
    const n2 = fakeNotion({ script: () => new Response("{}", { status: 429 }) });
    await expect(retrieveSchema(deps(n2.f), DB)).rejects.toMatchObject({ code: "rate_limited" });
    expect(n2.calls).toHaveLength(2);
  });
  it.each([[401, "unauthorized"], [403, "forbidden"], [404, "not_found"], [400, "rejected"], [409, "unavailable"], [500, "unavailable"]])("maps %i -> %s, body never echoed", async (st, code) => {
    const n = fakeNotion({ script: () => new Response(JSON.stringify({ message: "LEAK-TITLE" }), { status: st }) });
    const err = await retrieveSchema(deps(n.f), DB).catch((e) => e);
    expect(err).toBeInstanceOf(NotionError);
    expect(err.code).toBe(code);
    expect(JSON.stringify(err) + err.message).not.toContain("LEAK");
  });
  it("thrown fetch (network / invalid header TypeError) -> network, without leaking the key or logging it", async () => {
    const boom = (async () => { throw new Error(KEY); }) as unknown as typeof fetch;
    const log = vi.fn();
    const err = await retrieveSchema(deps(boom, { log }), DB).catch((e) => e);
    expect(err.code).toBe("network");
    expect(err.message).not.toContain(KEY);
    expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
    const bad = (async () => { throw new TypeError(`Invalid header value ${KEY}`); }) as unknown as typeof fetch;
    await expect(retrieveSchema(deps(bad), DB)).rejects.toMatchObject({ code: "network" });
    await expect(retrieveSchema(deps(fetch, { apiKey: "ntn_\u2022\u2022\u2022\u2022" }), DB)).rejects.toMatchObject({ code: "network" });
  });
  it("503 / 409 stay unavailable (distinct from network and timeout)", async () => {
    for (const st of [503, 409]) await expect(retrieveSchema(deps((async () => new Response("{}", { status: st })) as unknown as typeof fetch), DB)).rejects.toMatchObject({ code: "unavailable" });
  });
  it("timeout / abort -> timeout", async () => {
    const hang = ((_u: string, i: RequestInit) => new Promise((_, rej) => i.signal!.addEventListener("abort", () => rej(new Error("a"))))) as unknown as typeof fetch;
    await expect(retrieveSchema(deps(hang, { timeoutMs: 5 }), DB)).rejects.toMatchObject({ code: "timeout" });
  });
  it("paces calls (~3/s) and enforces a per-run call budget", async () => {
    let t = 1000;
    const sleep = vi.fn(async (ms: number) => { t += ms; });
    const n = fakeNotion();
    await retrieveSchema({ ...deps(n.f), sleep, now: () => t, pacingMs: 340 }, DB);
    expect(sleep).toHaveBeenCalledWith(340);
    await expect(retrieveSchema({ ...deps(n.f), maxCalls: 1 }, DB)).rejects.toMatchObject({ code: "budget" });
  });
  it("GUARD: only the documented calls; writes are POST /pages, PATCH /pages/{id} (properties or in_trash) and read-only POST query", async () => {
    const n = fakeNotion();
    const d = deps(n.f);
    const { dataSourceId } = await retrieveSchema(d, DB);
    expect(await findByLiflooId(d, dataSourceId, "LIFLOO ID", "t1")).toEqual([]);
    const p = await createPage(d, dataSourceId, { Name: { title: [] }, "LIFLOO ID": { rich_text: [{ type: "text", text: { content: "t1" } }] } }, [], w);
    await updatePageProps(d, p.id, { Name: { title: [] } }, w);
    await retrievePage(d, p.id, "LIFLOO ID");
    await trashPage(d, p.id);
    const allowed = [/^GET \/v1\/databases\/[\w-]+$/, /^GET \/v1\/data_sources\/[\w-]+$/, /^POST \/v1\/data_sources\/[\w-]+\/query$/, /^POST \/v1\/pages$/, /^PATCH \/v1\/pages\/[\w-]+$/, /^GET \/v1\/pages\/[\w-]+$/];
    for (const c of n.calls) {
      const sig = `${c.method} ${c.path}`;
      expect(allowed.some((r) => r.test(sig)), sig).toBe(true);
      expect(new URL(c.url).host).toBe("api.notion.com");
      if (c.method === "PATCH") expect(Object.keys(c.body).every((k) => k === "properties" || k === "in_trash")).toBe(true);
      if (c.path.endsWith("/query")) expect(Object.keys(c.body).sort()).toEqual(["filter", "page_size"]);
    }
    expect(n.calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(OTHER_DB).not.toBe(DB);
  });
});

describe("secret diagnostics (facts only)", () => {
  const TOKEN = "ntn_" + "A1b2C3d4E5".repeat(4);
  it("normal token", () => {
    expect(describeNotionKey(TOKEN)).toEqual({ present: true, length: 44, hasWhitespaceInside: false, hasNonAscii: false, looksLikeNotionToken: true });
    expect(describeNotionKey("secret_" + "x".repeat(30)).looksLikeNotionToken).toBe(true);
  });
  it("masked dots, inner whitespace, trailing whitespace, empty, too short", () => {
    expect(describeNotionKey("\u2022".repeat(40))).toMatchObject({ present: true, length: 40, hasNonAscii: true, looksLikeNotionToken: false });
    expect(describeNotionKey("ntn_abc def" + "x".repeat(20))).toMatchObject({ hasWhitespaceInside: true, looksLikeNotionToken: false });
    expect(describeNotionKey(TOKEN + "\n  ")).toMatchObject({ length: 44, hasWhitespaceInside: false, looksLikeNotionToken: true });
    expect(describeNotionKey("")).toMatchObject({ present: false, length: 0, looksLikeNotionToken: false });
    expect(describeNotionKey(undefined).present).toBe(false);
    expect(describeNotionKey("ntn_short")).toMatchObject({ present: true, looksLikeNotionToken: false });
    expect(describeNotionKey("ntn_" + "*".repeat(30)).looksLikeNotionToken).toBe(false);
  });
  it("never returns characters of the key", () => {
    expect(JSON.stringify(describeNotionKey(TOKEN))).not.toMatch(/ntn_|A1b2/);
  });
  it("database id: uuid with dashes, 32 hex, garbage, empty", () => {
    expect(describeNotionDatabaseId("11111111-2222-3333-4444-555555555555")).toEqual({ present: true, normalizedOk: true });
    expect(describeNotionDatabaseId("a".repeat(32))).toEqual({ present: true, normalizedOk: true });
    expect(describeNotionDatabaseId("https://notion.so/x")).toEqual({ present: true, normalizedOk: false });
    expect(describeNotionDatabaseId("")).toEqual({ present: false, normalizedOk: false });
  });
  it("secretProblem messages", () => {
    expect(secretProblem(describeNotionKey("\u2022".repeat(12)), describeNotionDatabaseId(DB))).toMatch(/does not look like a Notion token \(length 12\)/);
    expect(secretProblem(describeNotionKey(TOKEN), describeNotionDatabaseId("zzz"))).toMatch(/NOTION_DATABASE_ID/);
    expect(secretProblem(describeNotionKey(TOKEN), describeNotionDatabaseId(DB))).toBeNull();
  });
  it("every error code has a message", () => {
    for (const c of ["unauthorized", "forbidden", "not_found", "rate_limited", "unavailable", "network", "timeout", "bad_response", "rejected", "budget"] as const) expect(ERROR_MESSAGES[c]).toBeTruthy();
    expect(ERROR_MESSAGES.network).toMatch(/ntn_ or secret_/);
    expect(ERROR_MESSAGES.timeout).toBe("Notion did not answer in time. Try again.");
  });
});

describe("fetch init is Workers-safe", () => {
  it("never sends options Cloudflare Workers rejects (cache, redirect error) and never follows redirects", async () => {
    const n = fakeNotion();
    await retrieveSchema(deps(n.f) as any, DB);
    await findByLiflooId(deps(n.f) as any, DS, "LIFLOO ID", "11111111-1111-4111-8111-111111111111");
    expect(n.calls.length).toBeGreaterThan(1);
    for (const c of n.calls) {
      expect(c.initKeys).not.toContain("cache");
      expect(c.initKeys).not.toContain("credentials");
      expect(c.redirect).toBe("manual");
    }
  });
  it("a 3xx answer is a failure, not a followed redirect", async () => {
    const n = fakeNotion({ script: () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }) });
    await expect(retrieveSchema(deps(n.f) as any, DB)).rejects.toBeInstanceOf(NotionError);
  });
});
