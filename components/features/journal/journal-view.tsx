"use client";

import { useState } from "react";
import { Empty, MoodBadge, MOOD_LABELS, PageHead } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { DAY_NAMES, dayOfWeek, searchEntries } from "@/lib/domain";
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
  const l = searchEntries(data.journal, { q, tag, mood });

  return (
    <>
      <PageHead sub="Daily entries, mood, tags, and search. Journal content is never sent to outside services without permission.">
        <button type="button" className="btn pri keep" onClick={() => journalDialog()}><Icon name="plus" size={15} /><span className="lb">New entry</span></button>
      </PageHead>
      <div className="card" style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <span><Icon name="spark" size={15} /> <b>Weekly review</b> <span className="sub">— Saturday is a good time to close out the week (Could).</span></span>
        <button type="button" className="btn sm" onClick={() => journalDialog(undefined, "mingguan")}>Start weekly template</button>
      </div>
      <div className="fbar">
        <input className="in" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or content…" aria-label="Search journal" style={{ flex: "2 1 220px" }} />
        <select className="in" aria-label="Tag filter" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="in" aria-label="Mood filter" value={mood} onChange={(e) => setMood(e.target.value)}>
          <option value="">All moods</option>{[5, 4, 3, 2, 1].map((m) => <option key={m} value={m}>{m} · {MOOD_LABELS[m]}</option>)}
        </select>
      </div>
      <p className="sub" style={{ marginBottom: 8 }} role="status">{l.length} of {data.journal.length} {data.journal.length === 1 ? "entry" : "entries"}</p>
      <div className="g">
        {l.map((j) => (
          <section className="w" key={j.id} aria-label={j.title || "Journal entry"}>
            <div className="wh"><div><h2>{j.title || "(untitled)"}</h2><p>{DAY_NAMES[dayOfWeek(j.date)]}, {fmt(j.date)}</p></div><MoodBadge mood={j.mood} /></div>
            <p style={{ color: "#e4e2d8", marginBottom: 10 }}>{j.text}</p>
            <div className="chips" style={{ marginBottom: 10 }}>{j.tags.map((t) => <span className="chip" key={t}>#{t}</span>)}</div>
            <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
              <button type="button" className="btn sm" onClick={() => journalDialog(j.id)}><Icon name="edit" size={14} /> Edit</button>
              <button type="button" className="btn sm dng" onClick={() => dlg.confirm("Delete journal entry?", <>Entry <b>{j.title || fmt(j.date)}</b> will be permanently deleted.</>, "Delete", async () => {
                await repos.journal.remove(j.id); await refresh(); toast("Entry deleted", "trash");
              })}><Icon name="trash" size={14} /> Delete</button>
            </div>
          </section>
        ))}
      </div>
      {!data.journal.length && (
        <Empty>
          <p style={{ marginBottom: 10 }}>Your journal is empty. Write the first entry; mood and tags are optional.</p>
          <button type="button" className="btn pri" onClick={() => journalDialog()}><Icon name="plus" size={15} /> Write your first entry</button>
        </Empty>
      )}
      {!!data.journal.length && !l.length && <Empty>No entries match. <button type="button" className="btn sm" onClick={() => { setQ(""); setTag(""); setMood(""); }}>Reset search</button></Empty>}
    </>
  );
}
