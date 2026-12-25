import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decideAccess } from "../auth/guard";
import { createSupabaseActivities, createSupabaseFinance } from "../adapters/supabase";
import { createFakeSupabase } from "../testing/fake-supabase";
import { handleMcp } from "./mcp";
import { WRITE_TOOLS } from "./mcp-write";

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
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push(name);
      return name === "is_owner" ? { data: token === "owner", error: null } : fake.client.rpc(name, args);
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
  expect(r.isError ?? false, `${name}: ${r.content[0].text}`).toBe(false);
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
  it("marks reads and writes, and offers nothing that deletes or archives", async () => {
    const { tools } = await result(await send("owner", "tools/list"));
    type T = { name: string; annotations: { readOnlyHint: boolean } };
    const names = (ro: boolean) => (tools as T[]).filter((t) => t.annotations.readOnlyHint === ro).map((t) => t.name).sort();
    expect(names(true)).toEqual(["list_accounts", "list_categories", "list_open_tasks", "list_records", "list_transactions"]);
    expect(names(false)).toEqual(WRITE_TOOLS.map((t) => t.name).sort());
    expect((tools as T[]).filter((t) => /delete|remove|archive|unpay/.test(t.name))).toEqual([]);
    expect(WRITE_TOOLS.map((t) => t.method).filter((m) => !["POST", "PATCH", "PUT"].includes(m))).toEqual([]);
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
  it("read tools change nothing", async () => {
    // Tiruan membuat array kosong saat tabel pertama kali dibaca: abaikan tabel kosong.
    const dump = () => JSON.stringify(Object.entries(fake.tables).filter(([, v]) => v.length).sort());
    const before = dump();
    for (const name of ["list_accounts", "list_categories", "list_transactions", "list_open_tasks"]) await call(name);
    for (const type of ["bills", "budgets", "debts", "savings", "habits", "goals", "journal", "assets", "health", "agenda", "inbox", "done_tasks", "settings"]) await call("list_records", { type });
    expect(dump()).toBe(before);
    expect(new Set(rpcs)).toEqual(new Set(["is_owner"]));
  });
});

