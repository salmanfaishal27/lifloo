"use client";

import { useState } from "react";
import { Empty, MoodBadge, MOOD_LABELS, PageHead } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { DAY_NAMES, dayOfWeek } from "@/lib/domain";
import { useJournalDialogs } from "./dialogs";

export function JournalView() {
  const { data, repos, refresh, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const { journalDialog } = useJournalDialogs();
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [mood, setMood] = useState("");
  const tags = [...new Set(data.journal.flatMap((j) => j.tags))].sort();
  const l = data.journal
    .filter((j) => (!q || (j.title + j.text).toLowerCase().includes(q.toLowerCase())) && (!tag || j.tags.includes(tag)) && (!mood || String(j.mood) === mood))
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <PageHead sub="Entri harian, mood, tag, dan pencarian. Isi jurnal tidak dikirim ke layanan AI tanpa izin.">
        <button type="button" className="btn pri keep" onClick={() => journalDialog()}><Icon name="plus" size={15} /><span className="lb">Entri baru</span></button>
      </PageHead>
      <div className="card" style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <span><Icon name="spark" size={15} /> <b>Review mingguan</b> <span className="sub">— Sabtu ini waktu yang tepat untuk menutup pekan (Could).</span></span>
        <button type="button" className="btn sm" onClick={() => journalDialog(undefined, "mingguan")}>Mulai template mingguan</button>
      </div>
      <div className="fbar">
        <input className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul atau isi…" aria-label="Cari jurnal" style={{ flex: "2 1 220px" }} />
        <select className="in" aria-label="Filter tag" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Semua tag</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="in" aria-label="Filter mood" value={mood} onChange={(e) => setMood(e.target.value)}>
          <option value="">Semua mood</option>{[5, 4, 3, 2, 1].map((m) => <option key={m} value={m}>{m} · {MOOD_LABELS[m]}</option>)}
        </select>
      </div>
      <p className="sub" style={{ marginBottom: 8 }} role="status">{l.length} dari {data.journal.length} entri</p>
      <div className="g">
        {l.map((j) => (
          <section className="w" key={j.id} aria-label={j.title || "Entri jurnal"}>
            <div className="wh"><div><h2>{j.title || "(tanpa judul)"}</h2><p>{DAY_NAMES[dayOfWeek(j.date)]}, {fmt(j.date)}</p></div><MoodBadge mood={j.mood} /></div>
            <p style={{ color: "#ddd5e8", marginBottom: 10 }}>{j.text}</p>
            <div className="chips" style={{ marginBottom: 10 }}>{j.tags.map((t) => <span className="chip" key={t}>#{t}</span>)}</div>
            <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
              <button type="button" className="btn sm" onClick={() => journalDialog(j.id)}><Icon name="edit" size={14} /> Ubah</button>
              <button type="button" className="btn sm dng" onClick={() => dlg.confirm("Hapus entri jurnal?", <>Entri <b>{j.title || fmt(j.date)}</b> akan dihapus permanen.</>, "Hapus", async () => {
                await repos.journal.remove(j.id); await refresh(); toast("Entri dihapus", "trash");
              })}><Icon name="trash" size={14} /> Hapus</button>
            </div>
          </section>
        ))}
      </div>
      {!l.length && <Empty>Tidak ada entri yang cocok. <button type="button" className="btn sm" onClick={() => { setQ(""); setTag(""); setMood(""); }}>Reset pencarian</button></Empty>}
    </>
  );
}
