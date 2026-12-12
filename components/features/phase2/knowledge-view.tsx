"use client";

import { useState } from "react";
import { Empty, PageHead, Phase2Note, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { TextAreaField, TextField } from "@/components/modal/form";

export function KnowledgeView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const tags = [...new Set(data.notes.flatMap((n) => n.tags))].sort();
  const l = data.notes.filter((n) => (!q || (n.title + n.text).toLowerCase().includes(q.toLowerCase())) && (!tag || n.tags.includes(tag)));

  function newNote() {
    dlg.open({
      title: "Catatan baru", submit: "Simpan", initial: { t: "", x: "", tags: "" },
      render: () => (
        <>
          <TextField name="t" label="Judul" req />
          <TextAreaField name="x" label="Isi" />
          <TextField name="tags" label="Tag" hint="Pisahkan dengan koma" />
        </>
      ),
      onSubmit: async (d) => {
        if (!String(d.t).trim()) return { t: "Judul wajib diisi." };
        await repos.notes.create({ title: String(d.t).trim(), text: String(d.x).trim(), tags: String(d.tags).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean), date: today });
        await refresh();
        toast("Catatan tersimpan");
      },
    });
  }

  return (
    <>
      <PageHead sub="Catatan, ide, dan referensi dengan tag.">
        <button type="button" className="btn pri keep" onClick={newNote}><Icon name="plus" size={15} /><span className="lb">Catatan baru</span></button>
      </PageHead>
      <Phase2Note>Pencarian berdasarkan judul, isi, atau tag.</Phase2Note>
      <div className="fbar">
        <input className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari catatan…" aria-label="Cari catatan" style={{ flex: "2 1 220px" }} />
        <select className="in" aria-label="Filter tag" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Semua tag</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      <div className="g">
        {l.map((n) => (
          <Widget key={n.id} title={n.title} sub={fmt(n.date)}>
            <p style={{ color: "#ddd5e8", marginBottom: 10 }}>{n.text}</p>
            <div className="chips">{n.tags.map((t) => <span className="chip" key={t}>#{t}</span>)}</div>
            <div style={{ marginTop: "auto", paddingTop: 10 }}>
              <button type="button" className="btn sm dng" onClick={() => dlg.confirm("Hapus catatan?", <><b>{n.title}</b> akan dihapus permanen.</>, "Hapus", async () => { await repos.notes.remove(n.id); await refresh(); })}>
                <Icon name="trash" size={14} /> Hapus
              </button>
            </div>
          </Widget>
        ))}
      </div>
      {!l.length && <Empty>Tidak ada catatan yang cocok.</Empty>}
    </>
  );
}
