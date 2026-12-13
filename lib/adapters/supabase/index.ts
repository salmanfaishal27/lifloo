import type { SupabaseClient } from "@supabase/supabase-js";
import { createMemoryRepositories } from "../memory";
import { createEmptySeed } from "../memory/seed";
import { createHybridWorkspace } from "../hybrid-workspace";
import { createNotConnectedRepositories, guardLocalWorkspace } from "../not-connected";
import type { FinanceRepositories, Repositories } from "../../repositories";
import { createSupabaseFinance, type SupabaseFinanceDeps } from "./finance";
import { createSupabaseLife, type LifeRepositories, type SupabaseLifeDeps } from "./life";
import { createSupabaseSettings, type SettingsStore } from "./settings";

export { createSupabaseFinance, createSupabaseLife, createSupabaseSettings };
export type { LifeRepositories, SettingsStore, SupabaseLifeDeps };

export interface SupabaseSlice extends FinanceRepositories {
  settings: SettingsStore;
}

/** Slice 1 (server): Finance + Settings di atas satu klien Supabase per-request. */
export function createSupabaseSlice(client: SupabaseClient, deps?: SupabaseFinanceDeps): SupabaseSlice {
  return { ...createSupabaseFinance(client, deps), settings: createSupabaseSettings(client) };
}

/**
 * Seluruh `Repositories` di server: slice 1 (Finance, Settings) + slice 2 (Habits, Goals, Journal, Health, Assets)
 * dari database; modul lain (Tugas/Inbox/Agenda, Knowledge, Growth, Top 3, Links) KOSONG dan menolak tulis
 * (NotConnectedError) — tidak pernah data contoh.
 * Dipakai memuat snapshot awal di layout server.
 */
export function createServerRepositories(client: SupabaseClient): Repositories {
  const memory = createMemoryRepositories(createEmptySeed());
  const { settings, ...finance } = createSupabaseSlice(client);
  const { health, ...life } = createSupabaseLife(client);
  return { ...memory, ...createNotConnectedRepositories(), ...finance, ...life, health, workspace: createHybridWorkspace(settings, guardLocalWorkspace(memory.workspace)) };
}
