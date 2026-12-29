import { describe, expect, it } from "vitest";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { createFakeSupabase, FAKE_USER } from "../testing/fake-supabase";
import { handleApi, type ApiContext } from "./router";

function setup() {
  const fake = createFakeSupabase();
  const { settings, ...finance } = createSupabaseSlice(fake.client, { today: () => "2026-12-13" });
  const ctx: ApiContext = { userId: "u1", finance, settings, life: createSupabaseLife(fake.client, { today: () => "2026-12-13" }), activities: createSupabaseActivities(fake.client, { today: () => "2026-12-13" }) };
  let authed: ApiContext | null = ctx;
  const get = async (path: string) => {
    const res = await handleApi(new Request(`http://localhost/api/v1${path}`), { getContext: async () => authed });
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null };
  };
  return { fake, finance, get, signOut: () => { authed = null; } };
}

async function seeded() {
  const s = setup();
  const a = await s.finance.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 });
  const b = await s.finance.accounts.create({ name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 0 });
  await s.finance.categories.create({ name: "Food", kind: "expense", subcategories: [], essential: true, fixed: false, debt: false });
  for (let i = 0; i < 25; i++) {
    await s.finance.transactions.create({ date: `2026-1${i % 2}-${String(1 + (i % 9)).padStart(2, "0")}`, kind: "expense", amount: 1000 + i, accountId: a.id, category: "Food", subcategory: "", note: `n${i}` });
  }
  await s.finance.transactions.create({ date: "2026-12-02", kind: "transfer", amount: 5000, accountId: a.id, toAccountId: b.id, category: "", subcategory: "", note: "tr" });
  return { ...s, a, b };
}

describe("GET /api/v1/transactions", () => {
  it("401 without a session, nothing read", async () => {
    const s = await seeded();
    s.fake.calls.length = 0;
    s.signOut();
    const r = await s.get("/transactions?limit=10");
    expect(r.status).toBe(401);
    expect(s.fake.calls).toEqual([]);
  });

  it("returns a no-store page with a cursor, walks to the end, 26 unique items", async () => {
    const s = await seeded();
    const first = await s.get("/transactions?limit=10");
    expect(first.status).toBe(200);
    expect(first.res.headers.get("cache-control")).toContain("no-store");
    expect(first.json.data.items).toHaveLength(10);
    expect(first.json.data.nextCursor).toBe("10");
    const ids = new Set<string>(first.json.data.items.map((t: { id: string }) => t.id));
    let cursor = first.json.data.nextCursor as string | null;
    while (cursor) {
      const p = await s.get(`/transactions?limit=10&cursor=${cursor}`);
      p.json.data.items.forEach((t: { id: string }) => ids.add(t.id));
      cursor = p.json.data.nextCursor;
    }
    expect(ids.size).toBe(26);
  });

  it("default limit applies and the limit is capped at 500", async () => {
    const s = await seeded();
    expect((await s.get("/transactions")).json.data.items).toHaveLength(26);
    expect((await s.get("/transactions?limit=500")).status).toBe(200);
    for (const q of ["id=x", `text=${"x".repeat(101)}`]) expect((await s.get(`/transactions?${q}`)).status).toBe(400);
    const bad = await s.get("/transactions?limit=501");
    expect(bad.status).toBe(400);
    expect(bad.json.error.fields.limit).toBeTruthy();
  });

  it.each([
    ["limit=0"], ["limit=-1"], ["limit=abc"], ["limit=1.5"], ["from=2026-02-30"], ["from=26-1-1"], ["to=nope"], ["from=2026-12-05&to=2026-12-01"],
    ["cursor=-5"], ["cursor=x"], ["accountId=not-a-uuid"], ["kind=bogus"], ["category="], ["limit=5&limit=6"], ["foo=1"], ["owner_id=" + FAKE_USER],
  ])("rejects invalid query %s with 400 and fields", async (qs) => {
    const s = await seeded();
    const r = await s.get(`/transactions?${qs}`);
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe("invalid_input");
  });

  it("filters by range, account (incl. transfer destination), kind", async () => {
    const s = await seeded();
    const r = await s.get("/transactions?from=2026-12-01&to=2026-12-31&limit=100");
    expect(r.json.data.items.every((t: { date: string }) => t.date.startsWith("2026-12"))).toBe(true);
    const byB = await s.get(`/transactions?accountId=${s.b.id}`);
    expect(byB.json.data.items).toHaveLength(1);
    expect(byB.json.data.items[0].kind).toBe("transfer");
    expect((await s.get("/transactions?kind=expense&limit=100")).json.data.items).toHaveLength(25);
  });

  it("is owner-scoped: rows of another owner never appear", async () => {
    const s = await seeded();
    s.fake.tbl("transactions").push({ id: "zz", owner_id: "22222222-2222-4222-8222-222222222222", tx_date: "2026-12-09", type: "expense", account_id: s.a.id, amount: 1, note: "intruder", archived_at: null, created_at: "2026-12-09T00:00:00Z" });
    const r = await s.get("/transactions?limit=500");
    expect(r.json.data.items.some((t: { note: string }) => t.note === "intruder")).toBe(false);
  });

  it("a non-GET method on the same path stays routed (POST exists), PUT is 405", async () => {
    const s = await seeded();
    const res = await handleApi(new Request("http://localhost/api/v1/transactions", { method: "PUT" }), { getContext: async () => null });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toContain("GET");
    expect(s).toBeTruthy();
  });
});

describe("GET /api/v1/finance/snapshot?since=", () => {
  it("windowed: fewer transactions, same balances, history metadata; invalid since -> 400; no since = default window (never the full history)", async () => {
    const s = await seeded();
    // Referensi "penuh" = since jauh di masa lalu; tanpa since TIDAK boleh memuat seluruh riwayat (Error 1102 di Worker).
    const full = (await s.get("/finance/snapshot?since=2000-01-01")).json.data;
    expect(full.history.truncated).toBe(false);
    const dflt = (await s.get("/finance/snapshot")).json.data;
    expect(dflt.history).toBeDefined();
    expect(dflt.history.windowStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const w = (await s.get("/finance/snapshot?since=2026-12-01")).json.data;
    expect(w.transactions.length).toBeLessThan(full.transactions.length);
    expect(w.history.truncated).toBe(true);
    const bal = (acc: { id: string; openingBalance: number }, txs: { kind: string; accountId: string; toAccountId?: string; amount: number }[]) =>
      txs.reduce((b, t) => (t.kind === "income" && t.accountId === acc.id ? b + t.amount : t.kind === "expense" && t.accountId === acc.id ? b - t.amount
        : t.kind === "transfer" ? b - (t.accountId === acc.id ? t.amount : 0) + (t.toAccountId === acc.id ? t.amount : 0) : b), acc.openingBalance);
    for (const a of full.accounts) expect(bal(w.accounts.find((x: { id: string }) => x.id === a.id), w.transactions)).toBe(bal(a, full.transactions));
    expect((await s.get("/finance/snapshot?since=bad")).status).toBe(400);
    expect((await s.get("/finance/snapshot?x=1")).status).toBe(400);
    expect((await s.get("/life/snapshot?checkinsSince=zzz")).status).toBe(400);
  });
});
