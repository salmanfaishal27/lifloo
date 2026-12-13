/**
 * Pemanggil HTTP bersama untuk adapter klien: galat jelas (tidak pernah "sukses" bila server gagal),
 * percobaan ulang HANYA untuk kegagalan jaringan pada penulisan ber-kunci idempotensi, dan 401 -> onUnauthenticated.
 */
import {
  ConflictError, InvalidInputError, NotConnectedError, NotFoundError, RepoError, UnauthenticatedError, UnavailableError,
} from "../../repositories/errors";
import { newUuid } from "../../uuid";

export interface HttpOptions {
  fetch?: typeof fetch;
  base?: string;
  /** Dipanggil saat sesi berakhir (UI mengarahkan ke /login). */
  onUnauthenticated?: () => void;
  newId?: () => string;
}

function describeFields(fields: unknown): string {
  if (!fields || typeof fields !== "object") return "";
  const parts = Object.entries(fields as Record<string, string>).map(([k, v]) => `${k}: ${v}`);
  return parts.length ? ` (${parts.join("; ")})` : "";
}

export interface Caller {
  call<T>(method: string, path: string, body?: unknown, retryNetwork?: boolean): Promise<T>;
  newId: () => string;
  enc: (s: string) => string;
}

export function createCaller(opts: HttpOptions = {}): Caller {
  const base = opts.base ?? "/api/v1";
  const doFetch: typeof fetch = (...a) => (opts.fetch ?? fetch)(...a);
  const newId = opts.newId ?? newUuid;

  async function call<T>(method: string, path: string, body?: unknown, retryNetwork = false): Promise<T> {
    let res: Response;
    const init: RequestInit = {
      method, credentials: "same-origin", cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    try {
      res = await doFetch(`${base}${path}`, init);
    } catch {
      if (!retryNetwork) throw new UnavailableError("Could not reach the server. Check your connection; nothing was saved.");
      try { res = await doFetch(`${base}${path}`, init); } catch {
        throw new UnavailableError("Could not reach the server. Check your connection; nothing was saved.");
      }
    }
    let payload: { data?: T; error?: { code?: string; message?: string; fields?: unknown } } | null = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (res.ok && payload && "data" in payload) return payload.data as T;
    const msg = payload?.error?.message ?? "The server could not complete the request. Nothing was saved.";
    if (res.status === 401) { opts.onUnauthenticated?.(); throw new UnauthenticatedError(); }
    if (res.status === 400) throw new InvalidInputError(msg + describeFields(payload?.error?.fields));
    if (res.status === 404) throw new NotFoundError(msg.replace(/ not found$/i, "") || "Record");
    if (res.status === 409) throw new ConflictError(msg);
    if (res.status === 501) throw new NotConnectedError(msg);
    if (res.status === 422) throw new InvalidInputError(msg);
    if (res.status === 413 || res.status === 415) throw new InvalidInputError(msg);
    if (res.status >= 500 || res.status === 403) throw new UnavailableError(msg);
    throw new RepoError("unavailable", msg);
  }
  return { call, newId, enc: encodeURIComponent };
}

/** Buang kunci `undefined` (bentuk body yang eksplisit). */
export function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
