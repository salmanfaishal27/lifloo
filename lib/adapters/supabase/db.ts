/**
 * Helper database untuk adapter Supabase: penerjemahan error PostgREST/Postgres ke RepoError
 * (tanpa membocorkan pesan SQL, nama tabel, atau isi baris), paginasi, dan konversi angka aman.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidDate } from "../../domain/time";
import { isUuid } from "../../uuid";
import {
  ACTIVITIES_UNAVAILABLE_MESSAGE, AGENDA_UNAVAILABLE_MESSAGE, CONNECTOR_ACCESS_UNAVAILABLE_MESSAGE, HABIT_GOAL_LINK_UNAVAILABLE_MESSAGE, RECATEGORIZE_UNAVAILABLE_MESSAGE, ConflictError, DataIntegrityError, InvalidInputError, NotConnectedError, NotFoundError, RepoError, UnavailableError,
} from "../../repositories/errors";

export interface PgError { code?: string | null; message?: string | null }
export interface PgResult<T> { data: T | null; error: PgError | null }

/** Tabel/relasi belum ada: PostgREST PGRST205 (schema cache) atau Postgres 42P01 (undefined_table). */
export const isMissingTable = (err: PgError | null | undefined): boolean => err?.code === "PGRST205" || err?.code === "42P01";

/** Kolom belum ada: PostgREST PGRST204 (schema cache) atau Postgres 42703 (undefined_column). */
export const isMissingColumn = (err: PgError | null | undefined): boolean => err?.code === "PGRST204" || err?.code === "42703";

/** Fungsi RPC belum ada: PostgREST PGRST202 (schema cache) atau Postgres 42883 (undefined_function). */
export const isMissingFunction = (err: PgError | null | undefined): boolean => err?.code === "PGRST202" || err?.code === "42883";

/**
 * Terjemahkan error database. HANYA kode (bukan pesan) yang dicatat di log server;
 * pesan ke pemanggil adalah teks tetap.
 */
