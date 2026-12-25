/**
 * Composition root: satu-satunya tempat memilih adapter (DATA-ARCHITECTURE §4.1).
 *
 * DATA_MODE (lib/data-mode.ts) dipilih di SERVER dan diteruskan ke sini sebagai opsi:
 *  - `memory`  : semua adapter memory + data contoh (development & tes).
 *  - `supabase`: slice 1 (Finance + Settings prefs/financeHealth) dan slice 2 (Habits, Goals, Journal, Health,
 *                Assets; Commitments = bills di slice 1) lewat adapter HTTP -> /api/v1 -> Supabase (RLS, sesi pengguna).
 *                Activities (Tugas/Inbox/Agenda) + Top 3/Links/Focus juga dari database. Modul yang belum tersambung (Knowledge, Growth) KOSONG:
 *                baca = kosong, tulis = NotConnectedError (lihat adapters/not-connected.ts). Tidak ada data contoh.
 *
 * UI tidak berubah karena hanya mengenal `Repositories`.
 */
import { createLocalStorageDismissals } from "./adapters/browser/local-dismissals";
import { createHttpActivities, createHttpFinance, createHttpLife, type HttpOptions } from "./adapters/http";
import { createHybridWorkspace } from "./adapters/hybrid-workspace";
import { createMemoryRepositories } from "./adapters/memory";
import { createEmptySeed, createSeed } from "./adapters/memory/seed";
import { createNotConnectedRepositories, guardLocalWorkspace } from "./adapters/not-connected";
import type { DataMode } from "./data-mode";
import { createShowcaseSeed } from "./showcase/seed";
import { browserStorage } from "./showcase/store";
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
  /** Wajib untuk `supabase`: snapshot yang dimuat server (slice 1 + 2 dari database). */
  initial?: Snapshot;
  /** Check-in dibaca hanya sejak tanggal ini (sama dengan snapshot awal server). */
  checkinsSince?: string;
  /** Demo portofolio: data contoh yang tanggalnya mengikuti hari ini (hanya mode memory). */
  showcaseToday?: string;
}

export function createContainer(opts: ContainerOptions = {}): Container {
  const mode = opts.mode ?? "memory";
  // Snooze/dismiss saran Financial Health: per perangkat (localStorage) dulu, lewat DismissalRepository
  // sehingga nanti dapat dipindah ke database tanpa mengubah UI.
  if (mode === "memory") {
    const day = opts.showcaseToday;
    const seed = day ? createShowcaseSeed(day) : createSeed();
    return { mode, repositories: { ...createMemoryRepositories(seed, day ? { today: () => day } : {}), dismissals: createLocalStorageDismissals(day ? browserStorage(true) : undefined) }, initial: structuredClone(seed) };
  }
  // Mode supabase: dasar KOSONG (bukan seed contoh); modul tak-terhubung menolak tulis.
  const memory: Repositories = { ...createMemoryRepositories(createEmptySeed()), dismissals: createLocalStorageDismissals() };

  if (!opts.initial) throw new Error("DATA_MODE=supabase membutuhkan snapshot awal dari server.");
  const http = createHttpFinance({ ...opts, windowStart: opts.initial.history?.windowStart });
  const life = createHttpLife({ ...opts, checkinsSince: opts.checkinsSince });
  const activities = createHttpActivities(opts);
  const repositories: Repositories = {
    ...memory, ...createNotConnectedRepositories(), ...http.repos, ...life.repos, ...activities.repos,
    workspace: createHybridWorkspace(http.settings, guardLocalWorkspace(memory.workspace)),
  };
  return { mode, repositories, initial: opts.initial };
}
