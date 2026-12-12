/**
 * Error repository yang dipakai SEMUA adapter (memory, supabase, http) agar UI dan route handler
 * dapat membedakan kegagalan tanpa membaca pesan database. Pesan di sini aman ditampilkan ke pengguna.
 */
export type RepoErrorCode = "not_found" | "conflict" | "invalid" | "integrity" | "unavailable" | "unauthenticated";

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

/** Pesan aman untuk pengguna dari error apa pun (hanya RepoError yang pesannya ditampilkan apa adanya). */
export function userMessage(e: unknown): string {
  return e instanceof RepoError ? e.message : "Something went wrong. Nothing was saved.";
}
