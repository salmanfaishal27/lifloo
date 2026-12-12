/**
 * Penyimpanan pengaturan di tabel `app_settings` (key unik per owner, value jsonb).
 * Kunci yang disimpan di database: `prefs` (preferensi) dan `financeHealth` (ambang Financial Health).
 * Bagian Workspace lain (widgets, top3, focusRefs, links, backups, devices) BUKAN bagian slice ini.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveThresholds, type FinancialHealthThresholds } from "../../domain/financial-health/thresholds";
import type { Preferences } from "../../domain/types";
import { toRepoError, unwrap, type PgError } from "./db";

export interface PersistedSettings {
  prefs: Preferences;
  financeHealth: FinancialHealthThresholds;
}
export interface SettingsStore {
  /** Nilai tersimpan; kunci yang belum ada tidak disertakan (pemanggil memakai default). */
  get(): Promise<Partial<PersistedSettings>>;
  update(patch: Partial<PersistedSettings>): Promise<Partial<PersistedSettings>>;
}

export const SETTINGS_KEYS = ["prefs", "financeHealth"] as const;

type Row = { key: string; value: unknown };

function parse(rows: Row[]): Partial<PersistedSettings> {
  const out: Partial<PersistedSettings> = {};
  for (const r of rows) {
    if (r.key === "prefs" && r.value && typeof r.value === "object") out.prefs = r.value as Preferences;
    // Ambang dari database tetap divalidasi ulang; nilai rusak -> default (tidak pernah menerobos ke UI).
    if (r.key === "financeHealth" && r.value && typeof r.value === "object") {
      out.financeHealth = resolveThresholds(r.value as Partial<FinancialHealthThresholds>);
    }
  }
  return out;
}

export function createSupabaseSettings(client: SupabaseClient): SettingsStore {
  async function read(): Promise<Partial<PersistedSettings>> {
    const res = await client.from("app_settings").select("key,value").in("key", [...SETTINGS_KEYS]);
    return parse(unwrap(res as { data: Row[] | null; error: PgError | null }, "settings.get"));
  }
  async function write(key: string, value: unknown): Promise<void> {
    const upd = await client.from("app_settings").update({ value }).eq("key", key).select("key");
    if (upd.error) throw toRepoError(upd.error, "settings.update");
    if ((upd.data as unknown[] | null)?.length) return;
    const ins = await client.from("app_settings").insert({ key, value });
    if (!ins.error) return;
    // Balapan dua simpan pertama: baris baru saja dibuat, perbarui nilainya.
    if (ins.error.code === "23505") {
      const again = await client.from("app_settings").update({ value }).eq("key", key);
      if (!again.error) return;
      throw toRepoError(again.error, "settings.update");
    }
    throw toRepoError(ins.error, "settings.insert");
  }
  return {
    get: read,
    async update(patch) {
      if (patch.prefs !== undefined) await write("prefs", patch.prefs);
      if (patch.financeHealth !== undefined) await write("financeHealth", patch.financeHealth);
      return read();
    },
  };
}
