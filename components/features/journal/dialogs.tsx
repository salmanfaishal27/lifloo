"use client";

import { Icon, type IconName } from "@/components/ui/icon";
import { MOOD_LABELS } from "@/components/ui/blocks";
import { SelectField, TextAreaField, TextField, useForm, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { isValidDate, type Mood } from "@/lib/domain";
import { newUuid } from "@/lib/uuid";

const TEMPLATES: Record<string, string> = {
  "": "",
  harian: "Three things that went well today:\n1. \n2. \n3. \n\nWhat I want to improve tomorrow:\n",
  mingguan: "This week's achievements:\n\nBiggest obstacle:\n\nThree priorities for next week:\n1. \n2. \n3. \n",
  syukur: "Today I am grateful for:\n1. \n2. \n3. \n",
};

function MoodPicker() {
  const f = useForm();
  const cur = f.str("mood");
  return (
    <div className="fld">
      <span className="lbl" id="ml">Mood (optional)</span>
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
        <input type="radio" name="mood" value="" checked={!cur} onChange={() => f.set("mood", "")} /> No mood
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
    // Kunci idempotensi per pembukaan form: klik ganda / kirim ulang tidak menggandakan entri.
    const opId = newUuid();
    dlg.open({
      title: j ? "Edit journal entry" : "New journal entry", wide: true, submit: "Save",
      initial: j
        ? { date: j.date, title: j.title, txt: j.text, mood: j.mood ? String(j.mood) : "", tags: j.tags.join(", "), tpl: "" }
        : { date: today, title: template === "mingguan" ? "Weekly review" : "", txt: TEMPLATES[template] ?? "", mood: "", tags: template === "mingguan" ? "review" : "", tpl: template },
      render: () => (
        <>
          <div className="row2">
            <TextField name="date" label="Date" type="date" req />
            <SelectField name="tpl" label="Reflection template (Could)" options={[["", "No template"], ["harian", "Daily reflection"], ["mingguan", "Weekly review"], ["syukur", "Gratitude"]]}
              onValueChange={(v, f) => f.patch({ txt: TEMPLATES[v] || f.str("txt") })} />
          </div>
          <TextField name="title" label="Title (optional)" />
          <TextAreaField name="txt" label="Entry" req rows={6} />
          <MoodPicker />
          <TextField name="tags" label="Tag" placeholder="work, gratitude" hint="Separate with commas" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!isValidDate(String(d.date))) e.date = "Enter a valid date.";
        if (!String(d.txt).trim()) e.txt = "Journal entry text is required.";
        if (Object.keys(e).length) return e;
        const rec = {
          date: String(d.date), title: String(d.title).trim(), text: String(d.txt).trim(), mood: (d.mood ? Number(d.mood) : 0) as Mood,
          tags: String(d.tags).split(",").map((x) => x.trim().toLowerCase().replace(/^#/, "")).filter(Boolean),
        };
        if (j) await repos.journal.update(j.id, rec);
        else await repos.journal.create({ ...rec, opId });
        await refresh();
        toast("Journal entry saved");
      },
    });
  }
  return { journalDialog };
}
