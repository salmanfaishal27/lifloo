/**
 * Bentuk & batas pengaturan Workspace yang disimpan sebagai JSON di `app_settings` (tabel TIDAK punya constraint JSON,
 * jadi validasi ada di sini dan dipakai di API + adapter + saat membaca). Membaca bersifat defensif: nilai rusak -> kosong.
 *   top3      -> app_settings.key = "top3"      : { day: [[id, text]...<=3], week: [[id, text]...<=3] }
 *   links     -> app_settings.key = "links"     : [[name, https-url]...<=20]
 *   focusRefs -> app_settings.key = "focusRefs" : [id...<=10]  (id tugas atau id Top 3)
 */
import type { Top3 } from "./types";

export const TOP3_MAX = 3;
export const TOP3_ID_MAX = 64;
export const TOP3_TEXT_MAX = 200;
export const LINKS_MAX = 20;
export const LINK_NAME_MAX = 80;
export const LINK_URL_MAX = 500;
export const FOCUS_MAX = 10;

export type WorkspaceKey = "top3" | "links" | "focusRefs";
export const WORKSPACE_KEYS: readonly WorkspaceKey[] = ["top3", "links", "focusRefs"];

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });

function pairList(v: unknown, label: string, a: { min: number; max: number }, b: { min: number; max: number }, max: number): Result<[string, string][]> {
  if (!Array.isArray(v) || v.length > max) return bad(`${label} must be a list of at most ${max} items.`);
  const out: [string, string][] = [];
  for (const x of v) {
    if (!Array.isArray(x) || x.length !== 2 || typeof x[0] !== "string" || typeof x[1] !== "string") return bad(`${label} items must be [text, text] pairs.`);
    const p = x[0].trim(), q = x[1].trim();
    if (p.length < a.min || p.length > a.max) return bad(`${label}: first value must be ${a.min}–${a.max} characters.`);
    if (q.length < b.min || q.length > b.max) return bad(`${label}: second value must be ${b.min}–${b.max} characters.`);
    out.push([p, q]);
  }
  return { ok: true, value: out };
}

export function validateTop3(v: unknown): Result<Top3> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return bad("Top 3 must be an object with day and week lists.");
  const o = v as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => k !== "day" && k !== "week");
  if (extra.length) return bad(`Unknown Top 3 keys: ${extra.join(", ")}.`);
  const day = pairList(o.day, "Today's Top 3", { min: 1, max: TOP3_ID_MAX }, { min: 0, max: TOP3_TEXT_MAX }, TOP3_MAX);
  if (!day.ok) return day;
  const week = pairList(o.week, "This week's Top 3", { min: 1, max: TOP3_ID_MAX }, { min: 0, max: TOP3_TEXT_MAX }, TOP3_MAX);
  if (!week.ok) return week;
  const ids = [...day.value, ...week.value].map((x) => x[0]);
  if (new Set(ids).size !== ids.length) return bad("Top 3 ids must be unique.");
  return { ok: true, value: { day: day.value, week: week.value } };
}

/** Hanya http(s): `javascript:`/`data:` dsb. ditolak. */
export function isSafeUrl(u: string): boolean {
  if (u.length > LINK_URL_MAX) return false;
  try { const p = new URL(u).protocol; return p === "https:" || p === "http:"; } catch { return false; }
}
export function validateLinks(v: unknown): Result<[string, string][]> {
  const r = pairList(v, "Links", { min: 1, max: LINK_NAME_MAX }, { min: 1, max: LINK_URL_MAX }, LINKS_MAX);
  if (!r.ok) return r;
  if (!r.value.every((l) => isSafeUrl(l[1]))) return bad("Link addresses must be valid http:// or https:// URLs.");
  return r;
}
export function validateFocusRefs(v: unknown): Result<string[]> {
  if (!Array.isArray(v) || v.length > FOCUS_MAX) return bad(`Focus must be a list of at most ${FOCUS_MAX} items.`);
  if (!v.every((x) => typeof x === "string" && x.length >= 1 && x.length <= TOP3_ID_MAX)) return bad(`Focus items must be ids of 1–${TOP3_ID_MAX} characters.`);
  if (new Set(v).size !== v.length) return bad("Focus items must be unique.");
  return { ok: true, value: v as string[] };
}

/** Baca defensif dari database: bentuk salah -> `undefined` (pemanggil memakai default kosong). */
export const readTop3 = (v: unknown): Top3 | undefined => { const r = validateTop3(v); return r.ok ? r.value : undefined; };
export const readLinks = (v: unknown): [string, string][] | undefined => { const r = validateLinks(v); return r.ok ? r.value : undefined; };
export const readFocusRefs = (v: unknown): string[] | undefined => { const r = validateFocusRefs(v); return r.ok ? r.value : undefined; };
