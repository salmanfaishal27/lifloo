import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/auth/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Tujuan redirect OAuth (PKCE): menukar `code` dengan sesi lalu mengalihkan ke `next` yang aman.
 * Semua kegagalan (termasuk akun Google yang ditolak hook allowlist) dipetakan ke satu
 * pesan generik `/login?error=signin` agar tidak membocorkan apakah suatu email terdaftar.
 */
export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url);
  const fail = () => NextResponse.redirect(`${origin}/login?error=signin`);

  if (searchParams.get("error") || searchParams.get("error_description")) return fail();
  const code = searchParams.get("code");
  if (!code) return fail();

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail();
  } catch {
    return fail();
  }
  const next = safeNextPath(searchParams.get("next"));
  // `origin` berasal dari URL request itu sendiri; `next` sudah dipastikan path internal.
  return NextResponse.redirect(`${origin}${next}`);
}
