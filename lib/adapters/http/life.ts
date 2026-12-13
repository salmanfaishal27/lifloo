/**
 * Adapter HTTP (KLIEN) untuk slice 2: Habits, Check-ins, Goals, Journal, Assets, Health -> /api/v1.
 * Satu snapshot dibagi (`GET /life/snapshot`): enam `list()`/`get()` serentak = SATU request.
 * Penulisan yang bisa diulang membawa `opId` (dibuat di sini bila form tidak membawa); percobaan ulang otomatis
 * hanya untuk kegagalan JARINGAN dan memakai kunci yang sama -> tidak menggandakan. Check-in idempoten karena unik per habit+tanggal.
 */
import { healthOps } from "../../domain/health";
import type { Asset, Goal, Habit, HabitCheckin, HealthData, JournalEntry } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { createCaller, stripUndefined, type HttpOptions } from "./call";

type LifeRepos = Pick<Repositories, "habits" | "checkins" | "goals" | "journal" | "assets" | "health">;
interface LifeData { habits: Habit[]; checkins: HabitCheckin[]; goals: Goal[]; journal: JournalEntry[]; assets: Asset[]; health: HealthData }

/** Riwayat goal yang dikirim dibatasi sama dengan jendela baca server (hemat body; riwayat lama tidak berubah). */
const LOG_SEND = 200;

export interface HttpLifeOptions extends HttpOptions {
  /** Check-in hanya sejak tanggal ini (streak memeriksa maks. 400 hari; lihat CHECKIN_WINDOW_DAYS). */
  checkinsSince?: string;
}

export function createHttpLife(opts: HttpLifeOptions = {}): { repos: LifeRepos; invalidate(): void } {
  const { call, newId, enc } = createCaller(opts);

  let inflight: Promise<LifeData> | null = null;
  const snapshot = (): Promise<LifeData> => {
    if (!inflight) inflight = call<LifeData>("GET", opts.checkinsSince ? `/life/snapshot?checkinsSince=${opts.checkinsSince}` : "/life/snapshot").finally(() => { inflight = null; });
    return inflight;
  };
  const invalidate = () => { inflight = null; };
  const withKey = <T extends { opId?: string }>(i: T): T => ({ ...stripUndefined(i), opId: i.opId ?? newId() });

  const repos: LifeRepos = {
    habits: {
      list: async () => (await snapshot()).habits,
      create: (i) => call("POST", "/habits", withKey(i), true),
      update: (id, p) => call("PATCH", `/habits/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/habits/${enc(id)}`); },
    },
    checkins: {
      list: async () => (await snapshot()).checkins,
      add: (c) => call("POST", "/checkins", { habitId: c.habitId, date: c.date, note: c.note, time: c.time }, true),
      remove: async (habitId, date) => { await call("DELETE", `/checkins/${enc(habitId)}/${enc(date)}`); },
      /** Habit hanya diarsipkan di server; riwayat check-in sengaja dipertahankan. */
      removeAllForHabit: async () => {},
    },
    goals: {
      list: async () => (await snapshot()).goals,
      create: (i) => call("POST", "/goals", withKey({ ...i, log: i.log.slice(0, LOG_SEND) }), true),
      update: (id, p) => call("PATCH", `/goals/${enc(id)}`, stripUndefined(p.log ? { ...p, log: p.log.slice(0, LOG_SEND) } : p)),
      remove: async (id) => { await call("DELETE", `/goals/${enc(id)}`); },
    },
    journal: {
      list: async () => (await snapshot()).journal,
      create: (i) => call("POST", "/journal", withKey(i), true),
      update: (id, p) => call("PATCH", `/journal/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/journal/${enc(id)}`); },
    },
    assets: {
      list: async () => (await snapshot()).assets,
      create: (i) => call("POST", "/assets", withKey(i), true),
      update: (id, p) => call("PATCH", `/assets/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/assets/${enc(id)}`); },
    },
    health: {
      get: async () => (await snapshot()).health,
      async update(fn) {
        // Keadaan terbaru dari server -> fn -> hanya selisih (baris baru) yang dikirim; kunci per baris = aman diulang.
        const cur = await call<LifeData>("GET", opts.checkinsSince ? `/life/snapshot?checkinsSince=${opts.checkinsSince}` : "/life/snapshot").then((s) => s.health);
        const ops = healthOps(cur, fn(structuredClone(cur)), newId);
        if (!ops.logs.length && ops.water === undefined) return cur;
        return call<HealthData>("POST", "/health/apply", ops, true);
      },
    },
  };
  return { repos, invalidate };
}
