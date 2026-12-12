import { addedEntries } from "./diff";
import type { HealthData } from "./types";

/** Satu baris log kesehatan baru. `date` kosong = hari ini (diisi server, zona Asia/Jakarta). */
export interface HealthLogInput {
  kind: "weight" | "sleep" | "exercise";
  date?: string;
  value: number;
  unit: string;
  label: string;
  /** Kunci idempotensi (UUID): percobaan ulang tidak menggandakan. */
  opId: string;
}
export interface HealthOps {
  logs: HealthLogInput[];
  /** Asupan air total hari ini (liter). Menggantikan nilai hari ini. */
  water?: number;
}

/**
 * Selisih dua keadaan HealthData -> operasi tulis. Hanya menambah: berat, tidur, olahraga baru menjadi baris
 * log; air = nilai hari ini. Penghapusan tidak pernah dihasilkan (riwayat tidak dihapus).
 */
export function healthOps(old: HealthData, next: HealthData, newId: () => string): HealthOps {
  const logs: HealthLogInput[] = [];
  for (const [date, kg] of addedEntries(old.weight, next.weight)) logs.push({ kind: "weight", date, value: kg, unit: "kg", label: "", opId: newId() });
  for (const h of addedEntries(old.sleep, next.sleep)) logs.push({ kind: "sleep", value: h, unit: "h", label: "", opId: newId() });
  for (const [date, name, amount, unit] of addedEntries(old.exercise, next.exercise)) {
    logs.push({ kind: "exercise", date, value: amount, unit: unit || "min", label: name, opId: newId() });
  }
  const ops: HealthOps = { logs };
  if (next.water !== old.water) ops.water = next.water;
  return ops;
}

export const EMPTY_HEALTH: HealthData = { weight: [], sleep: [], water: 0, exercise: [] };
export const hasHealthData = (h: HealthData): boolean => h.weight.length + h.sleep.length + h.exercise.length > 0 || h.water > 0;