export function toRepoError(err: PgError, ctx: string): RepoError {
  const code = err.code ?? "";
  // Hanya token OAuth yang bisa menerima teks ini (penjaga migrasi 20261226 dan 20261230); 42501 lain tetap "tidak tersedia".
  if (code === "42501" && /^A connected app cannot (archive records|change that field)/.test(err.message ?? "")) return new NotConnectedError(CONNECTOR_ACCESS_UNAVAILABLE_MESSAGE);
  if (ctx === "rpc.recategorize_transactions" && isMissingFunction(err)) return new NotConnectedError(RECATEGORIZE_UNAVAILABLE_MESSAGE);
  if (isMissingColumn(err) && /^habits\./.test(ctx)) return new NotConnectedError(HABIT_GOAL_LINK_UNAVAILABLE_MESSAGE);
  if (code !== "23505" && code !== "23503" && code !== "23514" && code !== "P0002" && code !== "55006" && !(isMissingTable(err) && /^(tasks|task_subtasks|inbox|agenda_items|activities|rpc\.)/.test(ctx))) {
    console.error(`[db] ${ctx} failed (code ${code || "unknown"})`);
  }
  if (isMissingTable(err) && /^agenda_items/.test(ctx)) return new NotConnectedError(AGENDA_UNAVAILABLE_MESSAGE);
  if (isMissingTable(err) && /^(tasks|task_subtasks|inbox|activities|rpc\.(complete_task|process_inbox_item))/.test(ctx)) return new NotConnectedError(ACTIVITIES_UNAVAILABLE_MESSAGE);
  switch (code) {
    case "55006": return new ConflictError("The next period of this bill was already paid or changed. Undo or tidy that first.");
    case "23505": return new ConflictError("That record already exists (duplicate name, period or request key).");
    case "55000": return new ConflictError("That transfer was already cancelled. Record a new transfer instead.");
    case "23503": return new InvalidInputError("A referenced account, category or record was not found.");
    case "23514": case "22004": return new InvalidInputError("The data was rejected by the validation rules (for example amount, date or accounts).");
    case "22023": return new InvalidInputError("The request was rejected: check the categories and that at most 200 transactions are sent at once.");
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

/* ---------------- helper tulis generik (modul slice 2) ---------------- */
export type Row = Record<string, unknown>;
export const asStr = (v: unknown): string => (typeof v === "string" ? v : "");
export const nowIso = (): string => new Date().toISOString();

/** `numeric` dari PostgREST (angka atau string) -> number; null -> `undefined`. */
export function toNum(v: unknown, field: string): number | undefined {
  if (v === null || v === undefined) return undefined;
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new DataIntegrityError(`A stored value (${field}) is not a valid number and was not loaded.`);
  return n;
}

/** Waktu (timestamptz ISO) -> tanggal `YYYY-MM-DD` dan jam `HH:MM` di Asia/Jakarta (UTC+7, tanpa DST). */
export function jakartaParts(iso: unknown): { date: string; time: string } | null {
  if (typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const s = new Date(ms + 7 * 3600_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}
/** Tanggal (+ jam opsional) Asia/Jakarta -> timestamptz ISO dengan offset +07:00. */
export const jakartaIso = (date: string, time = "12:00"): string => `${date}T${time}:00+07:00`;

/** Perbarui satu baris milik pemilik (RLS) dan kembalikan baris baru. Tidak ada baris -> NotFoundError. */
export async function updateRow(db: SupabaseClient, table: string, id: string, set: Row, what: string): Promise<Row> {
  if (!isUuid(id)) throw new NotFoundError(what);
  if (Object.keys(set).length === 0) {
    const cur = await db.from(table).select("*").eq("id", id).is("archived_at", null).maybeSingle();
    if (cur.error) throw toRepoError(cur.error, `${table}.get`);
    if (!cur.data) throw new NotFoundError(what);
    return cur.data as Row;
  }
  const res = await db.from(table).update(set).eq("id", id).select("*").maybeSingle();
  if (res.error) throw toRepoError(res.error, `${table}.update`);
  if (!res.data) throw new NotFoundError(what);
  return res.data as Row;
}

/** Arsipkan (tidak menghapus). ID tidak dikenal / sudah diarsipkan = tidak melakukan apa-apa. */
export async function archiveRow(db: SupabaseClient, table: string, id: string): Promise<void> {
  if (!isUuid(id)) return;
  const res = await db.from(table).update({ archived_at: nowIso() }).eq("id", id).is("archived_at", null);
  if (res.error) throw toRepoError(res.error, `${table}.archive`);
}

/**
 * Insert idempoten: `opId` (UUID dari klien) dipakai sebagai id baris. Percobaan ulang dengan kunci yang sama
 * mengembalikan baris yang sudah ada (bukan duplikat); kunci yang sama dengan isi berbeda = ConflictError.
 */
export async function insertIdempotent(
  db: SupabaseClient, table: string, row: Row, opId: string | undefined, same: (existing: Row) => boolean,
): Promise<Row> {
  if (opId !== undefined && !isUuid(opId)) throw new InvalidInputError("Invalid request key.");
  const res = await db.from(table).insert(opId ? { ...row, id: opId } : row).select("*").single();
  if (!res.error) return res.data as Row;
  if (opId && res.error.code === "23505") {
    const ex = await db.from(table).select("*").eq("id", opId).maybeSingle();
    if (ex.error) throw toRepoError(ex.error, `${table}.replay`);
    if (ex.data) {
      if (same(ex.data as Row)) return ex.data as Row;
      throw new ConflictError("That request key was already used for different data. Reload and try again.");
    }
  }
  throw toRepoError(res.error, `${table}.insert`);
}

/** Validasi tanggal `YYYY-MM-DD` (kosong diperbolehkan bila `allowEmpty`). Mengembalikan nilai atau `null` untuk kosong. */
export function assertDate(v: unknown, field: string, o: { allowEmpty?: boolean; max?: string } = {}): string | null {
  if (v === "" || v === undefined || v === null) {
    if (o.allowEmpty) return null;
    throw new InvalidInputError(`${field} is required.`);
  }
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !isValidDate(v)) throw new InvalidInputError(`${field} must be a valid date (YYYY-MM-DD).`);
  if (o.max && v > o.max) throw new InvalidInputError(`${field} cannot be in the future.`);
  return v;
}
export function assertText(v: unknown, field: string, o: { min?: number; max: number }): string {
  if (typeof v !== "string") throw new InvalidInputError(`${field} must be text.`);
  const s = v.trim();
  if (s.length < (o.min ?? 0)) throw new InvalidInputError(`${field} is required.`);
  if (s.length > o.max) throw new InvalidInputError(`${field} must be at most ${o.max} characters.`);
  return s;
}
