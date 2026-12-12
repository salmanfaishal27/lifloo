/** Perakitan tes: tiga cara mendapatkan repository Finance + Workspace yang harus berperilaku sama. */
import { createHttpFinance } from "../adapters/http";
import { createHybridWorkspace } from "../adapters/hybrid-workspace";
import { createMemoryRepositories } from "../adapters/memory";
import { createSeed } from "../adapters/memory/seed";
import { createSupabaseSlice } from "../adapters/supabase";
import { handleApi, type ApiContext } from "../api/router";
import type { FinanceRepositories, WorkspaceRepository } from "../repositories";
import { createFakeSupabase, type FakeOptions } from "./fake-supabase";

export interface Harness {
  name: string;
  repos: FinanceRepositories;
  workspace: WorkspaceRepository;
  /** Hanya untuk adapter database: akses ke fake (untuk menyuntik data/menghitung baris). */
  fake?: ReturnType<typeof createFakeSupabase>;
}

export function emptyMemory() {
  const seed = createSeed();
  return createMemoryRepositories({ ...seed, accounts: [], transactions: [], categories: [], budgets: [], bills: [] });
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
  const fetchImpl = apiFetchFor({ userId: "u", finance, settings });
  const http = createHttpFinance({ fetch: fetchImpl, base: "http://localhost/api/v1" });
  return { name: "http→api→supabase(fake)", repos: http.repos, workspace: createHybridWorkspace(http.settings, emptyMemory().workspace), fake };
}
