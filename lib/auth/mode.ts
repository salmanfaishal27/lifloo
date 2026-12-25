/**
 * Mode autentikasi (fail closed).
 *
 * - `supabase` (default): sesi nyata Supabase Auth (Google OAuth).
 * - `demo`: cookie penanda tanpa keamanan. HANYA boleh bila APP_ENV=development.
 * - `showcase`: demo portofolio publik (Worker terpisah, docs/SHOWCASE.md). Hanya bila AUTH_MODE dan APP_ENV
 *   KEDUANYA `showcase` dan tidak ada satu pun konfigurasi data nyata (Supabase, kunci API) di lingkungan.
 *   Production/staging tidak bisa masuk ke mode ini hanya karena satu variabel salah.
 *
 * Fungsi murni (tanpa akses process.env) agar mudah diuji dan aman dipakai di middleware.
 * Bila konfigurasi tidak valid, hasilnya `ok:false` dan pemanggil WAJIB menolak melayani.
 */
export type AuthMode = "supabase" | "demo" | "showcase";

export type AuthModeResult =
  | { ok: true; mode: AuthMode }
  | { ok: false; reason: "invalid-mode" | "demo-outside-development" | "showcase-mismatch" | "showcase-with-live-config" };

export interface AuthEnv {
  AUTH_MODE?: string;
  APP_ENV?: string;
  DATA_MODE?: string;
  /** Ada URL/kunci/rahasia layanan nyata di lingkungan (nilainya tidak dibawa). */
  liveConfig?: boolean;
}

export function resolveAuthMode(env: AuthEnv): AuthModeResult {
  const raw = (env.AUTH_MODE ?? "").trim().toLowerCase();
  const mode = raw === "" ? "supabase" : raw;
  const showcaseEnv = (env.APP_ENV ?? "").trim().toLowerCase() === "showcase";
  if (mode !== "supabase" && mode !== "demo" && mode !== "showcase") return { ok: false, reason: "invalid-mode" };
  if ((mode === "showcase") !== showcaseEnv) return { ok: false, reason: "showcase-mismatch" };
  if (mode === "showcase" && (env.liveConfig || !["", "memory"].includes((env.DATA_MODE ?? "").trim().toLowerCase()))) {
    return { ok: false, reason: "showcase-with-live-config" };
  }
  if (mode === "demo" && (env.APP_ENV ?? "").trim().toLowerCase() !== "development") {
    return { ok: false, reason: "demo-outside-development" };
  }
  return { ok: true, mode };
}

/** Baca dari process.env (runtime Workers dengan nodejs_compat mengisinya dari `vars`). */
export function readAuthEnv(): AuthEnv {
  return { AUTH_MODE: process.env.AUTH_MODE, APP_ENV: process.env.APP_ENV, DATA_MODE: process.env.DATA_MODE, liveConfig: hasLiveConfig() };
}

/** Nama ditulis literal: NEXT_PUBLIC_* dibakukan saat build, jadi artefak build produksi pun terdeteksi di sini. */
function hasLiveConfig(): boolean {
  return [
    process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.ANTHROPIC_API_KEY, process.env.NOTION_API_KEY, process.env.NOTION_DATABASE_ID, process.env.GOOGLE_CALENDAR_ICS_URL,
  ].some((v) => !!v?.trim());
}

/** true hanya bila mode showcase aktif dan sah. */
export function isShowcase(env: AuthEnv = readAuthEnv()): boolean {
  const m = resolveAuthMode(env);
  return m.ok && m.mode === "showcase";
}
