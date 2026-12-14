/**
 * Deteksi skema, normalisasi halaman Notion -> WorkTask, validasi URL, override properti. Murni (tanpa jaringan).
 * Data Notion tidak disimpan di Supabase, tidak masuk backup, tidak masuk konteks AI.
 */
import { isValidDate } from "../domain/time";
import type { RawProperty, RawSchema } from "./client";

export type StatusGroup = "todo" | "doing" | "done";
export type WorkPriority = "high" | "medium" | "low";
export interface WorkTask {
  id: string; title: string; status: string; statusGroup: StatusGroup;
  due?: string; priority?: string; url: string; editedAt: string;
}
/** Override opsional (app_settings.workNotion). Semua nama properti dicocokkan persis tanpa memedulikan huruf besar/kecil. */
export interface WorkNotionSettings { statusProp?: string; dueProp?: string; priorityProp?: string; doneValues?: string[] }

export interface Detected {
  title: RawProperty; status?: RawProperty; due?: RawProperty; priority?: RawProperty; assignee?: RawProperty;
  /** Properti yang ditunjuk override tetapi tidak ada / bertipe salah. */
  warnings: string[];
}

const DUE_HINT = /due|deadline|tenggat|target/i;
const norm = (s: string) => s.trim().toLowerCase();

export function validateWorkSettings(v: unknown): { ok: true; value: WorkNotionSettings } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "workNotion must be an object." };
  const o = v as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !["statusProp", "dueProp", "priorityProp", "doneValues"].includes(k));
  if (extra.length) return { ok: false, error: `Unknown workNotion keys: ${extra.join(", ")}.` };
  const out: WorkNotionSettings = {};
  for (const k of ["statusProp", "dueProp", "priorityProp"] as const) {
    if (o[k] === undefined) continue;
    if (typeof o[k] !== "string" || !(o[k] as string).trim() || (o[k] as string).length > 100) return { ok: false, error: `${k} must be 1–100 characters.` };
    out[k] = (o[k] as string).trim();
  }
  if (o.doneValues !== undefined) {
    const d = o.doneValues;
    if (!Array.isArray(d) || d.length > 20 || !d.every((x) => typeof x === "string" && x.trim().length >= 1 && x.length <= 100)) return { ok: false, error: "doneValues must be a list of up to 20 names (1–100 characters)." };
    out.doneValues = d.map((x: string) => x.trim());
  }
  return { ok: true, value: out };
}
export const readWorkSettings = (v: unknown): WorkNotionSettings | undefined => { const r = validateWorkSettings(v); return r.ok ? r.value : undefined; };

export function detectSchema(schema: RawSchema, ov: WorkNotionSettings = {}): Detected | null {
  const props = schema.properties;
  const warnings: string[] = [];
  const title = props.find((p) => p.type === "title");   // Notion menjamin tepat satu properti title
  if (!title) return null;
  const byName = (name: string | undefined, types: string[], label: string): RawProperty | undefined => {
    if (!name) return undefined;
    const p = props.find((x) => norm(x.name) === norm(name));
    if (!p || !types.includes(p.type)) { warnings.push(`${label} override "${name}" was not found or has the wrong type; auto-detection used instead.`); return undefined; }
    return p;
  };
  const first = (types: string[], hint?: RegExp) => {
    const ofType = props.filter((p) => types.includes(p.type));
    return (hint && ofType.find((p) => hint.test(p.name))) || ofType[0];
  };
  const statusOv = byName(ov.statusProp, ["status", "select"], "Status");
  const status = statusOv ?? props.find((p) => p.type === "status") ?? props.find((p) => p.type === "select" && /status|state|progress/i.test(p.name));
  const dueOv = byName(ov.dueProp, ["date"], "Due date");
  const due = dueOv ?? first(["date"], DUE_HINT);
  const prOv = byName(ov.priorityProp, ["select", "status"], "Priority");
  const priority = prOv ?? props.find((p) => p.type === "select" && p !== status && /priorit|urgen/i.test(p.name));
  const assignee = first(["people"], /assign|owner|pic|person/i);
  return { title, status, due, priority, assignee, warnings };
}

/** Ringkasan untuk /work/status: hanya nama & tipe properti, tidak ada data halaman. */
export function summarize(d: Detected) {
  const s = (p?: RawProperty) => (p ? { name: p.name, type: p.type } : null);
  return { title: s(d.title), status: s(d.status), due: s(d.due), priority: s(d.priority), assignee: s(d.assignee), warnings: d.warnings };
}

