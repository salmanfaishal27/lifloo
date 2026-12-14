/**
 * Adapter Supabase (SERVER) untuk Agenda (`agenda_items`: item_date, item_time nullable, title, done, archived_at).
 *  - Hapus = ARSIP (tabel tak punya hak DELETE). Baca hanya baris aktif milik pengguna (RLS owner-only).
 *  - `list()` = jendela default (hari ini −31 s/d +92 hari) agar snapshot kecil; `range(from,to)` untuk navigasi bulan di luar jendela.
 *    Keduanya maks. AGENDA_MAX_ROWS baris, urut tanggal, jam (tanpa jam di belakang), id.
 *  - Jam kosong ("") disimpan NULL; "00:00" adalah jam sah.
 *  - Idempotensi: `opId` (UUID dari form) dipakai sebagai id baris -> kirim ulang tidak menggandakan acara.
 *  - Ketahanan: tabel tidak ada (PGRST205 / 42P01) -> `list()`/`range()` = [] dan `available()` = false; tulis ditolak NotConnectedError.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AGENDA_MAX_ROWS, AGENDA_MAX_SPAN_DAYS, AGENDA_TITLE_MAX, agendaWindow, compareAgenda, isAgendaTime, timeFromDb,
} from "../../domain/agenda";
import { diffDays } from "../../domain/time";
import type { AgendaItem } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { InvalidInputError, NotConnectedError } from "../../repositories/errors";
import { archiveRow, assertDate, assertText, asStr, insertIdempotent, toRepoError, updateRow, type PgError, type Row } from "./db";

export interface AgendaDeps { today: () => string }

export function agendaOf(r: Row): AgendaItem {
  return { id: asStr(r.id), date: asStr(r.item_date), time: timeFromDb(r.item_time), title: asStr(r.title), done: r.done === true };
}
function assertTime(v: unknown): string | null {
  if (v === "" || v === null || v === undefined) return null;
  if (!isAgendaTime(v)) throw new InvalidInputError("Time must be written HH:MM (24-hour), or left empty.");
  return v;
}
const assertTitle = (v: unknown) => assertText(v, "Title", { min: 1, max: AGENDA_TITLE_MAX });

export function createSupabaseAgenda(db: SupabaseClient, deps: AgendaDeps): Pick<Repositories, "agenda"> {
  let available = true;

  async function fetchRange(from: string, to: string): Promise<AgendaItem[]> {
    const res = await db.from("agenda_items").select("*").is("archived_at", null).gte("item_date", from).lte("item_date", to)
      .order("item_date").order("item_time", { ascending: true, nullsFirst: false }).order("id").limit(AGENDA_MAX_ROWS);
    if (res.error) {
      const e = toRepoError(res.error as PgError, "agenda_items.list");
      if (e instanceof NotConnectedError) { available = false; return []; }
      throw e;
    }
    available = true;
    return ((res.data ?? []) as Row[]).map(agendaOf).sort(compareAgenda);
  }

  const agenda: Repositories["agenda"] = {
    available: () => available,
    list: () => { const w = agendaWindow(deps.today()); return fetchRange(w.from, w.to); },
    async range(from, to) {
      const f = assertDate(from, "From") as string, t = assertDate(to, "To") as string;
      if (f > t) throw new InvalidInputError("The end date cannot be before the start date.");
      if (diffDays(t, f) + 1 > AGENDA_MAX_SPAN_DAYS) throw new InvalidInputError(`Ask for at most ${AGENDA_MAX_SPAN_DAYS} days at a time.`);
      return fetchRange(f, t);
    },
    async create(input) {
      const row: Row = {
        item_date: assertDate(input.date, "Date"), item_time: assertTime(input.time), title: assertTitle(input.title),
        done: input.done === true,
      };
      const created = await insertIdempotent(db, "agenda_items", row, input.opId,
        (ex) => ex.item_date === row.item_date && ex.title === row.title && timeFromDb(ex.item_time) === (row.item_time ?? ""));
      return agendaOf(created);
    },
    async update(id, patch) {
      const set: Row = {};
      if (patch.date !== undefined) set.item_date = assertDate(patch.date, "Date");
      if (patch.time !== undefined) set.item_time = assertTime(patch.time);
      if (patch.title !== undefined) set.title = assertTitle(patch.title);
      if (patch.done !== undefined) {
        if (typeof patch.done !== "boolean") throw new InvalidInputError("Done must be true or false.");
        set.done = patch.done;
      }
      return agendaOf(await updateRow(db, "agenda_items", id, set, "Event"));
    },
    async remove(id) {
      await archiveRow(db, "agenda_items", id);
    },
  };
  return { agenda };
}
