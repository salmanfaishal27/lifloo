/**
 * Adapter Supabase (SERVER) untuk Kesehatan: satu tabel `health_logs` (kind weight|sleep|water|exercise).
 *  - Dibaca sebagai HealthData: berat 30 terakhir (urut naik), tidur 7 terakhir (urut naik), air = nilai HARI INI,
 *    olahraga 20 terakhir (terbaru dulu). Riwayat lebih lama tetap di database (tidak dihapus).
 *  - `update(fn)`: fn dijalankan pada keadaan sekarang; selisihnya (lib/domain/health.ts) menjadi baris BARU. Tidak ada
 *    penghapusan. Air hari ini = satu baris yang diperbarui. Log memakai `opId` sebagai id -> kirim ulang tidak menggandakan.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { healthOps, type HealthLogInput, type HealthOps } from "../../domain/health";
import { todayInJakarta } from "../../domain/time";
import type { HealthData } from "../../domain/types";
import type { HealthRepository } from "../../repositories";
import { InvalidInputError } from "../../repositories/errors";
import { newUuid } from "../../uuid";
import { assertDate, assertText, asStr, insertIdempotent, toNum, toRepoError, type Row } from "./db";

export interface HealthRepositoryWithOps extends HealthRepository {
  /** Terapkan operasi tulis hasil selisih (dipakai route API; klien menghitung selisihnya). */
  apply(ops: HealthOps): Promise<HealthData>;
}
export interface HealthDeps { today?: () => string; newId?: () => string }

const LIMITS: Record<HealthLogInput["kind"], { max: number; unit: string }> = {
  weight: { max: 1000, unit: "kg" }, sleep: { max: 24, unit: "h" }, exercise: { max: 1440, unit: "min" },
};
const round2 = (n: number) => Math.round(n * 100) / 100;

function value(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new InvalidInputError(`${field} must be a number between ${min} and ${max}.`);
  return round2(v);
}

export function createSupabaseHealth(db: SupabaseClient, deps: HealthDeps = {}): HealthRepositoryWithOps {
  const today = deps.today ?? (() => todayInJakarta());
  const newId = deps.newId ?? newUuid;

  async function recent(kind: string, limit: number): Promise<Row[]> {
    const res = await db.from("health_logs").select("*").eq("kind", kind).is("archived_at", null)
      .order("log_date", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(limit);
    if (res.error) throw toRepoError(res.error, "health.list");
    return (res.data as Row[] | null) ?? [];
  }
  const num = (r: Row, f: string): number => toNum(r.value, f) ?? 0;

  async function get(): Promise<HealthData> {
    const [weight, sleep, water, exercise] = await Promise.all([recent("weight", 30), recent("sleep", 7), recent("water", 1), recent("exercise", 20)]);
    const todayWater = water.find((r) => r.log_date === today());
    return {
      weight: weight.reverse().map((r): [string, number] => [asStr(r.log_date), num(r, "health_logs.value")]),
      sleep: sleep.reverse().map((r) => num(r, "health_logs.value")),
      water: todayWater ? num(todayWater, "health_logs.value") : 0,
      exercise: exercise.map((r): [string, string, number, string] => [asStr(r.log_date), asStr(r.label), num(r, "health_logs.value"), asStr(r.unit) || "min"]),
    };
  }

  async function setWater(liters: number): Promise<void> {
    const v = value(liters, "Water", 0, 20);
    const d = today();
    const upd = await db.from("health_logs").update({ value: v }).eq("kind", "water").eq("log_date", d).is("archived_at", null).select("id");
    if (upd.error) throw toRepoError(upd.error, "health.water");
    if ((upd.data as unknown[] | null)?.length) return;
    const ins = await db.from("health_logs").insert({ kind: "water", log_date: d, value: v, unit: "L", label: "" });
    if (ins.error) throw toRepoError(ins.error, "health.water");
  }

  async function addLog(l: HealthLogInput): Promise<void> {
    const lim = LIMITS[l.kind];
    if (!lim) throw new InvalidInputError("Unknown health entry type.");
    const row: Row = {
      kind: l.kind, log_date: assertDate(l.date ?? today(), "Date", { max: today() }), value: value(l.value, "Value", l.kind === "exercise" || l.kind === "sleep" ? 0 : 0.1, lim.max),
      unit: assertText(l.unit || lim.unit, "Unit", { min: 1, max: 20 }), label: assertText(l.label ?? "", "Name", { max: 120 }),
    };
    await insertIdempotent(db, "health_logs", row, l.opId, (ex) => ex.kind === row.kind && ex.log_date === row.log_date && Number(ex.value) === row.value);
  }

  async function apply(ops: HealthOps): Promise<HealthData> {
    for (const l of ops.logs) await addLog(l);
    if (ops.water !== undefined) await setWater(ops.water);
    return get();
  }

  return {
    get,
    apply,
    async update(fn) {
      const cur = await get();
      const next = fn(structuredClone(cur));
      return apply(healthOps(cur, next, newId));
    },
  };
}
