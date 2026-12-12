"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Mulai login Google (PKCE): code verifier disimpan di cookie lewat klien server. */
export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = safeNextPath(String(formData.get("next") ?? ""));
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const base = (process.env.APP_URL?.trim() || (host ? `${proto}://${host}` : "")).replace(/\/$/, "");
  let url: string | undefined;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${base}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (!error) url = data.url;
  } catch { /* jatuh ke pesan galat generik */ }
  // redirect() melempar; harus di luar try/catch.
  redirect(url ?? "/login?error=signin");
}
