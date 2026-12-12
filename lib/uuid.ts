const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
/** UUID v4 (Web Crypto: tersedia di Workers, browser konteks aman, dan Node 20+). */
export const newUuid = (): string => globalThis.crypto.randomUUID();
