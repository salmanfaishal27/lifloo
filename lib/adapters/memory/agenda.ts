/**
 * Adapter in-memory Agenda (development/tes): perilaku sama dengan adapter database (validasi, `opId` idempoten,
 * `list()` = seluruh data kecil di memori, `range` terbatas, hapus = hilang dari daftar).
 */
import { AGENDA_MAX_ROWS, AGENDA_MAX_SPAN_DAYS, AGENDA_TITLE_MAX, compareAgenda, isAgendaTime } from "../../domain/agenda";
import { diffDays, isValidDate } from "../../domain/time";
import type { AgendaItem } from "../../domain/types";
import type { AgendaRepository } from "../../repositories";
import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { lastId } from "./ids";

const dateOk = (v: unknown, f: string): string => {
  if (typeof v !== "string" || !isValidDate(v)) throw new InvalidInputError(`${f} must be a valid date (YYYY-MM-DD).`);
  return v;
};
function titleOk(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new InvalidInputError("Title is required.");
  if (s.length > AGENDA_TITLE_MAX) throw new InvalidInputError(`Title must be at most ${AGENDA_TITLE_MAX} characters.`);
  return s;
}
function timeOk(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (!isAgendaTime(v)) throw new InvalidInputError("Time must be written HH:MM (24-hour), or left empty.");
  return v;
}

export function createMemoryAgenda(initial: AgendaItem[]): AgendaRepository {
  let items: AgendaItem[] = structuredClone(initial);
  let n = lastId(items);
  const out = (l: AgendaItem[]) => structuredClone([...l].sort(compareAgenda));
  return {
    list: async () => out(items).slice(0, AGENDA_MAX_ROWS),
    async range(from, to) {
      const f = dateOk(from, "From"), t = dateOk(to, "To");
      if (f > t) throw new InvalidInputError("The end date cannot be before the start date.");
      if (diffDays(t, f) + 1 > AGENDA_MAX_SPAN_DAYS) throw new InvalidInputError(`Ask for at most ${AGENDA_MAX_SPAN_DAYS} days at a time.`);
      return out(items.filter((a) => a.date >= f && a.date <= t)).slice(0, AGENDA_MAX_ROWS);
    },
    async create(input) {
      const { opId } = input;
      const row = { date: dateOk(input.date, "Date"), time: timeOk(input.time), title: titleOk(input.title), done: input.done === true };
      const id = opId ?? `ag${++n}`;
      const ex = items.find((a) => a.id === id);
      if (ex) return structuredClone(ex);
      const made: AgendaItem = { id, ...row };
      items = [...items, made];
      return structuredClone(made);
    },
    async update(id, patch) {
      const cur = items.find((a) => a.id === id);
      if (!cur) throw new NotFoundError("Event");
      const next: AgendaItem = { ...cur };
      if (patch.date !== undefined) next.date = dateOk(patch.date, "Date");
      if (patch.time !== undefined) next.time = timeOk(patch.time);
      if (patch.title !== undefined) next.title = titleOk(patch.title);
      if (patch.done !== undefined) {
        if (typeof patch.done !== "boolean") throw new InvalidInputError("Done must be true or false.");
        next.done = patch.done;
      }
      items = items.map((a) => (a.id === id ? next : a));
      return structuredClone(next);
    },
    async remove(id) {
      items = items.filter((a) => a.id !== id);
    },
  };
}
