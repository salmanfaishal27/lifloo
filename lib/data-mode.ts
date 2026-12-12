/**
 * Mode sumber data (fail closed). Fungsi murni tanpa akses process.env agar mudah diuji.
 *
 * - `memory`  : data contoh di memori (default development & tes). TIDAK menyimpan apa pun.
 * - `supabase`: modul slice 1 (Finance + Settings) dibaca/ditulis lewat server ke Supabase (RLS aktif).
 *               Modul lain tetap data contoh (memory) sampai adapternya ada.
 *
 * Aturan (lihat lib/data-mode.test.ts):
 *  1. Nilai selain memory/supabase -> ditolak (503).
 *  2. APP_ENV=production|staging + DATA_MODE=memory + AUTH_MODE=supabase -> ditolak: login nyata tetapi
 *     data palsu yang tampak "tersimpan" adalah keadaan berbahaya yang tidak boleh terjadi diam-diam.
 *  3. APP_ENV=production|staging + DATA_MODE kosong:
 *       - REQUIRE_EXPLICIT_DATA_MODE=true  -> ditolak (fail closed penuh).
 *       - false (masa transisi, lihat docs/DEPLOYMENT.md) -> jalan sebagai memory dengan `implicit:true`;
 *         UI menampilkan banner peringatan permanen dan log server memberi peringatan. Tidak diam-diam.
 *  4. Di luar production/staging (development/test) kosong = memory.
 *  5. DATA_MODE=supabase membutuhkan AUTH_MODE=supabase (sesi pengguna nyata); demo + supabase ditolak.
 */
export type DataMode = "memory" | "supabase";

/**
 * Masa transisi: production saat ini belum punya variabel DATA_MODE. Memaksa kegagalan runtime
 * sekarang akan mematikan situs yang sedang berjalan. Ubah ke `true` (commit kecil) setelah pemilik
 * mengisi DATA_MODE di semua Environment.
 */
export const REQUIRE_EXPLICIT_DATA_MODE = false;

export interface DataModeEnv {
  DATA_MODE?: string;
  APP_ENV?: string;
  AUTH_MODE?: string;
}

export type DataModeReason =
  | "invalid-mode"
  | "memory-in-deployed-env"
  | "missing-in-deployed-env"
  | "supabase-needs-supabase-auth";

export type DataModeResult =
  | { ok: true; mode: DataMode; /** true = DATA_MODE kosong di staging/production (masa transisi) */ implicit: boolean }
  | { ok: false; reason: DataModeReason };

export function resolveDataMode(env: DataModeEnv, opts: { requireExplicit?: boolean } = {}): DataModeResult {
  const requireExplicit = opts.requireExplicit ?? REQUIRE_EXPLICIT_DATA_MODE;
  const raw = (env.DATA_MODE ?? "").trim().toLowerCase();
  const appEnv = (env.APP_ENV ?? "").trim().toLowerCase();
  const authMode = (env.AUTH_MODE ?? "").trim().toLowerCase() || "supabase";
  const deployed = appEnv === "production" || appEnv === "staging";

  if (raw !== "" && raw !== "memory" && raw !== "supabase") return { ok: false, reason: "invalid-mode" };

  if (raw === "") {
    if (!deployed) return { ok: true, mode: "memory", implicit: false };
    if (requireExplicit) return { ok: false, reason: "missing-in-deployed-env" };
    if (authMode === "supabase") return { ok: true, mode: "memory", implicit: true };
    return { ok: true, mode: "memory", implicit: false };
  }
  if (raw === "memory") {
    if (deployed && authMode === "supabase") return { ok: false, reason: "memory-in-deployed-env" };
    return { ok: true, mode: "memory", implicit: false };
  }
  if (authMode !== "supabase") return { ok: false, reason: "supabase-needs-supabase-auth" };
  return { ok: true, mode: "supabase", implicit: false };
}

/** Baca dari process.env (server saja). Jangan dipakai di komponen klien. */
export function readDataModeEnv(): DataModeEnv {
  return { DATA_MODE: process.env.DATA_MODE, APP_ENV: process.env.APP_ENV, AUTH_MODE: process.env.AUTH_MODE };
}

export const DATA_MODE_MESSAGES: Record<DataModeReason, string> = {
  "invalid-mode": "DATA_MODE must be 'memory' or 'supabase'.",
  "memory-in-deployed-env": "DATA_MODE=memory is not allowed on staging/production with real sign-in: data would look saved but is not.",
  "missing-in-deployed-env": "DATA_MODE must be set explicitly on staging/production.",
  "supabase-needs-supabase-auth": "DATA_MODE=supabase requires AUTH_MODE=supabase.",
};
