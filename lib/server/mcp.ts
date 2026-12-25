import { createClient } from "@supabase/supabase-js";
import { readDataModeEnv, resolveDataMode } from "@/lib/data-mode";
import { getSupabaseConfig } from "@/lib/supabase/config";

/** Origin publik: APP_URL bila diset, kalau tidak dari permintaan. */
export function appBaseUrl(req: Request): string {
  return (process.env.APP_URL?.trim() || new URL(req.url).origin).replace(/\/$/, "");
}

/** Konfigurasi MCP, atau null bila aplikasi tidak berjalan dengan data Supabase. */
export function mcpConfig() {
  const dm = resolveDataMode(readDataModeEnv());
  const cfg = getSupabaseConfig();
  if (!cfg || !dm.ok || dm.mode !== "supabase") return null;
  return {
    issuer: `${cfg.url.replace(/\/$/, "")}/auth/v1`,
    // Dibuat per permintaan; kunci publishable + token pengguna, jadi RLS berlaku.
    clientFor: (token: string) => createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    }),
  };
}
