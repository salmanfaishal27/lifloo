import { describe, expect, it } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { handleApi, type ApiContext } from "./router";
import { MAX_BODY_BYTES } from "./http";

function setup(opts?: Parameters<typeof createFakeSupabase>[0]) {
  const fake = createFakeSupabase(opts);
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => "2026-12-13" });
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client, { today: () => "2026-12-13" }), activities: createSupabaseActivities(fake.client, { today: () => "2026-12-13" }) };
  let authed: ApiContext | null = ctx;
  const deps = { getContext: async () => authed };
  const SAME = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = SAME) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`, {
      method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }), deps);
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null, text };
  };
  return { fake, call, deps, signOut: () => { authed = null; } };
}

const OP = "dddddddd-0000-4000-8000-000000000001";

async function seeded() {
  const s = setup();
  const a = (await s.call("POST", "/accounts", { name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 })).json.data;
  const b = (await s.call("POST", "/accounts", { name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 0 })).json.data;
  await s.call("POST", "/categories", { name: "Food", kind: "expense", subcategories: ["Groceries"], essential: true, fixed: false, debt: false });
  return { ...s, a, b };
}

describe("API v1: authentication", () => {
  it("no session -> 401 on every method, and nothing is read or written", async () => {
    const s = setup();
    s.signOut();
    for (const [m, p, body] of [
      ["GET", "/finance/snapshot", undefined], ["GET", "/settings", undefined], ["POST", "/accounts", { name: "x", type: "Bank", purpose: "other", openingBalance: 0 }],
      ["DELETE", "/transactions/x", undefined], ["POST", "/setup/defaults", undefined],
    ] as const) {
      const r = await s.call(m, p, body);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.json.error.code).toBe("unauthenticated");
    }
    expect(s.fake.calls).toEqual([]);
  });
  it("a service failure while resolving the session is 503, not a fallback", async () => {
    const res = await handleApi(new Request("http://localhost/api/v1/settings"), { getContext: async () => { throw new Error("boom"); } });
    expect(res.status).toBe(503);
  });
});

describe("API v1: CSRF / origin", () => {
  it("rejects writes from a foreign Origin or a cross-site fetch, even with a session", async () => {
    const s = await seeded();
    const body = { name: "Evil", type: "Bank", purpose: "other", openingBalance: 0 };
    expect((await s.call("POST", "/accounts", body, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await s.call("POST", "/accounts", body, { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await s.call("POST", "/accounts", body, { "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await s.call("POST", "/accounts", body, { Origin: "null" })).status).toBe(403);
    expect((await s.call("DELETE", `/accounts/${s.a.id}`, undefined, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await s.call("PATCH", `/accounts/${s.a.id}`, { name: "x" }, {})).status).toBe(403); // no Origin / Sec-Fetch-Site at all
    expect((await s.call("GET", "/finance/snapshot")).json.data.accounts).toHaveLength(2);
  });
  it("accepts same-origin writes (Origin or Sec-Fetch-Site)", async () => {
    const s = setup();
    const body = { name: "A1", type: "Bank", purpose: "other", openingBalance: 0 };
    expect((await s.call("POST", "/accounts", body, { Origin: "http://localhost" })).status).toBe(201);
    expect((await s.call("POST", "/accounts", { ...body, name: "A2" }, { "Sec-Fetch-Site": "same-origin" })).status).toBe(201);
  });
});

describe("API v1: input validation", () => {
  it("returns 400 with per-field fix messages and writes nothing", async () => {
    const s = await seeded();
    const before = s.fake.calls.length;
    const r = await s.call("POST", "/transactions", { date: "2026-02-30", kind: "expense", amount: -5, accountId: "nope", category: "Food", subcategory: "", note: "x", extra: 1 });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe("invalid_input");
    expect(Object.keys(r.json.error.fields).sort()).toEqual(["accountId", "amount", "date", "extra"]);
    expect(r.json.error.fields.date).toMatch(/YYYY-MM-DD/);
    expect(r.json.error.fields.amount).toMatch(/between 1 and/);
    expect(s.fake.calls.length).toBe(before);
  });
  it("cross-field rules: transfer needs a different destination; an expense without a category is Uncategorized", async () => {
    const s = await seeded();
    const base = { date: "2026-12-05", amount: 5, accountId: s.a.id, subcategory: "", note: "" };
    expect((await s.call("POST", "/transactions", { ...base, kind: "transfer", category: "" })).json.error.fields.toAccountId).toMatch(/destination/i);
    expect((await s.call("POST", "/transactions", { ...base, kind: "transfer", category: "", toAccountId: s.a.id })).json.error.fields.toAccountId).toMatch(/differ/i);
    expect((await s.call("POST", "/transactions", { ...base, kind: "expense", category: "" })).json.data.category).toBe("Uncategorized");
    expect((await s.call("POST", "/transactions", { ...base, kind: "expense", category: "Food", toAccountId: s.b.id })).status).toBe(400);
  });
  it("rejects wrong types, empty patches, bad month, oversized text and invalid thresholds", async () => {
    const s = await seeded();
    expect((await s.call("POST", "/accounts", { name: 5, type: "Bank", purpose: "other", openingBalance: "0" })).status).toBe(400);
    expect((await s.call("PATCH", `/accounts/${s.a.id}`, {})).json.error.fields._).toMatch(/at least one/i);
    expect((await s.call("PUT", "/budgets", { month: "2026-13", category: "Food", amount: 1 })).status).toBe(400);
    expect((await s.call("POST", "/accounts", { name: "x".repeat(81), type: "Bank", purpose: "other", openingBalance: 0 })).status).toBe(400);
    expect((await s.call("POST", "/accounts", { name: "Big", type: "Bank", purpose: "other", openingBalance: Number.MAX_SAFE_INTEGER })).status).toBe(400);
    const bad = await s.call("PATCH", "/settings", { financeHealth: { minDays: -1 } });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.json.error.fields).some((k) => k.startsWith("financeHealth."))).toBe(true);
    expect((await s.call("PATCH", "/settings", { prefs: { timezone: "Asia/Jakarta" } })).status).toBe(400); // incomplete prefs
  });
  it("invalid JSON is 400, wrong content type is 415, oversized body is 413 (declared or streamed)", async () => {
    const s = setup();
    expect((await s.call("POST", "/accounts", "{not json")).status).toBe(400);
    const wrongType = await handleApi(new Request("http://localhost/api/v1/accounts", { method: "POST", headers: { Origin: "http://localhost", "Content-Type": "text/plain" }, body: "{}" }), s.deps);
    expect(wrongType.status).toBe(415);
    const big = JSON.stringify({ name: "x".repeat(MAX_BODY_BYTES + 10), type: "Bank", purpose: "other", openingBalance: 0 });
    expect((await s.call("POST", "/accounts", big)).status).toBe(413);
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
    const streamed = await handleApi(new Request("http://localhost/api/v1/accounts", { method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: stream, duplex: "half" } as RequestInit), s.deps);
    expect(streamed.status).toBe(413);
  });
  it("unknown endpoint is 404 and wrong method is 405 with Allow", async () => {
    const s = setup();
    expect((await s.call("GET", "/nope")).status).toBe(404);
    const r = await s.call("DELETE", "/finance/snapshot");
    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET");
  });
});

describe("API v1: behaviour", () => {
  it("transfer with the same key twice is recorded once and balances do not double", async () => {
    const s = await seeded();
    const body = { date: "2026-12-05", kind: "transfer", amount: 300_000, accountId: s.a.id, toAccountId: s.b.id, category: "", subcategory: "", note: "t", opId: OP };
    const r1 = await s.call("POST", "/transactions", body);
    const r2 = await s.call("POST", "/transactions", body);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r2.json.data.id).toBe(r1.json.data.id);
    const snap = (await s.call("GET", "/finance/snapshot")).json.data;
    expect(snap.transactions).toHaveLength(1);
    expect(s.fake.tbl("transactions")).toHaveLength(2);
    const dup = await s.call("POST", "/transactions", { ...body, amount: 1 });
    expect(dup.status).toBe(409);
  });
  it("cancel transfer via DELETE, twice is harmless", async () => {
    const s = await seeded();
    const t = (await s.call("POST", "/transactions", { date: "2026-12-05", kind: "transfer", amount: 5, accountId: s.a.id, toAccountId: s.b.id, category: "", subcategory: "", note: "", opId: OP })).json.data;
    expect((await s.call("DELETE", `/transactions/${t.id}`)).status).toBe(200);
    expect((await s.call("DELETE", `/transactions/${t.id}`)).status).toBe(200);
    expect((await s.call("GET", "/finance/snapshot")).json.data.transactions).toEqual([]);
  });
  it("error mapping: 404 / 409 / 422, with no SQL in the body", async () => {
    const s = await seeded();
    expect((await s.call("PATCH", "/accounts/00000000-0000-4000-8000-0000000fffff", { name: "x" })).status).toBe(404);
    expect((await s.call("POST", "/accounts", { name: "bca", type: "Bank", purpose: "other", openingBalance: 0 })).status).toBe(409);
    const r = await s.call("POST", "/transactions", { date: "2026-12-05", kind: "expense", amount: 5, accountId: s.a.id, category: "Missing", subcategory: "", note: "" });
    expect(r.status).toBe(422);
    const f = setup({ failOn: { "accounts.insert": { code: "XX000", message: 'relation "public.secret" does not exist' } } });
    const e = await f.call("POST", "/accounts", { name: "x", type: "Bank", purpose: "other", openingBalance: 0 });
    expect(e.status).toBe(503);
    expect(e.text).not.toMatch(/relation|secret|XX000/);
  });
  it("every response is private and uncached", async () => {
    const s = await seeded();
    for (const r of [await s.call("GET", "/finance/snapshot"), await s.call("GET", "/nope"), await s.call("POST", "/accounts", {})]) {
      expect(r.res.headers.get("cache-control")).toMatch(/no-store/);
      expect(r.res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
  it("settings round trip", async () => {
    const s = setup();
    expect((await s.call("GET", "/settings")).json.data).toEqual({});
    const prefs = { timezone: "Asia/Jakarta", dateFormat: "dmy", currency: "IDR", density: "padat", autosave: true, backupSchedule: "mingguan", aiEnabled: false, aiScope: { tx: false, task: false, jr: false, hab: false } };
    const r = await s.call("PATCH", "/settings", { prefs });
    expect(r.status).toBe(200);
    expect(r.json.data.prefs).toEqual(prefs);
  });
  it("setup/defaults creates what is missing once and is idempotent", async () => {
    const s = setup();
    const r1 = await s.call("POST", "/setup/defaults");
    expect(r1.status).toBe(201);
    expect(r1.json.data.accountCreated).toBe(true);
    expect(r1.json.data.categoriesCreated).toBe(10);
    const r2 = await s.call("POST", "/setup/defaults");
    expect(r2.json.data).toEqual({ categoriesCreated: 0, accountCreated: false });
    const snap = (await s.call("GET", "/finance/snapshot")).json.data;
    expect(snap.accounts).toHaveLength(1);
    expect(snap.categories).toHaveLength(10);
    expect(snap.transactions).toEqual([]); // no sample data
    // an archived-but-existing account counts as "has accounts": nothing is recreated
    await s.call("PATCH", `/accounts/${snap.accounts[0].id}`, { archived: true });
    expect((await s.call("POST", "/setup/defaults")).json.data.accountCreated).toBe(false);
  });
  it("setup/defaults does not touch existing categories and respects a user's rename", async () => {
    const s = setup();
    await s.call("POST", "/categories", { name: "Food & Drink", kind: "expense", subcategories: [], essential: false, fixed: false, debt: false });
    const r = await s.call("POST", "/setup/defaults");
    expect(r.json.data.categoriesCreated).toBe(9);
    const food = (await s.call("GET", "/finance/snapshot")).json.data.categories.find((c: { name: string }) => c.name === "Food & Drink");
    expect(food.essential).toBe(false);
  });
});
