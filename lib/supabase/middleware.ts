import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "./config";
import { hardenCookieOptions } from "./cookie-options";
import { isSessionCookie } from "../auth/visitor";

export interface SessionResult {
  response: NextResponse;
  /** Sesi tervalidasi (tanda tangan JWT diverifikasi lewat getClaims), bukan sekadar cookie ada. */
  authenticated: boolean;
  hadCookie: boolean;
  configured: boolean;
}

/** Cookie sesi Supabase berawalan `sb-`. */
export function hasSupabaseCookie(req: NextRequest): boolean {
  return req.cookies.getAll().some((c) => isSessionCookie(c.name));
}

/**
 * Menyegarkan sesi dan memvalidasinya di server dengan `getClaims()` (metode yang disarankan
 * Supabase; bukan `getSession()`). Hanya API Web (fetch/crypto), tanpa API khusus Node.
 */
export async function updateSession(req: NextRequest): Promise<SessionResult> {
  let response = NextResponse.next({ request: req });
  const cfg = getSupabaseConfig();
  const hadCookie = hasSupabaseCookie(req);
  if (!cfg) return { response, authenticated: false, hadCookie, configured: false };

  const supabase = createServerClient(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        response = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, hardenCookieOptions(options)));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  let authenticated = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    authenticated = !error && !!data?.claims?.sub;
  } catch {
    authenticated = false;
  }
  return { response, authenticated, hadCookie, configured: true };
}

/** Salin cookie/header sesi baru ke respons lain (mis. redirect) agar token yang disegarkan tidak hilang. */
export function carryOver(from: NextResponse, to: NextResponse): NextResponse {
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  ["cache-control", "expires", "pragma"].forEach((h) => {
    const v = from.headers.get(h);
    if (v) to.headers.set(h, v);
  });
  return to;
}