const DONE_NAME = /^(done|complete|completed|closed|finished|selesai|cancel(l)?ed)$/i;
const DOING_NAME = /^(in progress|doing|ongoing|started|in review|review|sedang dikerjakan|berjalan)$/i;

/** Pemetaan nama opsi status -> kelompok. Status type `status`: pakai groups (complete -> done; "In progress" -> doing). */
export function buildStatusMapper(status: RawProperty | undefined, ov: WorkNotionSettings): (name: string | null) => StatusGroup {
  const doneSet = new Set((ov.doneValues ?? []).map(norm));
  const byGroup = new Map<string, StatusGroup>();
  if (status?.type === "status") {
    const ids = new Map((status.status?.options ?? []).map((o) => [o.id, o.name]));
    for (const g of status.status?.groups ?? []) {
      const gname = norm(g.name);
      const grp: StatusGroup = /complete|done|selesai/.test(gname) ? "done" : /progress|doing|berjalan/.test(gname) ? "doing" : "todo";
      for (const id of g.option_ids ?? []) { const n = ids.get(id); if (n) byGroup.set(norm(n), grp); }
    }
  }
  return (name) => {
    if (!name) return "todo";
    const n = norm(name);
    if (doneSet.size) return doneSet.has(n) ? "done" : byGroup.get(n) === "doing" || DOING_NAME.test(name) ? "doing" : "todo";
    const g = byGroup.get(n);
    if (g) return g;
    if (DONE_NAME.test(name.trim())) return "done";
    return DOING_NAME.test(name.trim()) ? "doing" : "todo";
  };
}

const HOSTS = new Set(["www.notion.so", "notion.so"]);
/** Hanya https://www.notion.so/... atau https://notion.so/... (tanpa kredensial/port) yang boleh menjadi href. */
export function safeNotionUrl(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 600) return null;
  try {
    const p = new URL(u);
    if (p.protocol !== "https:" || !HOSTS.has(p.hostname) || p.username || p.password || p.port) return null;
    return p.toString();
  } catch { return null; }
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const plain = (rich: unknown): string => (Array.isArray(rich) ? rich.map((r) => (typeof obj(r)?.plain_text === "string" ? (obj(r)!.plain_text as string) : "")).join("") : "");

const PRIO_RANK: Record<string, number> = { urgent: 0, critical: 0, highest: 0, high: 1, tinggi: 1, medium: 2, normal: 2, sedang: 2, low: 3, rendah: 3, lowest: 4 };
export const priorityRank = (p?: string): number => (p === undefined ? 9 : (PRIO_RANK[norm(p)] ?? 5));

function selectName(v: unknown, type: string): string | null {
  const n = obj(obj(v)?.[type])?.name;
  return typeof n === "string" && n ? n : null;
}

/** Halaman -> WorkTask. Halaman tanpa id/url aman dibuang; judul kosong -> "(Untitled)"; arsip/sampah dilewati. */
export function normalizePage(page: unknown, d: Detected, mapStatus: (n: string | null) => StatusGroup): WorkTask | null {
  const p = obj(page);
  if (!p || p.object !== "page" || typeof p.id !== "string") return null;
  if (p.in_trash === true || p.archived === true) return null;
  const url = safeNotionUrl(p.url);
  if (!url) return null;
  const props = obj(p.properties) ?? {};
  const get = (prop?: RawProperty) => (prop ? props[prop.name] : undefined);
  const title = plain(obj(get(d.title))?.title).trim().slice(0, 300) || "(Untitled)";
  const statusName = d.status ? selectName(get(d.status), d.status.type) : null;
  let due: string | undefined;
  const start = obj(obj(get(d.due))?.date)?.start;
  if (typeof start === "string") {
    const day = start.slice(0, 10);   // mungkin berisi jam; ambil tanggalnya saja
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && isValidDate(day)) due = day;
  }
  const prio = d.priority ? selectName(get(d.priority), d.priority.type) : null;
  const edited = typeof p.last_edited_time === "string" ? p.last_edited_time : "";
  return { id: p.id, title, status: statusName ?? "No status", statusGroup: mapStatus(statusName), ...(due ? { due } : {}), ...(prio ? { priority: prio.slice(0, 40) } : {}), url, editedAt: edited };
}

/** Urut: due terdekat dulu (tanpa due di akhir), lalu prioritas, lalu judul. */
export function sortTasks(t: WorkTask[]): WorkTask[] {
  return [...t].sort((a, b) => (a.due ?? "9999-99-99").localeCompare(b.due ?? "9999-99-99") || priorityRank(a.priority) - priorityRank(b.priority) || a.title.localeCompare(b.title));
}
