/**
 * Klien Notion berbasis fetch (tanpa SDK) untuk EKSPOR SATU ARAH LIFLOO -> database Notion milik pemilik.
 * Panggilan yang BOLEH (dan satu-satunya yang ada di sini):
 *   GET   /v1/databases/{id}                -> data source milik database
 *   GET   /v1/data_sources/{id}             -> skema properti
 *   POST  /v1/data_sources/{id}/query       -> cari baris dengan "LIFLOO ID" (dedupe); hanya filter equals, maks 5 hasil
 *   POST  /v1/pages                         -> buat halaman di data source terkonfigurasi
 *   PATCH /v1/pages/{id}                    -> ubah properti yang dikenal ATAU `in_trash:true` (hanya halaman buatan kita)
 *   GET   /v1/pages/{id}                    -> verifikasi induk + LIFLOO ID sebelum menghapus
 * Kunci hanya di header Authorization. Tidak pernah mencatat judul/isi; galat tidak menyertakan isi respons Notion.
 */
export const NOTION_BASE = "https://api.notion.com";
export const NOTION_VERSION = "2026-03-11";
export const NOTION_TIMEOUT_MS = 10_000;
export const NOTION_RETRY_CAP_MS = 3_000;
export const NOTION_PACING_MS = 340;          // ~3 permintaan/detik
export const NOTION_MAX_CALLS = 40;           // anggaran subrequest per proses (Workers gratis: 50 per request)

export type NotionErrorCode = "unauthorized" | "forbidden" | "not_found" | "rate_limited" | "unavailable" | "network" | "timeout" | "bad_response" | "rejected" | "budget";
export class NotionError extends Error {
  constructor(public code: NotionErrorCode) { super(code); this.name = "NotionError"; }
}
export interface NotionEnv { NOTION_API_KEY?: string; NOTION_DATABASE_ID?: string }
export interface NotionDeps {
  apiKey: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  pacingMs?: number;
  maxCalls?: number;
  /** Status bersama satu proses (pacing + anggaran). */
  state?: { last: number; calls: number };
  /** Hanya status/durasi; tidak pernah judul atau isi. */
  log?: (e: { op: string; status: number | "network" | "timeout"; ms: number; attempt: number }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function normalizeNotionId(raw: string | undefined | null): string | null {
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
  if (status === 409 || status >= 500) return "unavailable";
  if (status === 400 || status === 406) return "rejected";
  return "bad_response";
}

type Op = "retrieve_database" | "retrieve_data_source" | "query_data_source" | "create_page" | "update_page" | "retrieve_page";
const ALLOWED: Record<Op, { method: "GET" | "POST" | "PATCH"; path: (id: string) => string }> = {
  retrieve_database: { method: "GET", path: (id) => `/v1/databases/${id}` },
  retrieve_data_source: { method: "GET", path: (id) => `/v1/data_sources/${id}` },
  query_data_source: { method: "POST", path: (id) => `/v1/data_sources/${id}/query` },
  create_page: { method: "POST", path: () => `/v1/pages` },
  update_page: { method: "PATCH", path: (id) => `/v1/pages/${id}` },
  retrieve_page: { method: "GET", path: (id) => `/v1/pages/${id}` },
};
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function request(d: NotionDeps, op: Op, id: string, body?: unknown): Promise<unknown> {
  const spec = ALLOWED[op];
  if (op !== "create_page" && !ID_RE.test(id)) throw new NotionError("rejected");   // tidak pernah menyusun path dari input bebas
  const f = d.fetchImpl ?? fetch;
  const sleep = d.sleep ?? defaultSleep;
  const now = d.now ?? Date.now;
  const st = d.state ?? (d.state = { last: 0, calls: 0 });
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (st.calls >= (d.maxCalls ?? NOTION_MAX_CALLS)) throw new NotionError("budget");
    const wait = (d.pacingMs ?? 0) - (now() - st.last);
    if (st.last && wait > 0) await sleep(wait);
    st.calls++; st.last = now();
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), d.timeoutMs ?? NOTION_TIMEOUT_MS);
    let res: Response;
    try {
      res = await f(`${NOTION_BASE}${spec.path(id)}`, {
        method: spec.method,
        headers: {
          Authorization: `Bearer ${d.apiKey}`, "Notion-Version": NOTION_VERSION, Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        // Cloudflare Workers: `cache` (belum didukung secara bawaan) dan redirect "error" MELEMPAR sebelum permintaan terkirim.
        // "manual" = redirect tidak diikuti (Authorization tidak pernah ikut ke alamat lain); respons 3xx dianggap gagal.
        signal: ctrl.signal, redirect: "manual",
      });
    } catch {
      clearTimeout(timer);
      const timedOut = ctrl.signal.aborted;
      d.log?.({ op, status: timedOut ? "timeout" : "network", ms: Date.now() - t0, attempt });   // tidak mencatat pesan galat (bisa memuat nilai header)
      if (attempt === 1) { await sleep(300); continue; }
      throw new NotionError(timedOut ? "timeout" : "network");
    }
    clearTimeout(timer);
    d.log?.({ op, status: res.status, ms: Date.now() - t0, attempt });
    if (res.ok) {
      try { return await res.json(); } catch { throw new NotionError("bad_response"); }
    }
    await res.body?.cancel().catch(() => {});   // isi galat dibuang, tidak dibaca
    if ((res.status === 429 || res.status >= 500) && attempt === 1) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(res.status === 429 && Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, NOTION_RETRY_CAP_MS) : 500);
      continue;
    }
    throw new NotionError(mapStatus(res.status));
  }
  throw new NotionError("unavailable");
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export interface RawProperty {
  id: string; name: string; type: string;
  status?: { options?: { id: string; name: string }[]; groups?: { name: string; option_ids: string[] }[] };
  select?: { options?: { name: string }[] };
}
export interface RawSchema { properties: RawProperty[] }

