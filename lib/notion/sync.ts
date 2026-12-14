/**
 * Orkestrasi ekspor LIFLOO -> Notion (upsert, dedupe via "LIFLOO ID", arsip aman). Dipanggil oleh rute /work/notion/*
 * dan (best effort) oleh handler tugas. TIDAK PERNAH melempar ke pemanggil otomatis: kegagalan = tanda "not synced".
 */
import type { Task } from "../domain/types";
import type { ApiContext } from "../api/router";
import {
  NOTION_MAX_CALLS, NOTION_PACING_MS, NotionError, createPage, findByLiflooId, normalizeNotionId, retrievePage, retrieveSchema, trashPage, updatePageProps,
  type NotionDeps, type NotionEnv, type RawSchema,
} from "./client";
import { describeNotionDatabaseId, describeNotionKey, secretProblem } from "./diagnostics";
import { buildMirror, detectSchema, isEligible, lastSyncAt, pruneMap, summarize, writableNames, type Detected, type Mirror, type NotionMap, type WorkNotionSettings } from "./work";

export interface SchemaEntry { at: number; key: string; dataSourceId: string; schema: RawSchema }
export interface WorkRuntime {
  env(): NotionEnv;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  /** Jeda antar panggilan; 0 di tes. */
  pacingMs?: number;
  /** Tes: cache skema terpisah. Bawaan: satu per isolate (~60 dtk, tidak persisten). */
  cache?: { schema?: SchemaEntry };
}
export const SYNC_MAX_TASKS = 50;
export const SCHEMA_CACHE_MS = 60_000;
const isolateCache: { schema?: SchemaEntry } = {};

export const ERROR_MESSAGES: Record<NotionError["code"], string> = {
  unauthorized: "Notion rejected the key. Check the NOTION_API_KEY secret.",
  forbidden: "The Notion integration lacks permission. It needs Read, Insert and Update content on the database.",
  not_found: "Notion could not find the database or page. Share the database with the integration (••• → Connections) and check NOTION_DATABASE_ID.",
  rate_limited: "Notion is rate-limiting requests. Try again in a minute.",
  unavailable: "Notion is not reachable right now (or reported a conflict). Try again later.",
  network: "The request to Notion could not be sent. Check that NOTION_API_KEY is the full integration token (starts with ntn_ or secret_), with no spaces, line breaks or dots.",
  timeout: "Notion did not answer in time. Try again.",
  bad_response: "Notion returned something unexpected. Try again later.",
  rejected: "Notion rejected the values. Check the database properties (Name, Status, Due, LIFLOO ID).",
  budget: "Too many items for one run. Press Sync again to continue.",
};
const STOP_CODES = new Set<NotionError["code"]>(["unauthorized", "forbidden", "not_found", "rate_limited", "network", "timeout", "budget"]);

export type SyncStatus = "created" | "updated" | "unchanged" | "failed";
export interface SyncResult { taskId: string; status: SyncStatus; message?: string }

export function resolveNotion(c: ApiContext) {
  const w = c.work;
  if (!w) return null;
  const env = w.env();
  const apiKey = env.NOTION_API_KEY?.trim();
  const databaseId = normalizeNotionId(env.NOTION_DATABASE_ID);
  if (!apiKey || !databaseId) return null;
  const mkDeps = (over: Partial<NotionDeps> = {}): NotionDeps => ({
    apiKey, fetchImpl: w.fetchImpl, sleep: w.sleep, now: w.now, timeoutMs: w.timeoutMs, pacingMs: w.pacingMs ?? NOTION_PACING_MS, maxCalls: NOTION_MAX_CALLS,
    state: { last: 0, calls: 0 },
    log: (e) => console.log(JSON.stringify({ notion: "work", ...e })),   // hanya operasi/status/durasi
    ...over,
  });
  return { w, apiKey, databaseId, mkDeps };
}
type Resolved = NonNullable<ReturnType<typeof resolveNotion>>;

export async function loadSchema(r: Resolved, deps: NotionDeps, settings: WorkNotionSettings): Promise<{ dataSourceId: string; detected: Detected }> {
  const store = r.w.cache ?? isolateCache;
  const now = (r.w.now ?? Date.now)();
  const key = r.databaseId;
  let e = store.schema;
  if (!e || e.key !== key || now - e.at >= SCHEMA_CACHE_MS) {
    const s = await retrieveSchema(deps, r.databaseId);
    e = { at: now, key, dataSourceId: s.dataSourceId, schema: s.schema };
    store.schema = e;
  }
  return { dataSourceId: e.dataSourceId, detected: detectSchema(e.schema, settings) };
}
export const invalidateSchema = (r: Resolved) => { const st = r.w.cache ?? isolateCache; st.schema = undefined; };

