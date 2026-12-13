/**
 * Workspace gabungan: `prefs` dan `financeHealth` disimpan lewat `persisted` (database),
 * `profile` (nama pemilik) dari tabel `profiles`; `top3`, `links`, `focusRefs` juga lewat `persisted` (app_settings); sisanya (widgets, backups, devices) pada `local`
 * (di mode supabase: kosong + tulisan ditolak lewat guardLocalWorkspace) karena modulnya belum punya adapter database. Antarmuka WorkspaceRepository tidak berubah.
 */
import type { Workspace } from "../domain/types";
import type { WorkspaceRepository } from "../repositories";
import type { PersistedSettings } from "./supabase/settings";

export interface PersistedSettingsSource {
  get(): Promise<Partial<PersistedSettings>>;
  update(patch: Partial<PersistedSettings>): Promise<Partial<PersistedSettings>>;
}

export function createHybridWorkspace(persisted: PersistedSettingsSource, local: WorkspaceRepository): WorkspaceRepository {
  const merge = async (): Promise<Workspace> => {
    const [base, saved] = await Promise.all([local.get(), persisted.get()]);
    return {
      ...base, ...(saved.prefs ? { prefs: saved.prefs } : {}), ...(saved.financeHealth ? { financeHealth: saved.financeHealth } : {}), ...(saved.profile ? { profile: saved.profile } : {}),
      ...(saved.top3 ? { top3: saved.top3 } : {}), ...(saved.links ? { links: saved.links } : {}), ...(saved.focusRefs ? { focusRefs: saved.focusRefs } : {}),
      ...(saved.categoryRules ? { categoryRules: saved.categoryRules } : {}),
    };
  };
  return {
    get: merge,
    async update(patch) {
      const { prefs, financeHealth, profile, top3, links, focusRefs, categoryRules, ...rest } = patch;
      // Database lebih dulu: bila gagal (error dilempar) tidak ada perubahan lokal yang tampak "tersimpan".
      if (prefs !== undefined || financeHealth !== undefined || profile !== undefined || top3 !== undefined || links !== undefined || focusRefs !== undefined || categoryRules !== undefined) {
        await persisted.update({
          ...(prefs !== undefined ? { prefs } : {}), ...(financeHealth !== undefined ? { financeHealth } : {}), ...(profile !== undefined ? { profile } : {}),
          ...(top3 !== undefined ? { top3 } : {}), ...(links !== undefined ? { links } : {}), ...(focusRefs !== undefined ? { focusRefs } : {}), ...(categoryRules !== undefined ? { categoryRules } : {}),
        });
      }
      if (Object.keys(rest).length) await local.update(rest);
      return merge();
    },
    addBackup: (b) => local.addBackup(b),
  };
}
