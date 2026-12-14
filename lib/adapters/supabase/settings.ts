/**
 * Penyimpanan pengaturan di tabel `app_settings` (key unik per owner, value jsonb).
 * Kunci: `prefs`, `financeHealth`, serta `top3`, `links`, `focusRefs` (Overview; divalidasi bentuk+ukuran karena tabel tanpa constraint JSON).
 * Bagian Workspace lain (widgets, backups, devices) BUKAN bagian slice ini.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveThresholds, type FinancialHealthThresholds } from "../../domain/financial-health/thresholds";
import type { Preferences, Profile, Top3 } from "../../domain/types";
import { readCategoryRules, validateCategoryRules, type CategoryRule } from "../../domain/category-rules";
import { readFocusRefs, readLinks, readTop3, validateFocusRefs, validateLinks, validateTop3 } from "../../domain/workspace-settings";
import { readNotionMap, readWorkSettings, validateWorkSettings, type NotionMap, type WorkNotionSettings } from "../../notion/work";
import { InvalidInputError } from "../../repositories/errors";
import { toRepoError, unwrap, type PgError } from "./db";

export interface PersistedSettings {
  prefs: Preferences;
  financeHealth: FinancialHealthThresholds;
  /** Dari tabel `profiles` (bukan app_settings). Tidak ada bila barisnya belum ada. */
  profile: Profile;
  /** Kunci terpisah di app_settings; bentuk & ukuran divalidasi (lihat domain/workspace-settings.ts). */
  top3: Top3;
  links: [name: string, url: string][];
  focusRefs: string[];
  /** Aturan "catatan mengandung X -> kategori" untuk membersihkan Uncategorized (app_settings.categoryRules). */
  categoryRules: CategoryRule[];
  /** Override opsional nama properti Notion untuk daftar Work (app_settings.workNotion). */
  workNotion: WorkNotionSettings;
}
export interface SettingsStore {
  /** Nilai tersimpan; kunci yang belum ada tidak disertakan (pemanggil memakai default). */
  get(): Promise<Partial<PersistedSettings>>;
  update(patch: Partial<PersistedSettings>): Promise<Partial<PersistedSettings>>;
  /** Peta tugas -> halaman Notion (app_settings.notionMap). Terpisah dari get() agar tidak ikut snapshot. */
  getNotionMap?(): Promise<NotionMap>;
  setNotionMap?(map: NotionMap): Promise<void>;
}

export const SETTINGS_KEYS = ["prefs", "financeHealth", "top3", "links", "focusRefs", "categoryRules", "workNotion"] as const;

type Row = { key: string; value: unknown };

function parse(rows: Row[]): Partial<PersistedSettings> {
  const out: Partial<PersistedSettings> = {};
  for (const r of rows) {
    if (r.key === "prefs" && r.value && typeof r.value === "object") out.prefs = r.value as Preferences;
    // Ambang dari database tetap divalidasi ulang; nilai rusak -> default (tidak pernah menerobos ke UI).
    if (r.key === "financeHealth" && r.value && typeof r.value === "object") {
      out.financeHealth = resolveThresholds(r.value as Partial<FinancialHealthThresholds>);
    }
    if (r.key === "top3") { const v = readTop3(r.value); if (v) out.top3 = v; }
    if (r.key === "links") { const v = readLinks(r.value); if (v) out.links = v; }
    if (r.key === "focusRefs") { const v = readFocusRefs(r.value); if (v) out.focusRefs = v; }
    if (r.key === "workNotion") { const v = readWorkSettings(r.value); if (v) out.workNotion = v; }
    if (r.key === "categoryRules") { const v = readCategoryRules(r.value); if (v) out.categoryRules = v; }
  }
  return out;
}

/** Baris `profiles` -> Profile; nama kosong/tak valid -> tidak ada (pemanggil memakai fallback "Owner"). */
export function parseProfile(rows: { display_name?: unknown }[] | null | undefined): Profile | undefined {
  const name = rows?.[0]?.display_name;
  if (typeof name !== "string" || !name.trim()) return undefined;
  return { displayName: name.trim().slice(0, 80) };
}

export function createSupabaseSettings(client: SupabaseClient): SettingsStore {
  async function read(): Promise<Partial<PersistedSettings>> {
    const res = await client.from("app_settings").select("key,value").in("key", [...SETTINGS_KEYS]);
    const out = parse(unwrap(res as { data: Row[] | null; error: PgError | null }, "settings.get"));
    // Profil: kegagalan (mis. migrasi belum diterapkan) TIDAK boleh merusak aplikasi -> fallback "Owner" di hybrid.
    try {
      const pr = await client.from("profiles").select("display_name").limit(1);
      if (!pr.error) {
        const profile = parseProfile(pr.data as { display_name?: unknown }[] | null);
        if (profile) out.profile = profile;
      }
    } catch { /* tabel belum ada / jaringan: pakai fallback */ }
    return out;
  }
  async function writeProfile(profile: Profile): Promise<void> {
    const display_name = profile.displayName.trim();
    const cur = await client.from("profiles").select("owner_id").limit(1);
    if (cur.error) throw toRepoError(cur.error, "profile.get");
    const id = (cur.data as { owner_id: string }[] | null)?.[0]?.owner_id;
    if (id) {
      const upd = await client.from("profiles").update({ display_name }).eq("owner_id", id);
      if (upd.error) throw toRepoError(upd.error, "profile.update");
      return;
    }
    const ins = await client.from("profiles").insert({ display_name });   // owner_id = auth.uid() (default kolom)
    if (ins.error) throw toRepoError(ins.error, "profile.insert");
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
    async getNotionMap() {
      const res = await client.from("app_settings").select("key,value").eq("key", "notionMap");
      const rows = unwrap(res as { data: Row[] | null; error: PgError | null }, "settings.notionMap");
      return readNotionMap(rows[0]?.value);
    },
    async setNotionMap(map) { await write("notionMap", readNotionMap(map)); },
    async update(patch) {
      if (patch.prefs !== undefined) await write("prefs", patch.prefs);
      if (patch.financeHealth !== undefined) await write("financeHealth", patch.financeHealth);
      if (patch.top3 !== undefined) { const v = validateTop3(patch.top3); if (!v.ok) throw new InvalidInputError(v.error); await write("top3", v.value); }
      if (patch.links !== undefined) { const v = validateLinks(patch.links); if (!v.ok) throw new InvalidInputError(v.error); await write("links", v.value); }
      if (patch.focusRefs !== undefined) { const v = validateFocusRefs(patch.focusRefs); if (!v.ok) throw new InvalidInputError(v.error); await write("focusRefs", v.value); }
      if (patch.categoryRules !== undefined) { const v = validateCategoryRules(patch.categoryRules); if (!v.ok) throw new InvalidInputError(v.error); await write("categoryRules", v.value); }
      if (patch.workNotion !== undefined) { const v = validateWorkSettings(patch.workNotion); if (!v.ok) throw new InvalidInputError(v.error); await write("workNotion", v.value); }
      if (patch.profile !== undefined) await writeProfile(patch.profile);
      return read();
    },
  };
}
