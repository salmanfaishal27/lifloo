/**
 * Repositori untuk modul yang BELUM tersimpan di database (DATA_MODE=supabase): Agenda, Knowledge,
 * Growth, serta bagian Workspace lokal (tata letak widget, backup, perangkat).
 *
 * Aturan jujur: BACA mengembalikan kosong (tidak pernah data contoh), TULIS melempar `NotConnectedError`
 * sehingga UI tidak pernah tampak "berhasil" untuk data yang akan hilang saat muat ulang.
 * Satu-satunya tulisan lokal yang diizinkan: `widgets` (tata letak Overview, per perangkat/localStorage).
 */
import type { Workspace } from "../domain/types";
import type { CrudRepository, Repositories, WorkspaceRepository } from "../repositories";
import { NotConnectedError } from "../repositories/errors";

const fail = (): never => { throw new NotConnectedError(); };

function readOnlyCrud<T extends { id: string }>(): CrudRepository<T> {
  return {
    list: async () => [],
    create: async () => fail(),
    update: async () => fail(),
    remove: async () => fail(),
  };
}

/** Tugas/Inbox sudah tersambung (adapters/supabase/activities.ts); tersisa: Agenda, Knowledge (notes), Growth. */
export type NotConnectedRepositories = Pick<Repositories, "agenda" | "notes" | "growth">;

export function createNotConnectedRepositories(): NotConnectedRepositories {
  return {
    notes: readOnlyCrud(),
    agenda: { list: async () => [] },
    growth: { skills: async () => [], applications: async () => [] },
  };
}

/** Bagian Workspace yang boleh diubah di perangkat tanpa database. */
const LOCAL_OK = new Set<keyof Workspace>(["widgets"]);

/**
 * Membungkus bagian Workspace lokal (memory, dimulai dari seed kosong): `get` apa adanya, `update` menolak
 * kunci selain tata letak widget, `addBackup` selalu ditolak (backup nyata tidak ada).
 */
export function guardLocalWorkspace(local: WorkspaceRepository): WorkspaceRepository {
  return {
    get: () => local.get(),
    async update(patch) {
      const bad = (Object.keys(patch) as (keyof Workspace)[]).filter((k) => patch[k] !== undefined && !LOCAL_OK.has(k));
      if (bad.length) throw new NotConnectedError();
      return local.update(patch);
    },
    addBackup: async () => fail(),
  };
}
