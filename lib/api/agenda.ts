/**
 * Route /api/v1 Agenda: GET /agenda?from&to, POST /agenda, PATCH/DELETE /agenda/:id (DELETE = arsip).
 * Tanpa query = jendela default (hari ini −31..+92). Agenda TIDAK ikut snapshot lain agar snapshot tetap kecil.
 * `opId` (UUID dari klien) = kunci idempotensi pembuatan. Jam kosong ("") = tanpa jam.
 */
import { AGENDA_MAX_SPAN_DAYS, AGENDA_TITLE_MAX, isAgendaTime } from "../domain/agenda";
import { diffDays } from "../domain/time";
import type { AgendaItem } from "../domain/types";
import { fail, json } from "./http";
import type { ApiContext, Route } from "./router";
import { bool, date, object, patch, str, uuid, type Fields } from "./validate";

const ok = (data: unknown, status = 200) => json(status, { data });
const title = str({ min: 1, max: AGENDA_TITLE_MAX });
const time = (v: unknown, p: string, f: Fields): string | undefined => {
  if (v === "" || isAgendaTime(v)) return v as string;
  f[p] = "Must be a time written HH:MM (24-hour), or empty for no time.";
  return undefined;
};
const agendaCreate = object({ date, title }, { time, done: bool, opId: uuid });
const agendaPatch = patch({ date, title, time, done: bool });

const bad = (f: Fields) => fail(400, "invalid_input", "Fix the highlighted fields and try again.", f);

function queryDate(q: URLSearchParams, key: string, f: Fields): string | undefined {
  const all = q.getAll(key);
  if (all.length > 1) { f[key] = "Send this only once."; return undefined; }
  if (!all.length) return undefined;
  const probe: Fields = {};
  const v = date(all[0], key, probe);
  if (v === undefined) { f[key] = probe[key]; return undefined; }
  return v;
}

export const agendaRoutes: Route[] = [
  { method: "GET", re: /^agenda$/, handle: async (c: ApiContext, a) => {
    const f: Fields = {};
    for (const k of new Set(a.query.keys())) if (k !== "from" && k !== "to") f[k] = "Unknown parameter.";
    const from = queryDate(a.query, "from", f), to = queryDate(a.query, "to", f);
    if ((from === undefined) !== (to === undefined) && !Object.keys(f).length) f[from === undefined ? "from" : "to"] = "Send both from and to, or neither.";
    if (from && to) {
      if (from > to) f.to = "End date must not be before the start date.";
      else if (diffDays(to, from) + 1 > AGENDA_MAX_SPAN_DAYS) f.to = `Ask for at most ${AGENDA_MAX_SPAN_DAYS} days at a time.`;
    }
    if (Object.keys(f).length) return bad(f);
    const items = from && to ? await c.activities.agenda.range(from, to) : await c.activities.agenda.list();
    return ok({ items, available: c.activities.agenda.available ? c.activities.agenda.available() : true });
  } },
  { method: "POST", re: /^agenda$/, body: agendaCreate, handle: async (c, a) => {
    const b = a.body as Partial<AgendaItem>;
    return ok(await c.activities.agenda.create({ time: "", done: false, ...b } as Omit<AgendaItem, "id">), 201);
  } },
  { method: "PATCH", re: /^agenda\/([^/]+)$/, body: agendaPatch, handle: async (c, a) => ok(await c.activities.agenda.update(a.params[0], a.body as Partial<AgendaItem>)) },
  { method: "DELETE", re: /^agenda\/([^/]+)$/, handle: async (c, a) => { await c.activities.agenda.remove(a.params[0]); return ok({ ok: true }); } },
];