export async function retrieveSchema(d: NotionDeps, databaseId: string): Promise<{ dataSourceId: string; schema: RawSchema }> {
  const db = obj(await request(d, "retrieve_database", databaseId));
  const first = obj(Array.isArray(db?.data_sources) ? (db!.data_sources as unknown[])[0] : null);
  const dsId = normalizeNotionId(typeof first?.id === "string" ? first.id : null);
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

/** Parent halaman -> id database (bentuk data_source_id membawa database_id; bentuk database_id langsung). */
export function pageDatabaseId(page: unknown): string | null {
  const parent = obj(obj(page)?.parent);
  if (!parent) return null;
  const raw = parent.database_id;
  return typeof raw === "string" ? normalizeNotionId(raw) : null;
}
export interface PageRef { id: string; databaseId: string | null; inTrash: boolean; liflooId?: string; raw: Record<string, unknown> }
function toRef(p: unknown, idProp?: string): PageRef | null {
  const o = obj(p);
  const id = normalizeNotionId(typeof o?.id === "string" ? o.id : null);
  if (!o || o.object !== "page" || !id) return null;
  const text = idProp ? obj(obj(o.properties)?.[idProp])?.rich_text : undefined;
  const liflooId = Array.isArray(text) ? text.map((t) => (typeof obj(t)?.plain_text === "string" ? (obj(t)!.plain_text as string) : "")).join("") : undefined;
  return { id, databaseId: pageDatabaseId(o), inTrash: o.in_trash === true, liflooId, raw: o };
}

/** Dedupe: halaman di data source ini yang LIFLOO ID-nya sama. */
export async function findByLiflooId(d: NotionDeps, dataSourceId: string, idProp: string, taskId: string): Promise<PageRef[]> {
  const r = obj(await request(d, "query_data_source", dataSourceId, { filter: { property: idProp, rich_text: { equals: taskId } }, page_size: 5 }));
  if (!r || !Array.isArray(r.results)) throw new NotionError("bad_response");
  return r.results.map((p) => toRef(p, idProp)).filter((p): p is PageRef => !!p && !p.inTrash);
}

export interface PageWrite { properties: Record<string, unknown> }
/** Properti yang boleh ditulis dibatasi ke `writable` (nama properti terdeteksi); kunci lain ditolak sebelum jaringan. */
function guardProps(props: Record<string, unknown>, writable: ReadonlySet<string>) {
  for (const k of Object.keys(props)) if (!writable.has(k)) throw new NotionError("rejected");
}
export async function createPage(d: NotionDeps, dataSourceId: string, props: Record<string, unknown>, children: unknown[], writable: ReadonlySet<string>): Promise<PageRef> {
  guardProps(props, writable);
  const r = await request(d, "create_page", "", { parent: { type: "data_source_id", data_source_id: dataSourceId }, properties: props, ...(children.length ? { children: children.slice(0, 100) } : {}) });
  const ref = toRef(r);
  if (!ref) throw new NotionError("bad_response");
  return ref;
}
export async function updatePageProps(d: NotionDeps, pageId: string, props: Record<string, unknown>, writable: ReadonlySet<string>): Promise<PageRef> {
  guardProps(props, writable);
  const ref = toRef(await request(d, "update_page", pageId, { properties: props }));
  if (!ref) throw new NotionError("bad_response");
  return ref;
}
export async function trashPage(d: NotionDeps, pageId: string): Promise<void> {
  await request(d, "update_page", pageId, { in_trash: true });
}
export async function retrievePage(d: NotionDeps, pageId: string, idProp: string): Promise<PageRef> {
  const ref = toRef(await request(d, "retrieve_page", pageId), idProp);
  if (!ref) throw new NotionError("bad_response");
  return ref;
}
