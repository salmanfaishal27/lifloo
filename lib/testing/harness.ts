/** Perakitan tes: tiga cara mendapatkan repository Finance + Workspace yang harus berperilaku sama. */
import { createHttpActivities, createHttpFinance, createHttpLife } from "../adapters/http";
import { createHybridWorkspace } from "../adapters/hybrid-workspace";
import { createMemoryRepositories } from "../adapters/memory";
import { createSeed } from "../adapters/memory/seed";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "../adapters/supabase";
import { handleApi, type ApiContext } from "../api/router";
import type { FinanceRepositories, Repositories, WorkspaceRepository } from "../repositories";
import { createFakeSupabase, type FakeOptions } from "./fake-supabase";

export interface Harness {
  name: string;
  repos: FinanceRepositories;
  workspace: WorkspaceRepository;
  /** Hanya untuk adapter database: akses ke fake (untuk menyuntik data/menghitung baris). */
  fake?: ReturnType<typeof createFakeSupabase>;
}

export function emptyMemory(deps: { today?: () => string } = {}) {
  const seed = createSeed();
  return createMemoryRepositories({
    ...seed, accounts: [], transactions: [], categories: [], budgets: [], bills: [],
    tasks: [], inbox: [], agenda: [], habits: [], checkins: [], goals: [], journal: [], assets: [], health: { weight: [], sleep: [], water: 0, exercise: [] },
  }, deps);
}

export function makeMemory(): Harness {
  const m = emptyMemory();
  return { name: "memory", repos: m, workspace: m.workspace };
}

let seq = 0;
const ids = () => `aaaaaaaa-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

export function makeSupabase(opts?: FakeOptions): Harness {
  const fake = createFakeSupabase(opts);
  const slice = createSupabaseSlice(fake.client, { newId: ids, today: () => "2026-12-13" });
  const { settings, ...repos } = slice;
  return { name: "supabase(fake)", repos, workspace: createHybridWorkspace(settings, emptyMemory().workspace), fake };
}

export function apiFetchFor(ctx: ApiContext | null, extraHeaders: Record<string, string> = { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" }): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
    const req = new Request(String(input), { method: init?.method, body: init?.body as BodyInit | undefined, headers });
    return handleApi(req, { getContext: async () => ctx });
  }) as typeof fetch;
}

export function makeHttp(): Harness {
  const fake = createFakeSupabase();
  const slice = createSupabaseSlice(fake.client, { newId: ids, today: () => "2026-12-13" });
  const { settings, ...finance } = slice;
  const life = createSupabaseLife(fake.client, { newId: ids, today: () => "2026-12-13" });
  const fetchImpl = apiFetchFor({ userId: "u", finance, settings, life, activities: createSupabaseActivities(fake.client, { newId: ids, today: () => "2026-12-13" }) });
  const http = createHttpFinance({ fetch: fetchImpl, base: "http://localhost/api/v1" });
  return { name: "http→api→supabase(fake)", repos: http.repos, workspace: createHybridWorkspace(http.settings, emptyMemory().workspace), fake };
}

/* ---------------- slice 2 (Habits, Goals, Journal, Health, Assets) ---------------- */
export type LifeRepos = Pick<Repositories, "habits" | "checkins" | "goals" | "journal" | "assets" | "health">;
export interface LifeHarness {
  name: string;
  repos: LifeRepos;
  fake?: ReturnType<typeof createFakeSupabase>;
}
export const LIFE_TODAY = "2026-12-13";

export function makeLifeMemory(): LifeHarness {
  return { name: "memory", repos: emptyMemory() };
}
export function makeLifeSupabase(opts?: FakeOptions): LifeHarness {
  const fake = createFakeSupabase(opts);
  return { name: "supabase(fake)", repos: createSupabaseLife(fake.client, { newId: ids, today: () => LIFE_TODAY }), fake };
}
export function makeLifeHttp(opts?: FakeOptions): LifeHarness {
  const fake = createFakeSupabase(opts);
  const slice = createSupabaseSlice(fake.client, { newId: ids, today: () => LIFE_TODAY });
  const { settings, ...finance } = slice;
  const life = createSupabaseLife(fake.client, { newId: ids, today: () => LIFE_TODAY });
  const http = createHttpLife({ fetch: apiFetchFor({ userId: "u", finance, settings, life, activities: createSupabaseActivities(fake.client, { newId: ids, today: () => LIFE_TODAY }) }), base: "http://localhost/api/v1", newId: ids });
  return { name: "http→api→supabase(fake)", repos: http.repos, fake };
}

/* ---------------- Activities (tugas, subtugas, inbox) + pembayaran tagihan ---------------- */
export type ActRepos = Pick<Repositories, "tasks" | "inbox" | "agenda" | "bills" | "accounts" | "categories" | "transactions">;
export interface ActHarness {
  name: string;
  repos: ActRepos;
  fake?: ReturnType<typeof createFakeSupabase>;
}
export const ACT_TODAY = "2026-12-13";
export function makeActMemory(): ActHarness {
  return { name: "memory", repos: emptyMemory({ today: () => ACT_TODAY }) };
}
export function makeActSupabase(opts?: FakeOptions): ActHarness {
  const fake = createFakeSupabase({ today: ACT_TODAY, ...opts });
  const { settings, ...finance } = createSupabaseSlice(fake.client, { newId: ids, today: () => ACT_TODAY });
  void settings;
  return { name: "supabase(fake)", repos: { ...finance, ...createSupabaseActivities(fake.client, { newId: ids, today: () => ACT_TODAY }) }, fake };
}
export function makeActHttp(opts?: FakeOptions): ActHarness {
  const fake = createFakeSupabase({ today: ACT_TODAY, ...opts });
  const slice = createSupabaseSlice(fake.client, { newId: ids, today: () => ACT_TODAY });
  const { settings, ...finance } = slice;
  const life = createSupabaseLife(fake.client, { newId: ids, today: () => ACT_TODAY });
  const activities = createSupabaseActivities(fake.client, { newId: ids, today: () => ACT_TODAY });
  const f = apiFetchFor({ userId: "u", finance, settings, life, activities });
  const fin = createHttpFinance({ fetch: f, base: "http://localhost/api/v1", newId: ids });
  const act = createHttpActivities({ fetch: f, base: "http://localhost/api/v1", newId: ids });
  return { name: "http→api→supabase(fake)", repos: { ...fin.repos, ...act.repos }, fake };
}