describe("MCP write tools", () => {
  const archived = () => Object.values(fake.tables).flat().filter((r) => r.archived_at).length;
  const sizes = () => Object.fromEntries(Object.entries(fake.tables).map(([k, v]) => [k, v.length]));

  it("every tool works end to end, without deleting or archiving", async () => {
    const used = new Set<string>();
    const w = (name: string, args: Record<string, unknown>) => { used.add(name); return call(name, args); };
    const before = sizes();
    const cash = (await call("list_accounts"))[0].id;

    const bank = await w("create_account", { name: "Bank", type: "Bank" });
    await w("update_account", { id: bank.id, name: "Bank 2" });
    await w("create_category", { name: "Bills", kind: "expense" });
    await w("add_subcategory", { category: "Bills", name: "Power" });
    await w("update_category", { name: "Bills", fixed: true });
    await w("set_budget", { month: "2026-12", category: "Food", amount: 500000 });

    const tx = await w("add_transaction", { kind: "expense", amount: 12000, accountId: cash, category: "Uncategorized" });
    await w("add_transaction", { kind: "transfer", amount: 1000, accountId: cash, toAccountId: bank.id });
    await w("categorize_uncategorized", { ids: [tx.id], category: "Food" });
    await w("update_transaction", { id: tx.id, note: "lunch" });
    const coffee = await w("add_transaction", { kind: "expense", amount: 300, accountId: cash, category: "Food", subcategory: "Coffee" });
    expect((await w("update_transaction", { id: coffee.id, category: "Bills" })).subcategory).toBe("");

    const bill = await w("create_bill", { name: "Power", amount: 100, dueDate: "2026-12-20", frequency: "Monthly", category: "Bills" });
    await w("update_bill", { id: bill.id, amount: 200 });
    await w("pay_bill", { id: bill.id, accountId: cash, paidOn: "2026-12-13" });
    const debt = await w("create_debt", { name: "Loan", principal: 1000000 });
    await w("update_debt", { id: debt.id, dueDay: 5 });
    const pay = await w("add_transaction", { kind: "expense", amount: 500, accountId: cash, category: "Food" });
    await w("link_debt_payments", { id: debt.id, ids: [pay.id] });
    await w("unlink_debt_payments", { id: debt.id, ids: [pay.id] });
    const target = await w("create_savings_target", { name: "Trip", targetAmount: 1000, accountId: bank.id });
    await w("update_savings_target", { id: target.id, targetAmount: 2000 });

    const task = await w("create_task", { title: "Write", subtasks: [{ title: "draft" }] });
    await w("update_task", { id: task.id, priority: "High" });
    const sub = await w("add_subtask", { id: task.id, title: "send" });
    await w("update_subtask", { id: sub.id, done: true });
    await w("move_subtask", { id: sub.id, dir: "up" });
    await w("complete_task", { id: task.id });
    const note = await w("add_inbox_item", { title: "idea" });
    await w("update_inbox_item", { id: note.id, title: "idea 2" });
    await w("process_inbox_item", { id: note.id });
    const event = await w("create_agenda_item", { date: "2026-12-30", title: "Dentist", time: "09:00" });
    await w("update_agenda_item", { id: event.id, done: true });

    const goal = await w("create_goal", { name: "Fit" });
    await w("update_goal", { id: goal.id, category: "Health" });
    const withStep = await w("add_goal_milestone", { id: goal.id, title: "5k" });
    const two = await w("add_goal_milestone", { id: goal.id, title: "10k" });
    expect(two.milestones.map((m: { title: string }) => m.title)).toEqual(["5k", "10k"]);
    await w("update_goal_milestone", { id: goal.id, milestoneId: withStep.milestones[0].id, done: true });
    await w("add_goal_log", { id: goal.id, text: "started" });
    const habit = await w("create_habit", { name: "Run", goalId: goal.id });
    await w("update_habit", { id: habit.id, days: [1, 3] });
    await w("check_in_habit", { habitId: habit.id, date: "2026-12-13" });

    const entry = await w("create_journal_entry", { text: "Good day" });
    await w("update_journal_entry", { id: entry.id, mood: 4 });
    const asset = await w("create_asset", { name: "Laptop" });
    await w("update_asset", { id: asset.id, estimatedValue: 100 });
    await w("log_health", { logs: [{ kind: "weight", value: 70 }], water: 2 });
    await w("update_settings", { focusRefs: ["a"], links: [["Docs", "https://example.com"]] });

    expect([...used].sort()).toEqual(WRITE_TOOLS.map((t) => t.name).sort());
    expect(archived()).toBe(0);
    for (const [table, n] of Object.entries(before)) expect(sizes()[table]).toBeGreaterThanOrEqual(n);
  });

  it("transactions saved without a category are Uncategorized and can be sorted later, income too", async () => {
    const cash = (await call("list_accounts"))[0].id;
    await call("create_category", { name: "Salary", kind: "income" });
    const income = await call("add_transaction", { kind: "income", amount: 900, accountId: cash });
    const again = await call("add_transaction", { kind: "income", amount: 800, accountId: cash, category: "" });
    const expense = await call("add_transaction", { kind: "expense", amount: 700, accountId: cash });
    expect([income.category, again.category, expense.category]).toEqual(["Uncategorized", "Uncategorized", "Uncategorized"]);
    const cats = (await call("list_categories")) as { name: string; kind: string }[];
    expect(cats.filter((c) => c.name === "Uncategorized").map((c) => c.kind).sort()).toEqual(["expense", "income"]);

    const open = await call("list_transactions", { uncategorized: true, limit: 100 });
    expect(open.transactions.map((t: { id: string }) => t.id)).toEqual(expect.arrayContaining([income.id, again.id, expense.id]));

    // Pemasukan hanya memindahkan baris pemasukan yang masih Uncategorized.
    const moved = await call("categorize_uncategorized", { kind: "income", category: "Salary", ids: [income.id, again.id, expense.id] });
    expect(moved).toEqual({ moved: 2 });
    expect(await call("categorize_uncategorized", { kind: "income", category: "Salary", ids: [income.id] })).toEqual({ moved: 0 });
    expect(await call("categorize_uncategorized", { category: "Food", ids: [expense.id] })).toEqual({ moved: 1 });
  });

  it("rejects what the web API rejects, and fields a tool does not offer", async () => {
    const cash = (await call("list_accounts"))[0].id;
    const tx = (await call("list_transactions", { limit: 1 })).transactions[0];
    const before = JSON.stringify(fake.tables);
    for (const [name, args] of [
      ["add_transaction", { kind: "expense", amount: -5, accountId: cash, category: "Food" }],
      ["update_transaction", { id: tx.id, amount: 1 }],
      ["update_account", { id: cash, openingBalance: 0 }],
      ["update_settings", { links: [["x", "javascript:alert(1)"]] }],
      ["update_settings", { prefs: {} }],
      ["update_task", { id: "../accounts", title: "x" }],
      ["delete_transaction", { id: tx.id }],
    ] as const) {
      const r = await result(await send("owner", "tools/call", { name, arguments: args }));
      expect(r?.isError ?? true, name).toBe(true);
    }
    expect(JSON.stringify(fake.tables)).toBe(before);
  });
});
