/**
 * Error repository yang dipakai SEMUA adapter (memory, supabase, http) agar UI dan route handler
 * dapat membedakan kegagalan tanpa membaca pesan database. Pesan di sini aman ditampilkan ke pengguna.
 */
export type RepoErrorCode = "not_found" | "conflict" | "invalid" | "integrity" | "unavailable" | "unauthenticated" | "not_connected";

export class RepoError extends Error {
  constructor(public readonly code: RepoErrorCode, message: string) {
    super(message);
    this.name = "RepoError";
  }
}
export class NotFoundError extends RepoError {
  constructor(what: string) { super("not_found", `${what} not found`); this.name = "NotFoundError"; }
}
/** Bentrok dengan data yang ada (nama kembar, kunci idempotensi dipakai transaksi lain, dipakai data lain). */
export class ConflictError extends RepoError {
  constructor(message: string) { super("conflict", message); this.name = "ConflictError"; }
}
/** Input ditolak aturan data (kategori tidak cocok, akun tidak ditemukan, nominal di luar batas). */
export class InvalidInputError extends RepoError {
  constructor(message: string) { super("invalid", message); this.name = "InvalidInputError"; }
}
/** Data di database tidak sesuai bentuk yang diharapkan (mis. nominal di atas 2^53). Jangan ditebak. */
export class DataIntegrityError extends RepoError {
  constructor(message: string) { super("integrity", message); this.name = "DataIntegrityError"; }
}
/** Database/jaringan tidak dapat dijangkau atau menolak tanpa alasan yang bisa dijelaskan. */
export class UnavailableError extends RepoError {
  constructor(message = "The data service is unavailable. Nothing was saved.") { super("unavailable", message); this.name = "UnavailableError"; }
}
/** Sesi berakhir/tidak ada. UI mengarahkan ke halaman login. */
export class UnauthenticatedError extends RepoError {
  constructor() { super("unauthenticated", "Your session has expired. Sign in again; nothing was saved."); this.name = "UnauthenticatedError"; }
}

/**
 * Modul belum tersambung ke database (Activities/Inbox/Agenda, Knowledge, Growth, Top 3, Links, Focus saat
 * DATA_MODE=supabase). Operasi TULIS ditolak agar tidak ada yang tampak "tersimpan" padahal hilang saat muat ulang.
 */
export class NotConnectedError extends RepoError {
  constructor(message: string = NOT_CONNECTED_MESSAGE) { super("not_connected", message); this.name = "NotConnectedError"; }
}
/** Tabel Activities (tasks/subtasks/inbox) belum ada di database: migrasi belum diterapkan. Baca = kosong, tulis ditolak dengan pesan ini. */
export const ACTIVITIES_UNAVAILABLE_MESSAGE = "Activities database is not set up yet. Nothing was saved.";
/** Tabel `agenda_items` tidak bisa dibaca di database (belum ada / belum diizinkan). Baca = kosong, tulis ditolak dengan pesan ini. */
export const AGENDA_UNAVAILABLE_MESSAGE = "The agenda database is not available right now. Nothing was saved.";
/** Fungsi RPC `recategorize_transactions` belum ada di database (migrasi 20261216000000 belum diterapkan pemilik). */
export const RECATEGORIZE_UNAVAILABLE_MESSAGE = "Bulk recategorize is not set up in the database yet (migration 20261216000000 has not been applied). Nothing was changed.";
/** Kolom `habits.goal_id` belum ada di database (migrasi 20261219000000 belum diterapkan pemilik). Baca = tanpa tautan, tulis tautan ditolak. */
export const HABIT_GOAL_LINK_UNAVAILABLE_MESSAGE = "Linking habits to goals is not set up in the database yet (migration 20261219000000 has not been applied). Nothing was saved.";
/** Penjaga token OAuth menolak karena migrasi 20261230000000 (akses penuh connector) belum diterapkan pemilik. */
export const CONNECTOR_ACCESS_UNAVAILABLE_MESSAGE = "The database update for connected apps has not been applied yet (migration 20261230000000_mcp_oauth_full.sql), so this change was refused. Nothing was changed. It still works in the LIFLOO app.";
export const NOT_CONNECTED_MESSAGE = "This module is not saved to the database yet. Nothing was saved.";

/** Pesan aman untuk pengguna dari error apa pun (hanya RepoError yang pesannya ditampilkan apa adanya). */
export function userMessage(e: unknown): string {
  return e instanceof RepoError ? e.message : "Something went wrong. Nothing was saved.";
}

/**
 * Pesan toast untuk penolakan promise yang tidak ditangani (event handler UI yang memanggil repository tanpa catch).
 * Hanya RepoError yang ditampilkan; sesi berakhir ditangani pengarah ke /login, jadi tidak di-toast.
 */
export function unhandledRepoMessage(reason: unknown): string | null {
  return reason instanceof RepoError && reason.code !== "unauthenticated" ? reason.message : null;
}
