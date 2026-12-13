/**
 * Atribut cookie sesi. Bawaan @supabase/ssr: httpOnly=false, tanpa Secure. LIFLOO tidak memakai klien browser
 * Supabase (semua akses sesi di server: middleware, route handler, server action), jadi JS di halaman
 * tidak perlu membaca token -> HttpOnly mengurangi dampak XSS. Secure di produksi (HTTPS); SameSite=Lax dipertahankan
 * (diperlukan agar cookie ikut pada redirect OAuth kembali dari Google).
 */
export function hardenCookieOptions<T extends object>(options: T | undefined, production = process.env.NODE_ENV === "production"): T & { httpOnly: true; secure: boolean; sameSite: "lax" | "strict" | "none" | boolean } {
  const o = (options ?? {}) as { sameSite?: "lax" | "strict" | "none" | boolean };
  return { ...(options as T), httpOnly: true, secure: production, sameSite: o.sameSite ?? "lax" };
}
