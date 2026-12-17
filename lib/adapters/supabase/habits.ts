/**
 * Adapter Supabase (SERVER) untuk Habits + check-in. Klien per-request (sesi pengguna, RLS owner-only).
 *  - Habit.kind  : bangun|kurangi <-> build|reduce; Habit.days <-> days smallint[] (0 = Minggu).
 *  - Hapus habit : selalu ARSIP (archived_at). Check-in riwayatnya TIDAK dihapus (removeAllForHabit = tidak melakukan apa-apa).
 *  - Check-in    : unik per habit+tanggal (constraint). `add` idempoten: check-in yang sudah ada dikembalikan apa adanya.
 *                  `remove` (batalkan) menghapus baris check-in itu (satu-satunya penghapusan yang diizinkan hak akses).
 *  - Tautan goal: `goal_id` (migrasi 20261219000000). Bila kolom belum ada: baca tetap jalan (tanpa tautan), tulis yang menyentuh
 *                  `goal_id` ditolak dengan NotConnectedError (pesan jelas). Goal harus ada dan belum diarsipkan.
 *  - Streak/adherence TIDAK disimpan: dihitung di lib/domain/habits.ts dari daftar check-in.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayInJakarta } from "../../domain/time";
import type { Habit, HabitCheckin } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { isUuid } from "../../uuid";
import {
  archiveRow, assertDate, assertText, asStr, fetchAll, insertIdempotent, jakartaIso, jakartaParts, nowIso, toRepoError, updateRow,
  type PgError, type Row,
} from "./db";

const KIND_TO_DB: Record<Habit["kind"], string> = { bangun: "build", kurangi: "reduce" };

function habitOf(r: Row): Habit {
  const days = Array.isArray(r.days) ? (r.days as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort((a, b) => a - b) : [];
  const h: Habit = { id: asStr(r.id), name: asStr(r.name), days, target: asStr(r.target), kind: r.kind === "reduce" ? "kurangi" : "bangun" };
  if (typeof r.goal_id === "string") h.goalId = r.goal_id;
  if (r.archived_at) h.archived = true;
  return h;
}
function checkinOf(r: Row): HabitCheckin {
  return {
    habitId: asStr(r.habit_id), date: asStr(r.checkin_date), note: asStr(r.note),
    time: jakartaParts(r.checked_at)?.time ?? "00:00",
  };
}

function assertDays(v: unknown): number[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 7 || !v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) || new Set(v).size !== v.length) {
    throw new InvalidInputError("Select between one and seven distinct days (0 = Sunday … 6 = Saturday).");
  }
  return [...(v as number[])].sort((a, b) => a - b);
}
function assertKind(v: unknown): string {
  if (v !== "bangun" && v !== "kurangi") throw new InvalidInputError("Habit type must be bangun (build) or kurangi (reduce).");
  return KIND_TO_DB[v];
}

export interface HabitDeps { today?: () => string }

export function createSupabaseHabits(db: SupabaseClient, deps: HabitDeps = {}): Pick<Repositories, "habits" | "checkins"> {
  const today = deps.today ?? (() => todayInJakarta());

  /** Nilai `goal_id` untuk ditulis: null melepas tautan; UUID harus menunjuk goal milik pemilik yang belum diarsipkan (RLS membatasi pemilik). */
  async function goalIdForWrite(v: string | null): Promise<string | null> {
    if (v === null) return null;
    if (!isUuid(v)) throw new InvalidInputError("The selected goal was not found.");
    const g = await db.from("goals").select("id").eq("id", v).is("archived_at", null).maybeSingle();
    if (g.error) throw toRepoError(g.error, "habits.goal");
    if (!g.data) throw new InvalidInputError("The selected goal was not found or is archived.");
    return v;
  }

  const habits: Repositories["habits"] = {
    async list() {
      const rows = await fetchAll<Row>((a, b) => db.from("habits").select("*").order("created_at").order("id").range(a, b), "habits.list");
      return rows.map(habitOf);
    },
    async create(input) {
      const row: Row = {
        name: assertText(input.name, "Habit name", { min: 1, max: 120 }),
        target: assertText(input.target ?? "", "Target", { max: 120 }),
        days: assertDays(input.days), kind: assertKind(input.kind),
        ...(input.archived ? { archived_at: nowIso() } : {}),
      };
      if (input.goalId !== undefined && input.goalId !== null) row.goal_id = await goalIdForWrite(input.goalId);
      const created = await insertIdempotent(db, "habits", row, input.opId, (ex) => ex.name === row.name && ex.kind === row.kind && (ex.goal_id ?? null) === (row.goal_id ?? null));
      return habitOf(created);
    },
    async update(id, patch) {
      const set: Row = {};
      if (patch.name !== undefined) set.name = assertText(patch.name, "Habit name", { min: 1, max: 120 });
      if (patch.target !== undefined) set.target = assertText(patch.target, "Target", { max: 120 });
      if (patch.days !== undefined) set.days = assertDays(patch.days);
      if (patch.kind !== undefined) set.kind = assertKind(patch.kind);
      if (patch.goalId !== undefined) set.goal_id = await goalIdForWrite(patch.goalId);
      if (patch.archived !== undefined) set.archived_at = patch.archived ? nowIso() : null;
      return habitOf(await updateRow(db, "habits", id, set, "Habit"));
    },
    async remove(id) {
      await archiveRow(db, "habits", id);
    },
  };

  const checkins: Repositories["checkins"] = {
    async list(since) {
      const rows = await fetchAll<Row>((a, b) =>
        (since ? db.from("habit_checkins").select("*").gte("checkin_date", since) : db.from("habit_checkins").select("*")).order("checkin_date").order("created_at").order("id").range(a, b), "checkins.list");
      return rows.map(checkinOf);
    },
    async add(c) {
      if (!isUuid(c.habitId)) throw new NotFoundError("Habit");
      const date = assertDate(c.date, "Check-in date", { max: today() }) as string;
      const note = assertText(c.note ?? "", "Note", { max: 500 });
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(c.time ?? "") ? c.time : "00:00";
      const h = await db.from("habits").select("id").eq("id", c.habitId).is("archived_at", null).maybeSingle();
      if (h.error) throw toRepoError(h.error, "checkins.habit");
      if (!h.data) throw new NotFoundError("Habit");
      const ins = await db.from("habit_checkins").insert({ habit_id: c.habitId, checkin_date: date, note, checked_at: jakartaIso(date, time) }).select("*").single();
      if (!ins.error) return checkinOf(ins.data as Row);
      if (ins.error.code === "23505") {
        // Idempoten: sudah ada check-in untuk habit+tanggal ini -> kembalikan yang ada, jangan duplikat/timpa.
        const ex = await db.from("habit_checkins").select("*").eq("habit_id", c.habitId).eq("checkin_date", date).maybeSingle();
        if (ex.error) throw toRepoError(ex.error, "checkins.replay");
        if (ex.data) return checkinOf(ex.data as Row);
      }
      throw toRepoError(ins.error as PgError, "checkins.add");
    },
    async remove(habitId, date) {
      if (!isUuid(habitId) || assertDate(date, "Check-in date") === null) return;
      const res = await db.from("habit_checkins").delete().eq("habit_id", habitId).eq("checkin_date", date);
      if (res.error) throw toRepoError(res.error, "checkins.remove");
    },
    /** Riwayat check-in dipertahankan (habit hanya diarsipkan). */
    async removeAllForHabit() {},
  };
  return { habits, checkins };
}
