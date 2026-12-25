/**
 * Konfigurasi klien Supabase. HANYA URL dan kunci *publishable* (aman untuk publik,
 * dibatasi RLS). JANGAN pernah memakai kunci secret/service_role di kode aplikasi ini.
 *
 * `process.env.NEXT_PUBLIC_*` harus ditulis literal agar dibakukan Next saat build.
 */
export interface SupabaseConfig { url: string; publishableKey: string }

export function getSupabaseConfig(): SupabaseConfig | null {
  // Lapis kedua di bawah lib/auth/mode.ts: Worker showcase tidak pernah membuat klien Supabase, apa pun konfigurasinya.
  if ([process.env.APP_ENV, process.env.AUTH_MODE].some((v) => v?.trim().toLowerCase() === "showcase")) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}
