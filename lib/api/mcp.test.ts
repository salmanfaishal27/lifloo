import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decideAccess } from "../auth/guard";
import { createSupabaseActivities, createSupabaseFinance } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { handleMcp } from "./mcp";

const BASE = "https://app.example";
const CLAIMS: Record<string, Record<string, unknown>> = {
  owner: { sub: "u1", role: "authenticated", client_id: "c1" },
  stranger: { sub: "u2", role: "authenticated", client_id: "c1" },
  session: { sub: "u1", role: "authenticated" }, // sesi web biasa, bukan OAuth
};

let fake: ReturnType<typeof createFakeSupabase>;
let rpcs: string[];

function clientFor(token: string): SupabaseClient {
  return {
    from: (t: string) => fake.client.from(t),
    rpc: async (name: string) => {
      rpcs.push(name);
      return { data: token === "owner", error: null };
    },
    auth: {
      getClaims: async () => CLAIMS[token]
        ? { data: { claims: CLAIMS[token] }, error: null }
        : { data: null, error: new Error("bad jwt") },
    },
  } as unknown as SupabaseClient;
}

const send = (token: string | null, method: string, params: unknown = {}) =>
  handleMcp(new Request(`${BASE}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), { clientFor, baseUrl: BASE });

async function result(res: Response) {
  const body = await res.text();
  const json = body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
  return JSON.parse(json).result;
}
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await result(await send("owner", "tools/call", { name, arguments: args }));
  expect(r.isError ?? false).toBe(false);
  return JSON.parse(r.content[0].text);
}

beforeEach(async () => {
  fake = createFakeSupabase();
  rpcs = [];
  const finance = createSupabaseFinance(fake.client);
  await finance.categories.create({ name: "Uncategorized", kind: "expense", subcategories: [], essential: false, fixed: false, debt: false });
  await finance.categories.create({ name: "Food", kind: "expense", subcategories: ["Coffee"], essential: true, fixed: false, debt: false });
  const acc = await finance.accounts.create({ name: "Cash", type: "Cash", purpose: "other", openingBalance: 100000 });
  const tx = { kind: "expense" as const, accountId: acc.id, subcategory: "", note: "" };
  await finance.transactions.create({ ...tx, date: "2026-12-10", amount: 5000, category: "Food" });
  await finance.transactions.create({ ...tx, date: "2026-12-11", amount: 7000, category: "Uncategorized" });
  const { tasks } = createSupabaseActivities(fake.client);
  const base = { description: "", priority: "Medium" as const, area: "", startDate: "", dueDate: "" };
  await tasks.create({ ...base, title: "Open one", status: "Not started" });
  await tasks.create({ ...base, title: "Finished", status: "Done" });
});

describe("MCP auth", () => {
  it("401 with resource metadata pointer when unauthenticated", async () => {
    const res = await send(null, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe(`Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/api/mcp"`);
  });
  it("401 invalid_token for a bad token and for a non-OAuth session token", async () => {
    for (const t of ["garbage", "session"]) {
      const res = await send(t, "tools/list");
      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    }
    expect(rpcs).toEqual([]);
  });
  it("403 for an account that is not on the allowlist", async () => {
    expect((await send("stranger", "tools/call", { name: "list_accounts", arguments: {} })).status).toBe(403);
  });
  it("lets the MCP and metadata paths past the login redirect, but not the consent page", () => {
    const env = { NODE_ENV: "production", AUTH_MODE: "supabase", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" };
    const go = (pathname: string, search = "") => decideAccess({ env, pathname, search, hasSupabaseSession: false });
    for (const p of ["/api/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"]) expect(go(p)).toEqual({ type: "next" });
    expect(go("/oauth/consent", "?authorization_id=abc")).toEqual({ type: "redirect", to: `/login?next=${encodeURIComponent("/oauth/consent?authorization_id=abc")}` });
  });
});

describe("MCP tools", () => {
  it("offers exactly four read-only tools", async () => {
    const { tools } = await result(await send("owner", "tools/list"));
    expect(tools.map((t: { name: string }) => t.name).sort()).toEqual(["list_accounts", "list_categories", "list_open_tasks", "list_transactions"]);
    expect(tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint)).toBe(true);
  });
  it("list_accounts", async () => {
    expect(await call("list_accounts")).toEqual([expect.objectContaining({ name: "Cash", type: "Cash" })]);
  });
  it("list_categories", async () => {
    expect(await call("list_categories")).toContainEqual({ name: "Food", kind: "expense", subcategories: ["Coffee"] });
  });
  it("list_transactions: newest first, limit, uncategorized filter", async () => {
    const one = await call("list_transactions", { limit: 1 });
    expect(one.hasMore).toBe(true);
    expect(one.transactions).toEqual([expect.objectContaining({ amount: 7000, account: "Cash" })]);
    const un = await call("list_transactions", { uncategorized: true });
    expect(un.transactions.map((t: { category: string }) => t.category)).toEqual(["Uncategorized"]);
  });
  it("rejects a limit above the bound", async () => {
    const r = await result(await send("owner", "tools/call", { name: "list_transactions", arguments: { limit: 1000 } }));
    expect(r?.isError ?? true).toBe(true);
  });
  it("list_open_tasks leaves out done tasks", async () => {
    expect((await call("list_open_tasks")).tasks.map((t: { title: string }) => t.title)).toEqual(["Open one"]);
  });
  it("has no write path: unknown write tools fail and reads change nothing", async () => {
    const before = JSON.stringify(fake.tables);
    const writes = fake.writes.length;
    for (const name of ["create_transaction", "complete_task"]) {
      const r = await result(await send("owner", "tools/call", { name, arguments: {} }));
      expect(r?.isError ?? true).toBe(true);
    }
    for (const name of ["list_accounts", "list_categories", "list_transactions", "list_open_tasks"]) await call(name);
    expect(JSON.stringify(fake.tables)).toBe(before);
    expect(fake.writes.length).toBe(writes);
    expect(new Set(rpcs)).toEqual(new Set(["is_owner"]));
  });
});
