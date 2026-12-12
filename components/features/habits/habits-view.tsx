"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { PageHead, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextAreaField, TextField, useForm, FormError, type Errors } from "@/components/modal/form";
import { addDays, adherence, dayOfWeek, DAY_SHORT, hasCheckin, isScheduled, streak, type Habit } from "@/lib/domain";

function DayPicker() {
  const f = useForm();
  const sel = (f.values.day as string[] | undefined) ?? [];
  if (f.str("freq") !== "tertentu") return null;
  return (
    <div className="fld">
      <span className="lbl" id="dl">Hari</span>
      <div className="chips" role="group" aria-labelledby="dl">
        {DAY_SHORT.map((x, i) => (
          <label key={x} className="chk" style={{ minHeight: 44, border: "1px solid var(--bd2)", borderRadius: 10, padding: "0 10px" }}>
            <input type="checkbox" checked={sel.includes(String(i))} onChange={(e) => f.set("day", e.target.checked ? [...sel, String(i)] : sel.filter((v) => v !== String(i)))} />{x}
          </label>
        ))}
      </div>
      <FormError name="day" />
    </div>
  );
}

export function HabitsView() {
  const { data, today, repos, refresh, fmt, checkinSet } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const hs = data.habits.filter((h) => !h.archived);
  const arch = data.habits.filter((h) => h.archived);

  function habitDialog(id?: string) {
    const h = id ? data.habits.find((x) => x.id === id) : undefined;
    dlg.open({
      title: h ? "Ubah habit" : "Habit baru", submit: "Simpan",
      initial: h
        ? { n: h.name, kind: h.kind, freq: h.days.length === 7 ? "harian" : "tertentu", day: h.days.map(String), tg: h.target }
        : { n: "", kind: "bangun", freq: "harian", day: ["1", "3", "5"], tg: "" },
      render: () => (
        <>
          <TextField name="n" label="Nama habit" req />
          <SelectField name="kind" label="Jenis" options={[["bangun", "Dibangun (positif)"], ["kurangi", "Dikurangi / dihentikan"]]} />
          <SelectField name="freq" label="Jadwal" options={[["harian", "Setiap hari"], ["tertentu", "Hari tertentu"]]} />
          <DayPicker />
          <TextField name="tg" label="Target" req placeholder="mis. 30 menit, 2 liter, maks. 60 menit" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Nama habit wajib diisi.";
        const dd = d.freq === "harian" ? [0, 1, 2, 3, 4, 5, 6] : ([] as string[]).concat(d.day).map(Number);
        if (!dd.length) e.day = "Pilih minimal satu hari.";
        if (!String(d.tg).trim()) e.tg = "Target wajib diisi agar pencapaian dapat dihitung.";
        if (Object.keys(e).length) return e;
        const rec = { name: String(d.n).trim(), kind: d.kind as Habit["kind"], days: dd, target: String(d.tg).trim() };
        if (h) await repos.habits.update(h.id, rec);
        else await repos.habits.create(rec);
        await refresh();
        toast("Habit tersimpan");
      },
    });
  }

  function checkinDialog(h: Habit) {
    if (hasCheckin(h, date, checkinSet)) { toast(`Habit ini sudah check-in pada ${fmt(date)}. Tidak ada check-in ganda.`, "info"); return; }
    dlg.open({
      title: `${h.kind === "kurangi" ? "Berhasil menahan: " : "Check-in: "}${h.name}`, submit: "Simpan check-in", initial: { note: "" },
      render: () => (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>Tanggal {fmt(date)} · target {h.target}</p>
          <TextAreaField name="note" label="Catatan singkat" placeholder="Opsional" />
        </>
      ),
      onSubmit: async (d) => {
        await repos.checkins.add({ habitId: h.id, date, note: String(d.note).trim(), time: "09:41" });
        await refresh();
        toast(`Check-in tersimpan pukul 09:41. Streak ${h.name}: ${streak(h, new Set([...checkinSet, `${h.id}|${date}`]), today)} hari.`, "flame");
      },
    });
  }

  const card = (h: Habit) => {
    const sc = isScheduled(h, date), c = hasCheckin(h, date, checkinSet);
    const a7 = adherence(h, checkinSet, 7, today), a30 = adherence(h, checkinSet, 30, today);
    const note = data.checkins.find((x) => x.habitId === h.id && x.date === date);
    return (
      <Widget key={h.id} title={h.name} sub={`${h.days.length === 7 ? "Setiap hari" : h.days.map((x) => DAY_SHORT[x]).join(", ")} · target ${h.target}`}
        right={<span style={{ display: "flex", gap: 6, alignItems: "center" }}>{h.kind === "kurangi" && <Badge kind="in" icon="down">Dikurangi</Badge>}<b style={{ display: "flex", alignItems: "center", gap: 3, color: "var(--ac2)" }}><Icon name="flame" size={17} />{streak(h, checkinSet, today)}</b></span>}>
        <div className="dots" role="img" aria-label={`7 hari terakhir: ${days.map((x) => `${fmt(x)} ${hasCheckin(h, x, checkinSet) ? "sudah" : isScheduled(h, x) ? "terlewat" : "libur"}`).join(", ")}`}>
          {days.map((x) => {
            const s = isScheduled(h, x), y = hasCheckin(h, x, checkinSet);
            return <span key={x} className={y ? "y" : s ? "" : "off"} title={`${fmt(x)}: ${y ? "check-in" : s ? "terlewat" : "tidak dijadwalkan"}`}>{y ? <Icon name="check" size={13} /> : s ? "·" : "–"}</span>;
          })}
        </div>
        <div className="sub" style={{ display: "flex", gap: 6, margin: "3px 0 8px" }}>
          {days.map((x) => <span key={x} style={{ width: 24, textAlign: "center", fontSize: 10.5 }}>{DAY_SHORT[dayOfWeek(x)][0]}</span>)}
        </div>
        <Metric label={`Pencapaian 7 hari: ${a7.done} dari ${a7.scheduled} terjadwal`} value={`${a7.pct}%`} pct={a7.pct} />
        <p className="sub" style={{ margin: "6px 0 10px" }}>30 hari: {a30.done}/{a30.scheduled} ({a30.pct}%) · Streak hanya menghitung hari terjadwal.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!sc ? <button type="button" className="btn sm" disabled>Tidak dijadwalkan pada {fmt(date)}</button>
            : c ? <button type="button" className="btn sm on" onClick={async () => { await repos.checkins.remove(h.id, date); await refresh(); toast("Check-in dibatalkan", "info"); }}><Icon name="check" size={14} /> Sudah check-in · Batalkan</button>
            : <button type="button" className="btn pri sm" onClick={() => checkinDialog(h)}>{h.kind === "kurangi" ? "Berhasil menahan diri" : "Check-in"}</button>}
          <button type="button" className="ibtn" onClick={() => habitDialog(h.id)} aria-label={`Ubah habit ${h.name}`}><Icon name="edit" size={16} /></button>
          <button type="button" className="ibtn" onClick={async () => { await repos.habits.update(h.id, { archived: true }); await refresh(); toast("Habit diarsipkan", "arch"); }} aria-label={`Arsipkan habit ${h.name}`}><Icon name="arch" size={16} /></button>
          <button type="button" className="ibtn" aria-label={`Hapus habit ${h.name}`}
            onClick={() => dlg.confirm("Hapus habit?", <><b>{h.name}</b> dan seluruh riwayat check-in-nya akan dihapus. Pertimbangkan Arsipkan untuk menyimpan riwayat.</>, "Hapus", async () => {
              await repos.habits.remove(h.id); await repos.checkins.removeAllForHabit(h.id); await refresh(); toast("Habit dihapus", "trash");
            })}><Icon name="trash" size={16} /></button>
        </div>
        {c && note?.note && <p className="sub" style={{ marginTop: 8 }}>Catatan: {note.note} ({note.time})</p>}
      </Widget>
    );
  };

  return (
    <>
      <PageHead sub="Check-in harian dan konsistensi berdasarkan jadwal habit.">
        <button type="button" className="btn pri keep" onClick={() => habitDialog()}><Icon name="plus" size={15} /><span className="lb">Habit baru</span></button>
      </PageHead>
      <div className="lbl" style={{ marginBottom: 6 }}>Tanggal check-in</div>
      <div className="ds" role="group" aria-label="Pilih tanggal check-in">
        {days.map((x) => (
          <button key={x} type="button" aria-pressed={date === x} onClick={() => setDate(x)}>
            <span>{x === today ? "Hari ini" : DAY_SHORT[dayOfWeek(x)]}</span><b>{+x.slice(8)}</b>
          </button>
        ))}
      </div>
      <div className="g">{hs.map(card)}</div>
      {arch.length > 0 && (
        <div className="sec" style={{ marginTop: 20 }}>
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>Habit terarsip</h2>
          <section className="w" aria-label="Habit terarsip">
            <div className="list">
              {arch.map((h) => (
                <div className="li" key={h.id}>
                  <span className="grow t">{h.name}</span>
                  <button type="button" className="btn sm" onClick={async () => { await repos.habits.update(h.id, { archived: false }); await refresh(); toast("Habit diaktifkan lagi", "arch"); }}>Aktifkan lagi</button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
