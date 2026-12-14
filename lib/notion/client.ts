/**
 * Klien Notion BACA-SAJA berbasis fetch (tanpa SDK). Hanya tiga panggilan yang ada di sini:
 *   GET  /v1/databases/{id}                      -> daftar data source milik database
 *   GET  /v1/data_sources/{id}                   -> skema properti
 *   POST /v1/data_sources/{id}/query             -> halaman (POST ini HANYA query/baca, tidak mengubah apa pun)
 * Versi API 2025-09-03 (lihat docs/NOTION-WORK.md untuk sumber). Kunci hanya di header Authorization.
 * Tidak pernah mencatat judul/isi respons; pesan galat tidak menyertakan isi respons Notion.
 */
export const NOTION_BASE = "https://api.notion.com";
export const NOTION_VERSION = "2025-09-03";
export const NOTION_TIMEOUT_MS = 10_000;
export const NOTION_PAGE_SIZE = 100;
export const NOTION_MAX_PAGES = 3;               // 3 x 100 = 300 halaman (batas keras; cegah Error 1102)
export const NOTION_RETRY_CAP_MS = 3_000;        // Retry-After dibatasi agar Worker tidak menunggu lama

export type NotionErrorCode = "unauthorized" | "forbidden" | "not_found" | "rate_limited" | "unavailable" | "bad_response";
export class NotionError extends Error {
  constructor(public code: NotionErrorCode) { super(code); this.name = "NotionError"; }
}

export interface NotionEnv { NOTION_API_KEY?: string; NOTION_DATABASE_ID?: string }
export interface NotionDeps {
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  /** Hanya status/durasi/jumlah; tidak pernah judul atau isi. */
  log?: (e: { op: string; status: number | "network" | "timeout"; ms: number; attempt: number }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Id Notion: 32 hex dengan/tanpa tanda hubung. Dinormalkan ke bentuk bertanda hubung. */
export function normalizeNotionId(raw: string | undefined): string | null {
  const s = (raw ?? "").trim().replace(/-/g, "");
  if (!/^[0-9a-fA-F]{32}$/.test(s)) return null;
  const h = s.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function mapStatus(status: number): NotionErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "bad_response";
}

type Op = "retrieve_database" | "retrieve_data_source" | "query_data_source";
const ALLOWED: Record<Op, { method: "GET" | "POST"; path: (id: string) => string }> = {
  retrieve_database: { method: "GET", path: (id) => `/v1/databases/${id}` },
  retrieve_data_source: { method: "GET", path: (id) => `/v1/data_sources/${id}` },
  query_data_source: { method: "POST", path: (id) => `/v1/data_sources/${id}/query` },
};

async function request(d: NotionDeps, op: Op, id: string, query = "", body?: unknown): Promise<unknown> {
  const spec = ALLOWED[op];
  const f = d.fetchImpl ?? fetch;
  const sleep = d.sleep ?? defaultSleep;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), d.timeoutMs ?? NOTION_TIMEOUT_MS);
    let res: Response;
    try {
      res = await f(`${NOTION_BASE}${spec.path(id)}${query}`, {
        method: spec.method,
        headers: {
          Authorization: `Bearer ${d.apiKey}`, "Notion-Version": NOTION_VERSION, Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal, redirect: "error", cache: "no-store",
      });
    } catch (e) {
      clearTimeout(timer);
      const aborted = ctrl.signal.aborted;
      d.log?.({ op, status: aborted ? "timeout" : "network", ms: Date.now() - t0, attempt });
      void e;
      if (attempt === 1) { await sleep(300); continue; }
      throw new NotionError("unavailable");
    }
    clearTimeout(timer);
    d.log?.({ op, status: res.status, ms: Date.now() - t0, attempt });
    if (res.ok) {
      try { return await res.json(); } catch { throw new NotionError("bad_response"); }
    }
    await res.body?.cancel().catch(() => {});   // isi galat dibuang, tidak dibaca
    const retriable = res.status === 429 || res.status >= 500;
    if (retriable && attempt === 1) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(res.status === 429 && Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, NOTION_RETRY_CAP_MS) : 500);
      continue;
    }
    throw new NotionError(mapStatus(res.status));
  }
  throw new NotionError("unavailable");
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export interface RawProperty { id: string; name: string; type: string; status?: { options?: { id: string; name: string }[]; groups?: { name: string; option_ids: string[] }[] }; select?: { options?: { name: string }[] } }
export interface RawSchema { properties: RawProperty[] }

/** Skema: database -> data source pertama -> properti. */
export async function retrieveSchema(d: NotionDeps, databaseId: string): Promise<{ dataSourceId: string; schema: RawSchema }> {
  const db = obj(await request(d, "retrieve_database", databaseId));
  const sources = Array.isArray(db?.data_sources) ? (db!.data_sources as unknown[]) : [];
  const dsId = typeof obj(sources[0])?.id === "string" ? (obj(sources[0])!.id as string) : null;
  if (!dsId) throw new NotionError("bad_response");
  const ds = obj(await request(d, "retrieve_data_source", dsId));
  const props = obj(ds?.properties);
  if (!props) throw new NotionError("bad_response");
  const properties: RawProperty[] = [];
  for (const [name, v] of Object.entries(props)) {
    const p = obj(v);
    if (!p || typeof p.id !== "string" || typeof p.type !== "string") continue;
    properties.push({ id: p.id, name: typeof p.name === "string" ? p.name : name, type: p.type, status: obj(p.status) as RawProperty["status"], select: obj(p.select) as RawProperty["select"] });
  }
  return { dataSourceId: dsId, schema: { properties } };
}

export interface QueryResult { pages: unknown[]; truncated: boolean; requests: number }

/** Maksimal NOTION_MAX_PAGES permintaan; masih ada halaman -> truncated. Terbaru diedit dulu agar yang terpotong yang paling lama. */
export async function queryPages(d: NotionDeps, dataSourceId: string, propertyIds: string[]): Promise<QueryResult> {
  const qs = propertyIds.length ? "?" + propertyIds.map((p) => `filter_properties=${encodeURIComponent(p)}`).join("&") : "";
  const pages: unknown[] = [];
  let cursor: string | undefined;
  let requests = 0;
  for (let i = 0; i < NOTION_MAX_PAGES; i++) {
    const r = obj(await request(d, "query_data_source", dataSourceId, qs, {
      page_size: NOTION_PAGE_SIZE, sorts: [{ timestamp: "last_edited_time", direction: "descending" }], ...(cursor ? { start_cursor: cursor } : {}),
    }));
    requests++;
    if (!r || !Array.isArray(r.results)) throw new NotionError("bad_response");
    pages.push(...r.results);
    if (r.has_more === true && typeof r.next_cursor === "string") {
      cursor = r.next_cursor;
      if (i === NOTION_MAX_PAGES - 1) return { pages, truncated: true, requests };
    } else return { pages, truncated: false, requests };
  }
  return { pages, truncated: true, requests };
}