async function readMap(c: ApiContext): Promise<NotionMap> { return (await c.settings.getNotionMap?.()) ?? {}; }

export type TaskState = "synced" | "stale" | "failed" | "pending";

export async function notionStatus(c: ApiContext) {
  const r = resolveNotion(c);
  const settings = (await c.settings.get()).workNotion ?? {};
  const env = c.work?.env();
  const key = describeNotionKey(env?.NOTION_API_KEY);
  const db = describeNotionDatabaseId(env?.NOTION_DATABASE_ID);
  const diagnostics = { key, database: db };
  // Kedua secret ada tetapi jelas tidak valid: laporkan tepat, TANPA panggilan keluar.
  const bad = key.present && db.present ? secretProblem(key, db) : null;
  if (bad) return { configured: true as const, schemaOk: null, missingProps: [] as string[], problem: bad, diagnostics, lastSyncAt: null, areas: settings.areas ?? ["Work"], tasks: {} as Record<string, TaskState> };
  if (!r) return { configured: false as const };
  const map = await readMap(c);
  const base = { configured: true as const, diagnostics, lastSyncAt: lastSyncAt(map), areas: settings.areas ?? ["Work"] };
  try {
    const { detected } = await loadSchema(r, r.mkDeps(), settings);
    if (detected.missing.length) return { ...base, schemaOk: false, missingProps: detected.missing, warnings: detected.warnings, detected: summarize(detected), tasks: {} as Record<string, TaskState> };
    const tasks = await c.activities.tasks.list();
    const states: Record<string, TaskState> = {};
    for (const t of tasks) {
      const e = map[t.id];
      if (!isEligible(t, settings) && !e?.pageId) continue;
      if (e?.failedAt) { states[t.id] = "failed"; continue; }
      if (!e?.pageId) { states[t.id] = "pending"; continue; }
      const m = await buildMirror(t, detected, settings);
      states[t.id] = "error" in m || m.hash !== e.hash ? "stale" : "synced";
    }
    return { ...base, schemaOk: true, missingProps: [] as string[], warnings: detected.warnings, detected: summarize(detected), tasks: states };
  } catch (e) {
    if (e instanceof NotionError) return { ...base, schemaOk: null, missingProps: [] as string[], problem: ERROR_MESSAGES[e.code], tasks: {} as Record<string, TaskState> };
    throw e;
  }
}

/** Upsert tugas. `ids` kosong = semua yang layak/terpetakan yang belum sinkron (maks SYNC_MAX_TASKS). */
export async function syncTasks(c: ApiContext, ids: string[] | undefined, over: Partial<NotionDeps> = {}): Promise<{ results: SyncResult[]; remaining: number } | { notConfigured: true }> {
  const r = resolveNotion(c);
  if (!r) return { notConfigured: true };
  const settings = (await c.settings.get()).workNotion ?? {};
  const tasks = await c.activities.tasks.list();
  const map = await readMap(c);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const results: SyncResult[] = [];
  let targets: Task[];
  let remaining = 0;
  if (ids) {
    targets = [];
    for (const id of ids) { const t = byId.get(id); if (t) targets.push(t); else results.push({ taskId: id, status: "failed", message: "Task not found." }); }
  } else {
    const all = tasks.filter((t) => isEligible(t, settings) || map[t.id]?.pageId);
    targets = all.slice(0, SYNC_MAX_TASKS);
    remaining = Math.max(0, all.length - targets.length);
  }
  targets = targets.slice(0, SYNC_MAX_TASKS);
  if (!targets.length) return { results, remaining };

  const deps = r.mkDeps(over);
  const now = () => new Date((r.w.now ?? Date.now)()).toISOString().replace(/\.\d+Z$/, ".000Z");
  let stop: NotionError["code"] | null = null;
  let det: { dataSourceId: string; detected: Detected } | null = null;
  try { det = await loadSchema(r, deps, settings); } catch (e) { if (e instanceof NotionError) stop = e.code; else throw e; }
  if (det && det.detected.missing.length) {
    const msg = `The Notion database is missing: ${det.detected.missing.join(", ")}.`;
    return { results: [...results, ...targets.map((t) => ({ taskId: t.id, status: "failed" as const, message: msg }))], remaining };
  }
  const writable = det ? writableNames(det.detected) : new Set<string>();

  for (const t of targets) {
    if (stop || !det) { results.push({ taskId: t.id, status: "failed", message: ERROR_MESSAGES[stop ?? "unavailable"] }); if (stop !== "budget") map[t.id] = { ...map[t.id], failedAt: now() }; continue; }
    const mirror = await buildMirror(t, det.detected, settings);
    if ("error" in mirror) { results.push({ taskId: t.id, status: "failed", message: mirror.error }); map[t.id] = { ...map[t.id], failedAt: now() }; continue; }
    const entry = map[t.id];
    if (entry?.pageId && entry.hash === mirror.hash && !entry.failedAt) { results.push({ taskId: t.id, status: "unchanged" }); continue; }
    try {
      const out = await upsert(deps, r.databaseId, det.dataSourceId, det.detected, writable, t, mirror, entry?.pageId);
      map[t.id] = { pageId: out.pageId, syncedAt: now(), hash: mirror.hash };
      results.push({ taskId: t.id, status: out.created ? "created" : "updated" });
    } catch (e) {
      if (!(e instanceof NotionError)) throw e;
      const msg = e.message === "outside" ? "The page is not in the configured database; nothing was changed." : ERROR_MESSAGES[e.code];
      results.push({ taskId: t.id, status: "failed", message: msg });
      if (e.code !== "budget") map[t.id] = { ...entry, failedAt: now() };
      if (STOP_CODES.has(e.code)) stop = e.code;
    }
  }
  try {
    await c.settings.setNotionMap?.(pruneMap(map, new Set(tasks.map((t) => t.id))));
  } catch { /* peta gagal disimpan: sinkron berikutnya mencari ulang lewat LIFLOO ID (tidak ada duplikat) */ }
  return { results, remaining };
}

