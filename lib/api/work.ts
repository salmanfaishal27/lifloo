/**
 * Route /api/v1/work: daftar tugas kantor dari Notion, BACA-SAJA.
 *  GET /work/status -> { configured, detected? }  (nama & tipe properti saja; tanpa data halaman; tidak memanggil Notion bila belum dikonfigurasi)
 *  GET /work/tasks?includeDone=0|1[&fresh=1] -> { tasks, fetchedAt, truncated, cached }
 * Gerbang: sesi/origin (router) -> konfigurasi ada (503) -> Notion. Kunci hanya dari rahasia Cloudflare; tidak ke browser.
 * Cache hasil ~60 dtk di memori isolate Worker (bukan penyimpanan; hilang saat isolate didaur ulang) untuk melindungi rate limit.
 */
import { NotionError, normalizeNotionId, queryPages, retrieveSchema, type NotionDeps, type NotionEnv } from "../notion/client";
import { buildStatusMapper, detectSchema, normalizePage, sortTasks, summarize, type WorkTask } from "../notion/work";
import { fail, json } from "./http";
import type { ApiContext, Route } from "./router";

export interface WorkCacheEntry { at: number; key: string; tasks: WorkTask[]; truncated: boolean; detected: ReturnType<typeof summarize> }
export interface WorkRuntime {
  env(): NotionEnv;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  /** Untuk pengujian; bawaan: satu cache per isolate. */
  cache?: { entry?: WorkCacheEntry };
}

export const WORK_CACHE_MS = 60_000;
export const WORK_FRESH_MIN_AGE_MS = 10_000;   // "fresh=1" hanya menembus cache bila datanya sudah lebih tua dari ini
const isolateCache: { entry?: WorkCacheEntry } = {};
const ok = (data: unknown) => json(200, { data });

const NOT_CONFIGURED = () => fail(503, "work_not_configured", "Notion is not configured. The owner needs to add the NOTION_API_KEY and NOTION_DATABASE_ID secrets.");
const MESSAGES: Record<NotionError["code"], [number, string]> = {
  unauthorized: [503, "Notion rejected the key. Check the NOTION_API_KEY secret."],
  forbidden: [503, "The Notion integration lacks permission. Give it the Read content capability."],
  not_found: [503, "Notion could not find the database. Share it with the integration (••• → Connections) and check NOTION_DATABASE_ID."],
  rate_limited: [429, "Notion is rate-limiting requests. Try again in a minute."],
  unavailable: [502, "Notion is not reachable right now. Try again later."],
  bad_response: [502, "Notion returned something unexpected. Try again later."],
};

function resolve(c: ApiContext) {
  const w = c.work;
  if (!w) return null;
  const env = w.env();
  const apiKey = env.NOTION_API_KEY?.trim();
  const databaseId = normalizeNotionId(env.NOTION_DATABASE_ID);
  if (!apiKey || !databaseId) return null;
  return { w, apiKey, databaseId };
}

async function load(c: ApiContext, fresh: boolean): Promise<{ entry: WorkCacheEntry; cached: boolean } | Response> {
  const r = resolve(c);
  if (!r) return NOT_CONFIGURED();
  const now = (r.w.now ?? Date.now)();
  const settings = (await c.settings.get()).workNotion ?? {};
  const key = r.databaseId + "|" + JSON.stringify(settings);
  const store = r.w.cache ?? isolateCache;
  const hit = store.entry;
  if (hit && hit.key === key) {
    const age = now - hit.at;
    if (age < WORK_CACHE_MS && !(fresh && age >= WORK_FRESH_MIN_AGE_MS)) return { entry: hit, cached: true };
  }
  const deps: NotionDeps = {
    apiKey: r.apiKey, fetchImpl: r.w.fetchImpl, sleep: r.w.sleep, timeoutMs: r.w.timeoutMs,
    log: (e) => console.log(JSON.stringify({ notion: "work", ...e })),   // hanya status/durasi
  };
  try {
    const { dataSourceId, schema } = await retrieveSchema(deps, r.databaseId);
    const det = detectSchema(schema, settings);
    if (!det) return fail(502, "work_bad_schema", "The Notion database has no title property.");
    const ids = [det.title, det.status, det.due, det.priority].filter((p) => !!p).map((p) => p!.id);
    const q = await queryPages(deps, dataSourceId, ids);
    const map = buildStatusMapper(det.status, settings);
    const tasks = sortTasks(q.pages.map((p) => normalizePage(p, det, map)).filter((t): t is WorkTask => !!t));
    console.log(JSON.stringify({ notion: "work", count: tasks.length, requests: q.requests + 2, truncated: q.truncated }));
    const entry: WorkCacheEntry = { at: now, key, tasks, truncated: q.truncated, detected: summarize(det) };
    store.entry = entry;
    return { entry, cached: false };
  } catch (e) {
    if (e instanceof NotionError) { const [st, msg] = MESSAGES[e.code]; return fail(st, `work_${e.code}`, msg, undefined, e.code === "rate_limited" ? { "Retry-After": "60" } : undefined); }
    throw e;
  }
}

export const workRoutes: Route[] = [
  { method: "GET", re: /^work\/status$/, handle: async (c) => {
    if (!resolve(c)) return ok({ configured: false });
    const l = await load(c, false);
    if (l instanceof Response) return l;
    return ok({ configured: true, detected: l.entry.detected });
  } },
  { method: "GET", re: /^work\/tasks$/, handle: async (c, a) => {
    for (const k of new Set(a.query.keys())) if (!["includeDone", "fresh"].includes(k)) return fail(400, "invalid_input", "Unknown parameter.", { [k]: "Unknown parameter." });
    const flag = (k: string): boolean | null => { const v = a.query.getAll(k); if (!v.length) return false; if (v.length > 1 || !["0", "1"].includes(v[0])) return null; return v[0] === "1"; };
    const includeDone = flag("includeDone"), fresh = flag("fresh");
    if (includeDone === null || fresh === null) return fail(400, "invalid_input", "Use 0 or 1.", { [includeDone === null ? "includeDone" : "fresh"]: "Use 0 or 1." });
    const l = await load(c, fresh);
    if (l instanceof Response) return l;
    const tasks = includeDone ? l.entry.tasks : l.entry.tasks.filter((t) => t.statusGroup !== "done");
    return ok({ tasks, fetchedAt: new Date(l.entry.at).toISOString(), truncated: l.entry.truncated, cached: l.cached, doneCount: l.entry.tasks.length - tasks.length });
  } },
];
