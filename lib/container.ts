/**
 * Composition root: satu-satunya tempat memilih adapter (DATA-ARCHITECTURE §4.1).
 *
 * DATA_MODE (lib/data-mode.ts) dipilih di SERVER dan diteruskan ke sini sebagai opsi:
 *  - `memory`  : semua adapter memory + data contoh (development & tes).
 *  - `supabase`: slice 1 (Finance + Settings prefs/financeHealth) lewat adapter HTTP -> /api/v1 -> Supabase
 *                (RLS, sesi pengguna). Modul lain TETAP memory + data contoh (tidak tersimpan).
 *                Tugas/Activities tidak pernah di Supabase (Notion saja, adapter menyusul).
 *
 * UI tidak berubah karena hanya mengenal `Repositories`.
 */
import { createLocalStorageDismissals } from "./adapters/browser/local-dismissals";
import { createHttpFinance, type HttpOptions } from "./adapters/http";
import { createHybridWorkspace } from "./adapters/hybrid-workspace";
import { createMemoryRepositories } from "./adapters/memory";
import { createSeed } from "./adapters/memory/seed";
import type { DataMode } from "./data-mode";
import type { Snapshot } from "./domain/types";
import type { Repositories } from "./repositories";

export interface Container {
  mode: DataMode;
  repositories: Repositories;
  /** Snapshot awal sinkron agar render pertama (SSR/hidrasi) identik. */
  initial: Snapshot;
}

export interface ContainerOptions extends Pick<HttpOptions, "fetch" | "base" | "onUnauthenticated"> {
  mode?: DataMode;
  /** Wajib untuk `supabase`: snapshot yang dimuat server (slice 1 dari database). */
  initial?: Snapshot;
}

export function createContainer(opts: ContainerOptions = {}): Container {
  const mode = opts.mode ?? "memory";
  const seed = createSeed();
  // Snooze/dismiss saran Financial Health: per perangkat (localStorage) dulu, lewat DismissalRepository
  // sehingga nanti dapat dipindah ke database tanpa mengubah UI.
  const memory: Repositories = { ...createMemoryRepositories(seed), dismissals: createLocalStorageDismissals() };
  if (mode === "memory") return { mode, repositories: memory, initial: structuredClone(seed) };

  if (!opts.initial) throw new Error("DATA_MODE=supabase membutuhkan snapshot awal dari server.");
  const http = createHttpFinance(opts);
  const repositories: Repositories = { ...memory, ...http.repos, workspace: createHybridWorkspace(http.settings, memory.workspace) };
  return { mode, repositories, initial: opts.initial };
}
