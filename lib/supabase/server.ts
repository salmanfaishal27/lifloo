import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import { hardenCookieOptions } from "./cookie-options";

/**
 * Klien Supabase berbasis sesi pengguna untuk komponen server, server action, dan route handler.
 * Memakai kunci publishable + cookie sesi, jadi RLS tetap berlaku. Dibuat PER REQUEST
 * (jangan di-cache di level modul: di Workers isolat dipakai bersama banyak request).
 */
export async function createSupabaseServerClient() {
  const cfg = getSupabaseConfig();
  if (!cfg) throw new Error("Supabase belum dikonfigurasi (NEXT_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY).");
  const store = await cookies();
  return createServerClient(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, hardenCookieOptions(options)));
        } catch {
          // Dipanggil dari Server Component (cookie read-only): aman diabaikan,
          // middleware yang menyegarkan sesi.
        }
      },
    },
  });
}
