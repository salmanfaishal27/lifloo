"use client";

import { Icon, type IconName } from "@/components/ui/icon";
import { MOOD_LABELS } from "@/components/ui/blocks";
import { SelectField, TextAreaField, TextField, useForm, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { isValidDate, type Mood } from "@/lib/domain";

const TEMPLATES: Record<string, string> = {
  "": "",
  harian: "Tiga hal yang berjalan baik hari ini:\n1. \n2. \n3. \n\nYang ingin saya perbaiki besok:\n",
  mingguan: "Pencapaian pekan ini:\n\nHambatan terbesar:\n\nTiga prioritas pekan depan:\n1. \n2. \n3. \n",
  syukur: "Hari ini saya bersyukur untuk:\n1. \n2. \n3. \n",
};

function MoodPicker() {
  const f = useForm();
  const cur = f.str("mood");
  return (
    <div className="fld">
      <span className="lbl" id="ml">Mood (opsional)</span>
      <div className="sgl" role="radiogroup" aria-labelledby="ml">
        {[1, 2, 3, 4, 5].map((m) => (
          <label key={m}>
            <input type="radio" name="mood" value={m} checked={cur === String(m)} onChange={() => f.set("mood", String(m))} />
            <Icon name={`m${m}` as IconName} size={22} />
            <span>{m} · {MOOD_LABELS[m]}</span>
          </label>
        ))}
      </div>
      <label className="chk">
        <input type="radio" name="mood" value="" checked={!cur} onChange={() => f.set("mood", "")} /> Tanpa mood
      </label>
    </div>
  );
}

export function useJournalDialogs() {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();

  function journalDialog(id?: string, template = "") {
    const j = id ? data.journal.find((x) => x.id === id) : undefined;
    dlg.open({
      title: j ? "Ubah entri jurnal" : "Entri jurnal baru", wide: true, submit: "Simpan",
      initial: j
        ? { date: j.date, title: j.title, txt: j.text, mood: j.mood ? String(j.mood) : "", tags: j.tags.join(", "), tpl: "" }
        : { date: today, title: template === "mingguan" ? "Review mingguan" : "", txt: TEMPLATES[template] ?? "", mood: "", tags: template === "mingguan" ? "review" : "", tpl: template },
      render: () => (
        <>
          <div className="row2">
            <TextField name="date" label="Tanggal" type="date" req />
            <SelectField name="tpl" label="Template refleksi (Could)" options={[["", "Tanpa template"], ["harian", "Refleksi harian"], ["mingguan", "Review mingguan"], ["syukur", "Gratitude"]]}
              onValueChange={(v, f) => f.patch({ txt: TEMPLATES[v] || f.str("txt") })} />
          </div>
          <TextField name="title" label="Judul (opsional)" />
          <TextAreaField name="txt" label="Isi" req rows={6} />
          <MoodPicker />
          <TextField name="tags" label="Tag" placeholder="kerja, syukur" hint="Pisahkan dengan koma" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!isValidDate(String(d.date))) e.date = "Tanggal wajib diisi dengan benar.";
        if (!String(d.txt).trim()) e.txt = "Isi jurnal wajib diisi.";
        if (Object.keys(e).length) return e;
        const rec = {
          date: String(d.date), title: String(d.title).trim(), text: String(d.txt).trim(), mood: (d.mood ? Number(d.mood) : 0) as Mood,
          tags: String(d.tags).split(",").map((x) => x.trim().toLowerCase().replace(/^#/, "")).filter(Boolean),
        };
        if (j) await repos.journal.update(j.id, rec);
        else await repos.journal.create(rec);
        await refresh();
        toast("Entri jurnal tersimpan");
      },
    });
  }
  return { journalDialog };
}
