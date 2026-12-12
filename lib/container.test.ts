import { describe, expect, it } from "vitest";
import { createContainer } from "./container";
import { apiFetchFor } from "./testing/harness";
import { createFakeSupabase } from "./testing/fake-supabase";
import { createSupabaseSlice } from "./adapters/supabase";
import { createSeed } from "./adapters/memory/seed";
import { loadSnapshot } from "./repositories";

describe("createContainer", () => {
  it("defaults to memory with the sample snapshot", async () => {
    const c = createContainer();
    expect(c.mode).toBe("memory");
    expect(c.initial.accounts.length).toBeGreaterThan(0);
    expect((await c.repositories.accounts.list()).length).toBe(c.initial.accounts.length);
  });
  it("supabase mode requires a server-loaded snapshot (no silent sample fallback)", () => {
    expect(() => createContainer({ mode: "supabase" })).toThrow(/snapshot/i);
  });
  it("supabase mode: Finance + settings go over HTTP; every other module stays in memory and never touches the network", async () => {
    const fake = createFakeSupabase();
    const { settings, ...finance } = createSupabaseSlice(fake.client);
    const urls: string[] = [];
    const inner = apiFetchFor({ userId: "u", finance, settings });
    const spy = (async (u: RequestInfo | URL, i?: RequestInit) => { urls.push(`${i?.method ?? "GET"} ${new URL(String(u)).pathname}`); return inner(u, i); }) as typeof fetch;
    const initial = { ...createSeed(), accounts: [], transactions: [], categories: [], budgets: [], bills: [] };
    const c = createContainer({ mode: "supabase", initial, fetch: spy, base: "http://localhost/api/v1" });
    expect(c.initial).toBe(initial);

    // Slice 1 -> HTTP; ONE snapshot request serves all six list() calls of loadSnapshot.
    const a = await c.repositories.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 5 });
    const snap = await loadSnapshot(c.repositories);
    expect(snap.accounts.map((x) => x.id)).toEqual([a.id]);
    expect(urls.filter((u) => u === "GET /api/v1/finance/snapshot")).toHaveLength(1);

    // Other modules: sample data in memory, no requests.
    const before = urls.length;
    const task = await c.repositories.tasks.create({ title: "x", description: "", status: "Not started", priority: "Low", area: "Work", startDate: "", dueDate: "" });
    await c.repositories.habits.list();
    await c.repositories.goals.list();
    expect((await c.repositories.tasks.list()).some((t) => t.id === task.id)).toBe(true);
    expect(urls.length).toBe(before);
    expect(snap.habits.length).toBeGreaterThan(0);
    // The sample finance data of the seed must NOT leak into supabase mode.
    expect(snap.transactions).toEqual([]);
  });
  it("a failed save surfaces as an error and is never reported as saved", async () => {
    const down = (async () => { throw new TypeError("network"); }) as typeof fetch;
    const initial = { ...createSeed(), accounts: [], transactions: [], categories: [], budgets: [], bills: [] };
    const c = createContainer({ mode: "supabase", initial, fetch: down, base: "http://localhost/api/v1" });
    await expect(c.repositories.accounts.create({ name: "x", type: "Bank", purpose: "other", openingBalance: 0 })).rejects.toThrow(/nothing was saved/i);
    await expect(c.repositories.workspace.update({ prefs: { ...initial.workspace.prefs, density: "padat" } })).rejects.toThrow(/nothing was saved/i);
  });
  it("401 from the server calls onUnauthenticated and throws", async () => {
    const initial = { ...createSeed(), accounts: [] };
    let called = 0;
    const c = createContainer({ mode: "supabase", initial, fetch: apiFetchFor(null), base: "http://localhost/api/v1", onUnauthenticated: () => { called++; } });
    await expect(c.repositories.accounts.create({ name: "x", type: "Bank", purpose: "other", openingBalance: 0 })).rejects.toThrow(/session/i);
    expect(called).toBe(1);
  });
});
