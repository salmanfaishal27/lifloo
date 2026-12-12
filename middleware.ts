import { NextResponse, type NextRequest } from "next/server";
import { decideAccess } from "@/lib/auth/guard";
import { DEMO_SESSION_COOKIE } from "@/lib/auth/demo-session";
import { readAuthEnv, resolveAuthMode } from "@/lib/auth/mode";
import { carryOver, hasSupabaseCookie, updateSession } from "@/lib/supabase/middleware";

/**
 * Melindungi SEMUA rute aplikasi. Mode `supabase`: sesi disegarkan dan divalidasi di server
 * (getClaims). Mode `demo`: hanya development. Konfigurasi salah → 503 (fail closed).
 * Hanya API Web; tidak ada API khusus Node.
 */
export async function middleware(req: NextRequest) {
  const env = readAuthEnv();
  const m = resolveAuthMode(env);
  const { pathname, search } = req.nextUrl;

  if (!m.ok) return refuse();

  let supabase: Awaited<ReturnType<typeof updateSession>> | null = null;
  if (m.mode === "supabase") {
    supabase = await updateSession(req);
    if (!supabase.configured) return refuse();
  }

  const decision = decideAccess({
    env,
    pathname,
    search,
    demoCookie: m.mode === "demo" ? req.cookies.get(DEMO_SESSION_COOKIE)?.value : undefined,
    hasSupabaseSession: supabase?.authenticated ?? false,
    hadSupabaseCookie: supabase?.hadCookie ?? hasSupabaseCookie(req),
  });

  if (decision.type === "refuse") return refuse();
  if (decision.type === "redirect") {
    // API: jawab 401 JSON (bukan redirect HTML ke /login); klien yang memanggil fetch membutuhkan status yang jelas.
    if (pathname.startsWith("/api/")) {
      const res = NextResponse.json(
        { error: { code: "unauthenticated", message: "Sign in again to continue." } },
        { status: 401, headers: { "Cache-Control": "no-store, private" } },
      );
      return supabase ? carryOver(supabase.response, res) : res;
    }
    const res = NextResponse.redirect(new URL(decision.to, req.url));
    return supabase ? carryOver(supabase.response, res) : res;
  }
  return supabase ? supabase.response : NextResponse.next();
}

function refuse() {
  return new NextResponse("Service unavailable: authentication is misconfigured.", {
    status: 503,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|json|txt|webmanifest)$).*)"],
};
