/**
 * Header keamanan untuk SEMUA respons (halaman, /api, aset). Murni dan statis: dihitung sekali saat
 * build/start lewat `headers()` di next.config.mjs, jadi NOL kerja per-request di Worker (hindari Error 1102).
 *
 * CSP dikirim sebagai Report-Only: Next.js App Router menyisipkan skrip inline (bootstrap RSC) yang
 * tanpa nonce hanya bisa diizinkan dengan 'unsafe-inline'. Mode enforce butuh nonce per-request (middleware
 * + rendering dinamis) dan belum terbukti di build OpenNext nyata; lihat docs/PHASE8-SECURITY.md.
 */
export interface HeaderKV { key: string; value: string }

/** Ambil origin (skema+host) dari URL Supabase publik; null bila kosong/tidak valid/bukan https (kecuali localhost). */
export function supabaseOrigin(url: string | undefined): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return u.origin;
  } catch {
    return null;
  }
}

function wsOrigin(origin: string): string {
  return origin.replace(/^http/, "ws");
}

export function buildCsp(supabaseUrl: string | undefined, opts: { dev?: boolean } = {}): string {
  const sb = supabaseOrigin(supabaseUrl);
  const connect = ["'self'", ...(sb ? [sb, wsOrigin(sb)] : [])];
  // Dev: React butuh eval untuk debugging; produksi TIDAK pernah memakai unsafe-eval.
  const script = ["'self'", "'unsafe-inline'", ...(opts.dev ? ["'unsafe-eval'"] : [])];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": script,
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": connect,
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", ...(sb ? [sb] : []), "https://accounts.google.com"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}

export function securityHeaders(env: { supabaseUrl?: string; dev?: boolean } = {}): HeaderKV[] {
  return [
    { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Content-Security-Policy-Report-Only", value: buildCsp(env.supabaseUrl, { dev: env.dev }) },
  ];
}
