/**
 * Cegah open redirect: hanya path internal (diawali satu "/") yang diterima.
 * Menolak "//host", "/\host", skema (http:, javascript:), karakter kontrol, dan
 * loop ke /login atau /auth/*. Mengembalikan fallback bila tidak aman.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/overview"): string {
  if (!next || typeof next !== "string") return fallback;
  if (next.length > 512) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  let url: URL;
  try {
    url = new URL(next, "http://internal.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://internal.invalid") return fallback;
  if (url.pathname === "/login" || url.pathname.startsWith("/auth/")) return fallback;
  return url.pathname + url.search + url.hash;
}
