import { describe, expect, it } from "vitest";
import { createContainer } from "./container";
import { apiFetchFor } from "./testing/harness";
import { createFakeSupabase } from "./testing/fake-supabase";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "./adapters/supabase";
import { createSeed } from "./adapters/memory/seed";
import { loadSnapshot } from "./repositories";
import { NotConnectedError } from "./repositories/errors";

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
  it("supabase mode: Finance, Settings and slice 2 go over HTTP; unconnected modules are empty, refuse writes and never touch the network", async () => {
    const fake = createFakeSupabase();
    const { settings, ...finance } = createSupabaseSlice(fake.client);
    const urls: string[] = [];
    const inner = apiFetchFor({ userId: "u", finance, settings, life: createSupabaseLife(fake.client), activities: createSupabaseActivities(fake.client) });
    const spy = (async (u: RequestInfo | URL, i?: RequestInit) => { urls.push(`${i?.method ?? "GET"} ${new URL(String(u)).pathname}`); return inner(u, i); }) as typeof fetch;
    const initial = { ...createSeed(), accounts: [], transactions: [], categories: [], budgets: [], bills: [], habits: [], checkins: [], goals: [], journal: [], assets: [], health: { weight: [], sleep: [], water: 0, exercise: [] } };
    const c = createContainer({ mode: "supabase", initial, fetch: spy, base: "http://localhost/api/v1" });
    expect(c.initial).toBe(initial);

    // Slice 1 -> HTTP; ONE snapshot request serves all six list() calls of loadSnapshot.
    const a = await c.repositories.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 5 });
    const snap = await loadSnapshot(c.repositories);
    expect(snap.accounts.map((x) => x.id)).toEqual([a.id]);
    expect(urls.filter((u) => u === "GET /api/v1/finance/snapshot")).toHaveLength(1);
    // Slice 2: the six list()/get() calls of loadSnapshot share ONE request; nothing from the sample seed leaks in.
    expect(urls.filter((u) => u === "GET /api/v1/life/snapshot")).toHaveLength(1);
    expect(snap.habits).toEqual([]);
    expect(snap.goals).toEqual([]);
    expect(snap.journal).toEqual([]);
    expect(snap.assets).toEqual([]);
    expect(snap.health).toEqual({ weight: [], sleep: [], water: 0, exercise: [] });
    const hb = await c.repositories.habits.create({ name: "Run", days: [1], target: "x", kind: "bangun" });
    expect((await c.repositories.habits.list()).map((x) => x.id)).toEqual([hb.id]);
    expect(urls).toContain("POST /api/v1/habits");

    // Activities (tasks + inbox): the two list() calls of loadSnapshot share ONE request; writes go over HTTP.
    expect(urls.filter((u) => u === "GET /api/v1/activities/snapshot")).toHaveLength(1);
    expect(snap.tasks).toEqual([]);
    expect(snap.inbox).toEqual([]);
    const tk = await c.repositories.tasks.create({ title: "x", description: "", status: "Not started", priority: "Low", area: "Work", startDate: "", dueDate: "" });
    expect(urls).toContain("POST /api/v1/tasks");
    expect((await c.repositories.tasks.list()).map((x) => x.id)).toEqual([tk.id]);

    // Unconnected modules (agenda, Knowledge, Growth): empty reads, writes refuse, no requests at all.
    const before = urls.length;
    expect(await c.repositories.notes.list()).toEqual([]);
    expect(await c.repositories.growth.skills()).toEqual([]);
    expect(await c.repositories.agenda.list()).toEqual([]);
    await expect(c.repositories.notes.create({ title: "a", text: "", tags: [], date: "2026-12-12" })).rejects.toBeInstanceOf(NotConnectedError);
    expect(urls.length).toBe(before);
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
