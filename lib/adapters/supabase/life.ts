/** Slice 2 (server): Habits, Goals, Journal, Health, Assets di atas satu klien Supabase per-request. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Repositories } from "../../repositories";
import { createSupabaseAssets } from "./assets";
import { createSupabaseGoals } from "./goals";
import { createSupabaseHabits } from "./habits";
import { createSupabaseHealth, type HealthRepositoryWithOps } from "./health";
import { createSupabaseJournal } from "./journal";

export type LifeRepositories = Pick<Repositories, "habits" | "checkins" | "goals" | "journal" | "assets"> & { health: HealthRepositoryWithOps };
export interface SupabaseLifeDeps { today?: () => string; newId?: () => string }

export function createSupabaseLife(client: SupabaseClient, deps: SupabaseLifeDeps = {}): LifeRepositories {
  return {
    ...createSupabaseHabits(client, deps),
    ...createSupabaseGoals(client, deps),
    ...createSupabaseJournal(client),
    ...createSupabaseAssets(client),
    health: createSupabaseHealth(client, deps),
  };
}
