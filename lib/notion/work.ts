/**
 * Murni (tanpa jaringan): pengaturan `workNotion`, deteksi skema database Notion pemilik, pemetaan status/due/prioritas,
 * hash bidang yang dicerminkan, isi halaman (deskripsi + subtugas), dan peta tugas->halaman (`notionMap`).
 * Ekspor SATU ARAH: LIFLOO -> Notion. Tidak ada pembacaan data Notion lain.
 */
import { isValidDate } from "../domain/time";
import type { Task } from "../domain/types";
import type { RawProperty, RawSchema } from "./client";

export const DEFAULT_AREAS = ["Work"] as const;
export type LiflooStatus = "Not started" | "In progress" | "Done";
export interface WorkNotionSettings {
  /** Area tugas yang dicerminkan otomatis (tanpa membedakan huruf besar/kecil). Bawaan: ["Work"]. */
  areas?: string[];
  /** Nama properti Notion bila tebakan otomatis salah. */
  statusProp?: string; dueProp?: string; priorityProp?: string; idProp?: string;
  /** Nama opsi Status Notion untuk tiap status LIFLOO (harus ada di skema). */
  statusMap?: Partial<Record<"todo" | "doing" | "done", string>>;
}

export function validateWorkSettings(v: unknown): { ok: true; value: WorkNotionSettings } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "workNotion must be an object." };
  const o = v as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !["areas", "statusProp", "dueProp", "priorityProp", "idProp", "statusMap"].includes(k));
  if (extra.length) return { ok: false, error: `Unknown workNotion keys: ${extra.join(", ")}.` };
  const out: WorkNotionSettings = {};
  const name = (x: unknown) => typeof x === "string" && x.trim().length >= 1 && x.length <= 100;
  for (const k of ["statusProp", "dueProp", "priorityProp", "idProp"] as const) {
    if (o[k] === undefined) continue;
    if (!name(o[k])) return { ok: false, error: `${k} must be 1–100 characters.` };
    out[k] = (o[k] as string).trim();
  }
  if (o.areas !== undefined) {
    if (!Array.isArray(o.areas) || o.areas.length < 1 || o.areas.length > 10 || !o.areas.every((x) => typeof x === "string" && x.trim().length >= 1 && x.length <= 60)) return { ok: false, error: "areas must be 1–10 names (up to 60 characters)." };
    out.areas = (o.areas as string[]).map((x) => x.trim());
  }
  if (o.statusMap !== undefined) {
    const m = o.statusMap as Record<string, unknown> | null;
    if (!m || typeof m !== "object" || Array.isArray(m) || Object.keys(m).some((k) => !["todo", "doing", "done"].includes(k)) || Object.values(m).some((x) => !name(x))) return { ok: false, error: "statusMap may only contain todo, doing, done (option names, 1–100 characters)." };
    out.statusMap = Object.fromEntries(Object.entries(m).map(([k, x]) => [k, (x as string).trim()]));
  }
  return { ok: true, value: out };
}
export const readWorkSettings = (v: unknown): WorkNotionSettings | undefined => { const r = validateWorkSettings(v); return r.ok ? r.value : undefined; };

const norm = (s: string) => s.trim().toLowerCase();
const squash = (s: string) => norm(s).replace(/[\s_-]+/g, "");

export function isEligible(task: Pick<Task, "area">, s: WorkNotionSettings): boolean {
  const areas = (s.areas ?? DEFAULT_AREAS).map(norm);
  return !!task.area && areas.includes(norm(task.area));
}

/* ---------- Deteksi skema ---------- */
export interface Detected { title?: RawProperty; status?: RawProperty; due?: RawProperty; priority?: RawProperty; id?: RawProperty; missing: string[]; warnings: string[] }

