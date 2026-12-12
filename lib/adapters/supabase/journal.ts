/**
 * Adapter Supabase (SERVER) untuk Jurnal. Hapus = arsip. Tag disimpan sebagai text[] (huruf kecil, unik).
 * Pencarian/saring (judul+isi, tag, mood) berjalan di sisi UI atas daftar yang dimuat (lib/domain/journal.ts);
 * kolom `search` + indeks GIN sudah ada bila volume nanti perlu pencarian di database.
 * Idempotensi: `opId` (UUID dari form) dipakai sebagai id baris -> kirim ulang tidak menggandakan entri.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMood, normalizeTags } from "../../domain/journal";
import type { JournalEntry, Mood } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { InvalidInputError } from "../../repositories/errors";
import { archiveRow, assertDate, assertText, asStr, fetchAll, insertIdempotent, updateRow, type Row } from "./db";

export const MAX_JOURNAL_TEXT = 20_000;

function entryOf(r: Row): JournalEntry {
  const mood = Number(r.mood);
  return {
    id: asStr(r.id), date: asStr(r.entry_date), title: asStr(r.title), text: asStr(r.body),
    mood: (isMood(mood) ? mood : 0) as Mood,
    tags: Array.isArray(r.tags) ? (r.tags as unknown[]).filter((t): t is string => typeof t === "string") : [],
  };
}
function assertTags(v: unknown): string[] {
  if (!Array.isArray(v) || v.some((t) => typeof t !== "string")) throw new InvalidInputError("Tags must be a list of text.");
  const tags = normalizeTags(v as string[]);
  if (tags.length > 20 || tags.some((t) => t.length > 40)) throw new InvalidInputError("Use at most 20 tags of up to 40 characters each.");
  return tags;
}
function assertMood(v: unknown): number {
  if (!isMood(v)) throw new InvalidInputError("Mood must be a whole number from 0 (none) to 5.");
  return v;
}

export function createSupabaseJournal(db: SupabaseClient): Pick<Repositories, "journal"> {
  return {
    journal: {
      async list() {
        const rows = await fetchAll<Row>((a, b) =>
          db.from("journal_entries").select("*").is("archived_at", null).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b), "journal.list");
        return rows.map(entryOf);
      },
      async create(input) {
        const row: Row = {
          entry_date: assertDate(input.date, "Date"), title: assertText(input.title ?? "", "Title", { max: 200 }),
          body: assertText(input.text, "Entry", { min: 1, max: MAX_JOURNAL_TEXT }), mood: assertMood(input.mood ?? 0), tags: assertTags(input.tags ?? []),
        };
        const created = await insertIdempotent(db, "journal_entries", row, input.opId,
          (ex) => ex.entry_date === row.entry_date && ex.title === row.title && ex.body === row.body);
        return entryOf(created);
      },
      async update(id, patch) {
        const set: Row = {};
        if (patch.date !== undefined) set.entry_date = assertDate(patch.date, "Date");
        if (patch.title !== undefined) set.title = assertText(patch.title, "Title", { max: 200 });
        if (patch.text !== undefined) set.body = assertText(patch.text, "Entry", { min: 1, max: MAX_JOURNAL_TEXT });
        if (patch.mood !== undefined) set.mood = assertMood(patch.mood);
        if (patch.tags !== undefined) set.tags = assertTags(patch.tags);
        return entryOf(await updateRow(db, "journal_entries", id, set, "Journal entry"));
      },
      async remove(id) {
        await archiveRow(db, "journal_entries", id);
      },
    },
  };
}
