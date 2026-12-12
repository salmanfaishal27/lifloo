/**
 * ⚠️ SIMULASI SAJA — BUKAN AUTENTIKASI.
 *
 * Autentikasi nyata (Google Sign-In untuk satu email pemilik, sesi server, cookie httpOnly
 * bertanda tangan) BELUM dibuat; keputusan terbukanya menunggu pemilik
 * (docs/DATA-ARCHITECTURE.md §7). Di tahap UI ini "sesi" hanyalah cookie penanda biasa
 * agar guard route dan alur Masuk/Keluar dapat dicoba. Siapa pun dapat membuatnya sendiri,
 * jadi JANGAN dipakai untuk melindungi data nyata. Tidak ada kredensial yang disimpan di repo.
 */
export const DEMO_SESSION_COOKIE = "lifloo_demo_session";

export function startDemoSession(): void {
  document.cookie = `${DEMO_SESSION_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}

export function endDemoSession(): void {
  document.cookie = `${DEMO_SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
}
