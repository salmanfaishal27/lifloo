import { DEMO_SESSION_COOKIE } from "./demo-session";
import { resolveAuthMode, type AuthEnv, type AuthMode } from "./mode";
import { isDemoPage } from "./visitor";
import { safeNextPath } from "./safe-redirect";

/** Rute yang boleh diakses tanpa sesi. */
export function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/about" || pathname === "/auth/callback" || pathname === "/auth/signout"
    // MCP: diautentikasi sendiri dengan Bearer token (lib/api/mcp.ts); metadata-nya memang publik.
    || pathname === "/api/mcp" || pathname === "/.well-known/oauth-protected-resource"
    || pathname === "/.well-known/oauth-protected-resource/api/mcp";
}

export type GuardDecision =
  | { type: "next" }
  | { type: "redirect"; to: string }
  /** Konfigurasi tidak valid: tolak melayani (503). */
  | { type: "refuse"; reason: string };

export interface GuardInput {
  env: AuthEnv;
  pathname: string;
  /** Metode HTTP; bawaan GET. */
  method?: string;
  search?: string;
  /** Nilai cookie `lifloo_demo_session` (hanya dipertimbangkan di mode demo). */
  demoCookie?: string | undefined;
  /** Sesi Supabase valid (hasil getClaims di server). */
  hasSupabaseSession: boolean;
  /** Ada cookie sesi Supabase tetapi tidak valid lagi → kedaluwarsa. */
  hadSupabaseCookie?: boolean;
  /** Browser tanpa jejak sesi sama sekali (lib/auth/visitor.ts). Hanya ini yang boleh melihat demo. */
  visitor?: boolean;
}

export function decideAccess(i: GuardInput): GuardDecision {
  const m = resolveAuthMode(i.env);
  if (!m.ok) return { type: "refuse", reason: m.reason };
  const authed = isAuthed(m.mode, i);
  if (i.pathname === "/login") {
    return authed ? { type: "redirect", to: "/overview" } : { type: "next" };
  }
  if (isPublicPath(i.pathname)) return { type: "next" };
  if (authed) return { type: "next" };
  // Tanpa sesi: halaman aplikasi tampil sebagai demo (layout tidak memuat data apa pun dari database).
  if (m.mode === "supabase" && i.visitor && isDemoPage(i.pathname) && ["GET", "HEAD"].includes(i.method ?? "GET")) return { type: "next" };
  const next = safeNextPath(i.pathname + (i.search ?? ""), "");
  const q = new URLSearchParams();
  if (i.hadSupabaseCookie && m.mode === "supabase") q.set("reason", "expired");
  if (next && next !== "/overview" && next !== "/") q.set("next", next);
  const qs = q.toString();
  return { type: "redirect", to: qs ? `/login?${qs}` : "/login" };
}

function isAuthed(mode: AuthMode, i: GuardInput): boolean {
  // Cookie demo TIDAK PERNAH diterima di mode supabase.
  if (mode === "demo") return i.demoCookie === "1";
  return i.hasSupabaseSession;
}

export { DEMO_SESSION_COOKIE };
