/** Helper HTTP untuk route handler /api/v1: respons JSON seragam, pemeriksaan origin, batas ukuran body. */
import { RepoError } from "../repositories/errors";
import type { Fields } from "./validate";

export const MAX_BODY_BYTES = 64 * 1024;

const BASE_HEADERS = {
  "Cache-Control": "no-store, private",
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
};

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...extra } });
}
export function fail(status: number, code: string, message: string, fields?: Fields, extra?: Record<string, string>): Response {
  return json(status, { error: { code, message, ...(fields ? { fields } : {}) } }, extra);
}

/** RepoError -> status HTTP. Pesan RepoError aman ditampilkan; error lain tidak pernah dibocorkan. */
export function repoErrorResponse(e: unknown): Response {
  if (e instanceof RepoError) {
    const status = { not_found: 404, conflict: 409, invalid: 422, integrity: 500, unavailable: 503, unauthenticated: 401, not_connected: 501 }[e.code];
    return fail(status, e.code, e.message);
  }
  console.error(`[api] unexpected ${e instanceof Error ? e.name : "error"}`);
  return fail(500, "internal", "Something went wrong on the server. Nothing was saved.");
}

/**
 * CSRF: metode tulis harus berasal dari origin yang sama. Cookie sesi SameSite sudah membantu;
 * ini lapis kedua. Browser selalu mengirim Sec-Fetch-Site dan/atau Origin pada fetch tulis;
 * permintaan tanpa keduanya ditolak (bukan dari halaman kita).
 */
export function checkSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (origin) {
    try { return new URL(origin).origin === new URL(req.url).origin; } catch { return false; }
  }
  return site === "same-origin";
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; res: Response };

/** Baca body JSON dengan batas ukuran (juga untuk transfer chunked tanpa Content-Length). */
export async function readJsonBody(req: Request): Promise<BodyResult> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!ct.startsWith("application/json")) return { ok: false, res: fail(415, "unsupported_media_type", "Send the body as application/json.") };
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return { ok: false, res: fail(413, "too_large", `Request body is too large (max ${MAX_BODY_BYTES / 1024} KB).`) };
  let text = "";
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { void reader.cancel(); return { ok: false, res: fail(413, "too_large", `Request body is too large (max ${MAX_BODY_BYTES / 1024} KB).`) }; }
      chunks.push(value);
    }
    const all = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.byteLength; }
    text = new TextDecoder().decode(all);
  }
  try { return { ok: true, value: JSON.parse(text) }; } catch {
    return { ok: false, res: fail(400, "invalid_json", "The request body is not valid JSON.") };
  }
}
