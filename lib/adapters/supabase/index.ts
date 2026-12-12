import type { SupabaseClient } from "@supabase/supabase-js";
import { createMemoryRepositories } from "../memory";
import { createSeed } from "../memory/seed";
import { createHybridWorkspace } from "../hybrid-workspace";
import type { FinanceRepositories, Repositories } from "../../repositories";
import { createSupabaseFinance, type SupabaseFinanceDeps } from "./finance";
import { createSupabaseSettings, type SettingsStore } from "./settings";

export { createSupabaseFinance, createSupabaseSettings };
export type { SettingsStore };

export interface SupabaseSlice extends FinanceRepositories {
  settings: SettingsStore;
}

/** Slice 1 (server): Finance + Settings di atas satu klien Supabase per-request. */
export function createSupabaseSlice(client: SupabaseClient, deps?: SupabaseFinanceDeps): SupabaseSlice {
  return { ...createSupabaseFinance(client, deps), settings: createSupabaseSettings(client) };
}

/**
 * Seluruh `Repositories` di server: slice 1 dari database, modul lain tetap data contoh (memory).
 * Dipakai memuat snapshot awal di layout server.
 */
export function createServerRepositories(client: SupabaseClient): Repositories {
  const memory = createMemoryRepositories(createSeed());
  const { settings, ...finance } = createSupabaseSlice(client);
  return { ...memory, ...finance, workspace: createHybridWorkspace(settings, memory.workspace) };
}
