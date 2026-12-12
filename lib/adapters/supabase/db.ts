/**
 * Helper database untuk adapter Supabase: penerjemahan error PostgREST/Postgres ke RepoError
 * (tanpa membocorkan pesan SQL, nama tabel, atau isi baris), paginasi, dan konversi angka aman.
 */
import {
  ConflictError, DataIntegrityError, InvalidInputError, NotFoundError, RepoError, UnavailableError,
} from "../../repositories/errors";

export interface PgError { code?: string | null; message?: string | null }
export interface PgResult<T> { data: T | null; error: PgError | null }

/**
 * Terjemahkan error database. HANYA kode (bukan pesan) yang dicatat di log server;
 * pesan ke pemanggil adalah teks tetap.
 */
export function toRepoError(err: PgError, ctx: string): RepoError {
  const code = err.code ?? "";
  if (code !== "23505" && code !== "23503" && code !== "23514" && code !== "P0002") {
    console.error(`[db] ${ctx} failed (code ${code || "unknown"})`);
  }
  switch (code) {
    case "23505": return new ConflictError("That record already exists (duplicate name, period or request key).");
    case "55000": return new ConflictError("That transfer was already cancelled. Record a new transfer instead.");
    case "23503": return new InvalidInputError("A referenced account, category or record was not found.");
    case "23514": case "22004": return new InvalidInputError("The data was rejected by the validation rules (for example amount, date or accounts).");
    case "22P02": case "22003": case "22007": case "22008": return new InvalidInputError("A value has an invalid format or is out of range.");
    case "P0002": return new NotFoundError("Record");
    default: return new UnavailableError();
  }
}

/** Ambil `data` atau lempar RepoError. */
export function unwrap<T>(res: PgResult<T>, ctx: string): T {
  if (res.error) throw toRepoError(res.error, ctx);
  if (res.data === null || res.data === undefined) throw new UnavailableError();
  return res.data;
}

const PAGE = 1000; // batas default PostgREST (max_rows); halaman dibaca sampai habis
const MAX_ROWS = 200_000;

/** Baca semua baris dengan paginasi (PostgREST memotong diam-diam di 1000 baris). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<PgResult<T[]>>,
  ctx: string,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = unwrap(await page(from, from + PAGE - 1), ctx);
    out.push(...rows);
    if (rows.length < PAGE) return out;
    if (out.length >= MAX_ROWS) throw new DataIntegrityError("Too many rows to load safely.");
  }
}

/** bigint dari PostgREST (angka JSON atau string) -> number, hanya bila aman (<= 2^53-1). */
export function toSafeInt(v: unknown, field: string): number {
  if (typeof v === "number" && Number.isSafeInteger(v)) return v;
  if (typeof v === "string" && /^-?\d+$/.test(v)) {
    const n = Number(v);
    if (Number.isSafeInteger(n)) return n;
  }
  throw new DataIntegrityError(`A stored amount (${field}) is outside the safe range and was not loaded.`);
}

export const MAX_AMOUNT = 1_000_000_000_000; // sama dengan CHECK transactions.amount

/** Validasi nominal rupiah sebelum menulis. */
export function assertRupiah(v: unknown, field: string, o: { min: number; max?: number }): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < o.min || v > (o.max ?? MAX_AMOUNT)) {
    throw new InvalidInputError(`${field} must be a whole number of rupiah between ${o.min} and ${o.max ?? MAX_AMOUNT}.`);
  }
  return v;
}
