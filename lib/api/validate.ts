/**
 * Validasi input ketat tanpa dependensi tambahan. Kunci tak dikenal ditolak, tipe tidak dipaksa,
 * pesan menyebut cara memperbaiki. Hasil: nilai bertipe, atau peta `fields` -> pesan.
 */
import { isValidDate } from "../domain/time";
import { isUuid } from "../uuid";

export type Fields = Record<string, string>;
export type Parsed<T> = { ok: true; value: T } | { ok: false; fields: Fields };

type Check<T> = (v: unknown, path: string, f: Fields) => T | undefined;

export const str = (o: { min?: number; max: number; trim?: boolean }): Check<string> => (v, p, f) => {
  if (typeof v !== "string") { f[p] = "Must be text."; return undefined; }
  const s = o.trim === false ? v : v.trim();
  if (s.length < (o.min ?? 0)) { f[p] = (o.min ?? 0) === 1 ? "Required." : `Must be at least ${o.min} characters.`; return undefined; }
  if (s.length > o.max) { f[p] = `Must be at most ${o.max} characters.`; return undefined; }
  return s;
};
export const int = (min: number, max: number): Check<number> => (v, p, f) => {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) { f[p] = "Must be a whole number."; return undefined; }
  if (v < min || v > max) { f[p] = `Must be between ${min} and ${max}.`; return undefined; }
  return v;
};
export const bool: Check<boolean> = (v, p, f) => {
  if (typeof v !== "boolean") { f[p] = "Must be true or false."; return undefined; }
  return v;
};
export const oneOf = <T extends string>(...opts: readonly T[]): Check<T> => (v, p, f) => {
  if (typeof v !== "string" || !opts.includes(v as T)) { f[p] = `Must be one of: ${opts.join(", ")}.`; return undefined; }
  return v as T;
};
export const date: Check<string> = (v, p, f) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !isValidDate(v)) { f[p] = "Must be a valid date written YYYY-MM-DD."; return undefined; }
  return v;
};
export const month: Check<string> = (v, p, f) => {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) { f[p] = "Must be a month written YYYY-MM."; return undefined; }
  return v;
};
export const uuid: Check<string> = (v, p, f) => {
  if (!isUuid(v)) { f[p] = "Must be a valid id."; return undefined; }
  return v;
};
export const arr = <T>(item: Check<T>, max: number): Check<T[]> => (v, p, f) => {
  if (!Array.isArray(v) || v.length > max) { f[p] = `Must be a list of at most ${max} items.`; return undefined; }
  const out: T[] = [];
  v.forEach((x, i) => { const r = item(x, `${p}[${i}]`, f); if (r !== undefined) out.push(r); });
  return out;
};

type Shape = Record<string, Check<unknown>>;
type Infer<S extends Shape> = { [K in keyof S]: S[K] extends Check<infer T> ? T : never };

/** `required` harus ada; kunci di `optional` boleh tidak ada; kunci lain ditolak. */
export function object<R extends Shape, O extends Shape>(required: R, optional: O = {} as O) {
  return (v: unknown): Parsed<Infer<R> & Partial<Infer<O>>> => {
    const f: Fields = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, fields: { _: "Send a JSON object." } };
    const src = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src)) if (!(k in required) && !(k in optional)) f[k] = "Unknown field.";
    for (const [k, c] of Object.entries(required)) {
      if (!(k in src)) { f[k] = "Required."; continue; }
      const r = c(src[k], k, f); if (r !== undefined) out[k] = r;
    }
    for (const [k, c] of Object.entries(optional)) {
      if (!(k in src) || src[k] === undefined) continue;
      const r = c(src[k], k, f); if (r !== undefined) out[k] = r;
    }
    return Object.keys(f).length ? { ok: false, fields: f } : { ok: true, value: out as Infer<R> & Partial<Infer<O>> };
  };
}

/** Semua kunci opsional, minimal satu harus ada (untuk PATCH). */
export function patch<S extends Shape>(shape: S) {
  const inner = object({}, shape);
  return (v: unknown): Parsed<Partial<Infer<S>>> => {
    const r = inner(v);
    if (!r.ok) return r;
    if (Object.keys(r.value).length === 0) return { ok: false, fields: { _: "Send at least one field to change." } };
    return r as Parsed<Partial<Infer<S>>>;
  };
}

/** Tanggal `YYYY-MM-DD` atau teks kosong (tanggal opsional di domain). */
export const dateOrEmpty: Check<string> = (v, p, f) => (v === "" ? "" : date(v, p, f));
/** Bilangan berhingga (boleh desimal) dalam rentang. */
export const num = (min: number, max: number): Check<number> => (v, p, f) => {
  if (typeof v !== "number" || !Number.isFinite(v)) { f[p] = "Must be a number."; return undefined; }
  if (v < min || v > max) { f[p] = `Must be between ${min} and ${max}.`; return undefined; }
  return v;
};
/** Pasangan [tanggal, teks] (riwayat). */
export const dateText = (max: number): Check<[string, string]> => (v, p, f) => {
  if (!Array.isArray(v) || v.length !== 2) { f[p] = "Must be [date, text]."; return undefined; }
  const a = date(v[0], `${p}[0]`, f), b = str({ min: 1, max })(v[1], `${p}[1]`, f);
  return a !== undefined && b !== undefined ? [a, b] : undefined;
};
/** Sub-objek bersarang dengan galat diberi awalan jalur. */
export function nested<T>(parse: (v: unknown) => Parsed<T>): Check<T> {
  return (v, p, f) => {
    const r = parse(v);
    if (r.ok) return r.value;
    for (const [k, m] of Object.entries(r.fields)) f[k === "_" ? p : `${p}.${k}`] = m;
    return undefined;
  };
}

/** Nilai boleh `null` (untuk mengosongkan kolom lewat PATCH); selain itu mengikuti validator. */
export const nullable = <T>(c: Check<T>): Check<T | null> => (v, p, f) => (v === null ? null : c(v, p, f));
