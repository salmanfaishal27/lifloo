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
      title: "New note", submit: "Save", initial: { t: "", x: "", tags: "" },
      render: () => (
        <>
          <TextField name="t" label="Title" req />
          <TextAreaField name="x" label="Content" />
          <TextField name="tags" label="Tag" hint="Separate with commas" />
        </>
      ),
      onSubmit: async (d) => {
        if (!String(d.t).trim()) return { t: "Title is required." };
        await repos.notes.create({ title: String(d.t).trim(), text: String(d.x).trim(), tags: String(d.tags).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean), date: today });
        await refresh();
        toast("Note saved");
      },
    });
  }

  return (
    <>
      <PageHead sub="Notes, ideas, and references with tags.">
        <button type="button" className="btn pri keep" onClick={newNote}><Icon name="plus" size={15} /><span className="lb">New note</span></button>
      </PageHead>
      <Phase2Note>Search by title, content, or tag.</Phase2Note>
      <div className="fbar">
        <input className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes…" aria-label="Search notes" style={{ flex: "2 1 220px" }} />
        <select className="in" aria-label="Tag filter" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      <div className="g">
        {l.map((n) => (
          <Widget key={n.id} title={n.title} sub={fmt(n.date)}>
            <p style={{ color: "#ddd5e8", marginBottom: 10 }}>{n.text}</p>
            <div className="chips">{n.tags.map((t) => <span className="chip" key={t}>#{t}</span>)}</div>
            <div style={{ marginTop: "auto", paddingTop: 10 }}>
              <button type="button" className="btn sm dng" onClick={() => dlg.confirm("Delete note?", <><b>{n.title}</b> will be permanently deleted.</>, "Delete", async () => { await repos.notes.remove(n.id); await refresh(); })}>
                <Icon name="trash" size={14} /> Delete
              </button>
            </div>
          </Widget>
        ))}
      </div>
      {!l.length && <Empty>{data.notes.length ? "No matching notes." : "No notes yet."}</Empty>}
    </>
  );
}