export function detectSchema(schema: RawSchema, ov: WorkNotionSettings = {}): Detected {
  const props = schema.properties;
  const warnings: string[] = [];
  const byName = (name: string | undefined, types: string[], label: string) => {
    if (!name) return undefined;
    const p = props.find((x) => norm(x.name) === norm(name));
    if (!p || !types.includes(p.type)) { warnings.push(`${label} override "${name}" was not found or has the wrong type; auto-detection used instead.`); return undefined; }
    return p;
  };
  const title = props.find((p) => p.type === "title");
  const status = byName(ov.statusProp, ["status", "select"], "Status")
    ?? props.find((p) => ["status", "select"].includes(p.type) && squash(p.name) === "status")
    ?? props.find((p) => p.type === "status");
  const due = byName(ov.dueProp, ["date"], "Due")
    ?? props.find((p) => p.type === "date" && /^due|deadline|tenggat/i.test(p.name.trim()))
    ?? props.find((p) => p.type === "date");
  const priority = byName(ov.priorityProp, ["select"], "Priority")
    ?? props.find((p) => p.type === "select" && p !== status && /priorit/i.test(p.name));
  const id = byName(ov.idProp, ["rich_text"], "LIFLOO ID")
    ?? props.find((p) => p.type === "rich_text" && squash(p.name) === "liflooid");
  const missing: string[] = [];
  if (!title) missing.push("Name (type Title)");
  if (!status) missing.push("Status (type Status or Select)");
  if (!due) missing.push("Due (type Date)");
  if (!id) missing.push("LIFLOO ID (type Text)");
  return { title, status, due, priority, id, missing, warnings };
}

export function summarize(d: Detected) {
  const s = (p?: RawProperty) => (p ? { name: p.name, type: p.type } : null);
  return { title: s(d.title), status: s(d.status), due: s(d.due), priority: s(d.priority), id: s(d.id) };
}
/** Nama properti yang boleh ditulis -- selain ini tidak pernah dikirim ke Notion. */
export function writableNames(d: Detected): Set<string> {
  return new Set([d.title, d.status, d.due, d.priority, d.id].filter((p): p is RawProperty => !!p).map((p) => p.name));
}

/* ---------- Pemetaan status ---------- */
type Slot = "todo" | "doing" | "done";
const SLOT: Record<LiflooStatus, Slot> = { "Not started": "todo", "In progress": "doing", Done: "done" };
const DONE_RE = /^(done|selesai|complete|completed|finished)$/i;
const DOING_RE = /progress|doing|sedang|berjalan|ongoing/i;
const TODO_RE = /^(not started|to ?-?do|backlog|belum|todo|new)/i;
const CANCEL_RE = /cancel|batal|dropped/i;

function optionNames(p: RawProperty): string[] {
  return p.type === "status" ? (p.status?.options ?? []).map((o) => o.name) : (p.select?.options ?? []).map((o) => o.name);
}
/** Nama opsi Notion untuk status LIFLOO; null bila tidak ada padanan (dilaporkan sebagai galat per tugas). */
export function mapStatusName(p: RawProperty, s: LiflooStatus, ov: WorkNotionSettings): { name: string } | { error: string } {
  const slot = SLOT[s];
  const names = optionNames(p);
  const forced = ov.statusMap?.[slot];
  if (forced) return names.some((n) => norm(n) === norm(forced)) ? { name: names.find((n) => norm(n) === norm(forced))! } : { error: `statusMap.${slot} "${forced}" is not an option of the Notion Status property.` };
  if (p.type === "status") {
    const ids = new Map((p.status?.options ?? []).map((o) => [o.id, o.name]));
    for (const g of p.status?.groups ?? []) {
      const gn = norm(g.name);
      const gs: Slot = /complete|done|selesai/.test(gn) ? "done" : /progress|doing|berjalan/.test(gn) ? "doing" : "todo";
      if (gs !== slot) continue;
      const opts = (g.option_ids ?? []).map((i) => ids.get(i)).filter((n): n is string => !!n && !CANCEL_RE.test(n));
      const exact = opts.find((n) => norm(n) === norm(s));
      if (exact ?? opts[0]) return { name: (exact ?? opts[0])! };
    }
  }
  const pool = names.filter((n) => !CANCEL_RE.test(n));
  const hit = slot === "done" ? pool.find((n) => DONE_RE.test(n.trim()))
    : slot === "doing" ? pool.find((n) => DOING_RE.test(n))
    : pool.find((n) => TODO_RE.test(n.trim())) ?? pool.find((n) => !DONE_RE.test(n.trim()) && !DOING_RE.test(n));
  return hit ? { name: hit } : { error: `The Notion Status property has no option for "${s}". Add one or set workNotion.statusMap.` };
}

