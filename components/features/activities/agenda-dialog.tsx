"use client";

import { TextField } from "@/components/modal/form";
import type { Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { AGENDA_TITLE_MAX, isAgendaTime, isValidDate } from "@/lib/domain";
import type { AgendaItem } from "@/lib/domain";
import { newUuid } from "@/lib/uuid";

/** Dialog buat/ubah acara + konfirmasi hapus (= arsip). `onChanged` dipanggil setelah tersimpan (muat ulang). */
export function useEventDialogs(onChanged: () => Promise<void> | void) {
  const { repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();

  function eventDialog(o: { item?: AgendaItem; date?: string }) {
    const it = o.item;
    // Kunci idempotensi dibuat SEKALI saat dialog dibuka: klik ganda / "coba lagi" tidak menggandakan acara.
    const opId = newUuid();
    dlg.open({
      title: it ? "Edit event" : "New event", submit: "Save",
      initial: it ? { t: it.title, date: it.date, time: it.time } : { t: "", date: o.date ?? today, time: "" },
      render: () => (
        <>
          <TextField name="t" label="Title" req />
          <div className="row2">
            <TextField name="date" label="Date" type="date" req />
            <TextField name="time" label="Time (optional)" type="time" />
          </div>
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const title = String(d.t).trim(), date = String(d.date), time = String(d.time ?? "");
        if (!title) e.t = "Title is required.";
        else if (title.length > AGENDA_TITLE_MAX) e.t = `Title must be at most ${AGENDA_TITLE_MAX} characters.`;
        if (!isValidDate(date)) e.date = "Date is invalid.";
        if (time && !isAgendaTime(time)) e.time = "Time must be HH:MM.";
        if (Object.keys(e).length) return e;
        if (it) await repos.agenda.update(it.id, { title, date, time });
        else await repos.agenda.create({ title, date, time, done: false, opId });
        await refresh();
        await onChanged();
        toast("Event saved");
      },
    });
  }

  function deleteEvent(it: AgendaItem) {
    dlg.confirm("Delete event?", <><b>{it.title}</b> will be removed from your calendar (it is archived, not erased).</>, "Delete", async () => {
      await repos.agenda.remove(it.id);
      await refresh();
      await onChanged();
      toast("Event deleted", "trash");
    });
  }

  async function toggleDone(it: AgendaItem) {
    await repos.agenda.update(it.id, { done: !it.done });
    await refresh();
    await onChanged();
  }

  return { eventDialog, deleteEvent, toggleDone };
}
