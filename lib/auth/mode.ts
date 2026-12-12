/**
 * Mode autentikasi (fail closed).
 *
 * - `supabase` (default): sesi nyata Supabase Auth (Google OAuth).
 * - `demo`: cookie penanda tanpa keamanan. HANYA boleh bila APP_ENV=development.
 *
 * Fungsi murni (tanpa akses process.env) agar mudah diuji dan aman dipakai di middleware.
 * Bila konfigurasi tidak valid, hasilnya `ok:false` dan pemanggil WAJIB menolak melayani.
 */
export type AuthMode = "supabase" | "demo";

export type AuthModeResult =
  | { ok: true; mode: AuthMode }
  | { ok: false; reason: "invalid-mode" | "demo-outside-development" };

export interface AuthEnv {
  AUTH_MODE?: string;
  APP_ENV?: string;
}

export function resolveAuthMode(env: AuthEnv): AuthModeResult {
  const raw = (env.AUTH_MODE ?? "").trim().toLowerCase();
  const mode = raw === "" ? "supabase" : raw;
  if (mode !== "supabase" && mode !== "demo") return { ok: false, reason: "invalid-mode" };
  if (mode === "demo" && (env.APP_ENV ?? "").trim().toLowerCase() !== "development") {
    return { ok: false, reason: "demo-outside-development" };
  }
  return { ok: true, mode };
}

/** Baca dari process.env (runtime Workers dengan nodejs_compat mengisinya dari `vars`). */
export function readAuthEnv(): AuthEnv {
  return { AUTH_MODE: process.env.AUTH_MODE, APP_ENV: process.env.APP_ENV };
}