async function upsert(deps: NotionDeps, dbId: string, dsId: string, d: Detected, writable: ReadonlySet<string>, t: Task, m: Mirror, mappedPage?: string): Promise<{ pageId: string; created: boolean }> {
  const update = async (pageId: string) => {
    const ref = await updatePageProps(deps, pageId, m.properties, writable);
    if (ref.databaseId !== dbId) throw Object.assign(new NotionError("rejected"), { message: "outside" });
    return ref.id;
  };
  if (mappedPage) {
    try { return { pageId: await update(mappedPage), created: false }; } catch (e) { if (!(e instanceof NotionError && e.code === "not_found")) throw e; }
  }
  const found = (await findByLiflooId(deps, dsId, d.id!.name, t.id)).filter((p) => p.databaseId === dbId);
  if (found[0]) return { pageId: await update(found[0].id), created: false };
  const ref = await createPage(deps, dsId, m.properties, m.children, writable);
  if (ref.databaseId && ref.databaseId !== dbId) throw Object.assign(new NotionError("rejected"), { message: "outside" });
  return { pageId: ref.id, created: true };
}

/** Auto-sync setelah operasi tugas: best effort, dibatasi waktu, tidak pernah melempar. */
export async function autoSync(c: ApiContext, taskId: string, timeoutMs = 8000): Promise<void> {
  try {
    if (!resolveNotion(c)) return;
    const settings = (await c.settings.get()).workNotion ?? {};
    const map = await readMap(c);
    const t = (await c.activities.tasks.list()).find((x) => x.id === taskId);
    if (!t || (!isEligible(t, settings) && !map[taskId]?.pageId)) return;
    await Promise.race([syncTasks(c, [taskId], { timeoutMs: 5000 }), new Promise((res) => setTimeout(res, timeoutMs))]);
  } catch { /* abaikan: tugas sudah tersimpan; indikator "not synced" + tombol Sync */ }
}

/** Setelah tugas dihapus di LIFLOO: arsipkan halaman HANYA bila terbukti buatan kita (induk = database terkonfigurasi + LIFLOO ID cocok). */
export async function archiveMirror(c: ApiContext, taskId: string, mappedPage: string | undefined): Promise<void> {
  try {
    const r = resolveNotion(c);
    if (!r) return;
    const map = await readMap(c);
    const pageId = mappedPage ?? map[taskId]?.pageId;
    if (!pageId) return;
    const settings = (await c.settings.get()).workNotion ?? {};
    const deps = r.mkDeps({ timeoutMs: 5000 });
    const { detected } = await loadSchema(r, deps, settings);
    if (!detected.id) return;
    const ref = await retrievePage(deps, pageId, detected.id.name);
    if (ref.databaseId === r.databaseId && ref.liflooId === taskId && !ref.inTrash) await trashPage(deps, ref.id);
    delete map[taskId];
    await c.settings.setNotionMap?.(map);
  } catch { /* halaman dibiarkan apa adanya */ }
}
