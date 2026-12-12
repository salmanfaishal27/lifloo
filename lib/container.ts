/**
 * Composition root: satu-satunya tempat memilih adapter per modul
 * (DATA-ARCHITECTURE §4.1). Saat ini semuanya adapter memory + data contoh.
 *
 * Nanti: keuangan/habit/goals → `adapters/sheets`, tugas/inbox/jurnal/knowledge → `adapters/notion`,
 * dipilih lewat konfigurasi per modul. UI tidak berubah karena hanya mengenal `Repositories`.
 */
import { createMemoryRepositories } from "./adapters/memory";
import { createSeed } from "./adapters/memory/seed";
import type { Snapshot } from "./domain/types";
import type { Repositories } from "./repositories";

export interface Container {
  repositories: Repositories;
  /** Snapshot awal sinkron agar render pertama (SSR/hidrasi) identik. */
  initial: Snapshot;
}

export function createContainer(): Container {
  const seed = createSeed();
  return { repositories: createMemoryRepositories(seed), initial: structuredClone(seed) };
}