/* ---------- Bidang yang dicerminkan ---------- */
export interface Mirror { properties: Record<string, unknown>; hash: string; children: unknown[] }
const rt = (s: string) => [{ type: "text", text: { content: s } }];
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Properti + isi halaman untuk satu tugas, atau galat per tugas. `hash` hanya mencakup bidang properti (judul, status, due, prioritas). */
export async function buildMirror(task: Task, d: Detected, ov: WorkNotionSettings): Promise<Mirror | { error: string }> {
  if (!d.title || !d.status || !d.due || !d.id) return { error: `The Notion database is missing: ${d.missing.join(", ")}.` };
  const st = mapStatusName(d.status, task.status as LiflooStatus, ov);
  if ("error" in st) return { error: st.error };
  const props: Record<string, unknown> = {
    [d.title.name]: { title: rt(clip(task.title, 200)) },
    [d.status.name]: { [d.status.type]: { name: st.name } },
    [d.due.name]: { date: task.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) && isValidDate(task.dueDate) ? { start: task.dueDate } : null },
    [d.id.name]: { rich_text: rt(task.id) },
  };
  if (d.priority) {
    const opt = optionNames(d.priority).find((n) => norm(n) === norm(task.priority));   // hanya opsi yang sudah ada; tidak membuat opsi baru
    if (opt) props[d.priority.name] = { select: { name: opt } };
  }
  const children: unknown[] = [];
  if (task.description.trim()) children.push({ object: "block", type: "paragraph", paragraph: { rich_text: rt(clip(task.description.trim(), 1900)) } });
  for (const s of (task.subtasks ?? []).slice(0, 90)) children.push({ object: "block", type: "to_do", to_do: { rich_text: rt(clip(s.title, 1900)), checked: s.done } });
  const hash = await sha256(JSON.stringify(props));
  return { properties: props, hash, children };
}
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- Peta tugas -> halaman (app_settings.notionMap) ---------- */
export interface MapEntry { pageId?: string; syncedAt?: string; hash?: string; failedAt?: string }
export type NotionMap = Record<string, MapEntry>;
export const MAP_MAX = 500;
const KEY_RE = /^[0-9a-zA-Z_-]{1,64}$/;
const PAGE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

/** Baca defensif: entri rusak dibuang, dibatasi MAP_MAX. */
export function readNotionMap(v: unknown): NotionMap {
  const out: NotionMap = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAP_MAX) break;
    if (!KEY_RE.test(k) || !e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const ent: MapEntry = {};
    if (typeof o.pageId === "string" && PAGE_RE.test(o.pageId)) ent.pageId = o.pageId;
    if (typeof o.syncedAt === "string" && ISO_RE.test(o.syncedAt)) ent.syncedAt = o.syncedAt;
    if (typeof o.hash === "string" && /^[0-9a-f]{24}$/.test(o.hash)) ent.hash = o.hash;
    if (typeof o.failedAt === "string" && ISO_RE.test(o.failedAt)) ent.failedAt = o.failedAt;
    out[k] = ent;
  }
  return out;
}
/** Buang entri tugas yang sudah tidak ada (tanpa halaman terkait yang perlu dilacak) dan batasi ukuran (terlama dibuang). */
export function pruneMap(map: NotionMap, liveIds: ReadonlySet<string>): NotionMap {
  const keep = Object.entries(map).filter(([id]) => liveIds.has(id));
  keep.sort((a, b) => (b[1].syncedAt ?? b[1].failedAt ?? "").localeCompare(a[1].syncedAt ?? a[1].failedAt ?? ""));
  return Object.fromEntries(keep.slice(0, MAP_MAX));
}
export const lastSyncAt = (map: NotionMap): string | null => Object.values(map).reduce<string | null>((m, e) => (e.syncedAt && (!m || e.syncedAt > m) ? e.syncedAt : m), null);
