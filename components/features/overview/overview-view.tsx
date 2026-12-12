"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp, saveLayout } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { Alert } from "@/components/ui/blocks";
import {
  ActivityWidget, BriefingWidget, CalendarWidget, FinanceWidget, FocusModeWidget, FocusWidget, GoalsWidget, HabitsWidget,
  InboxWidget, LinksWidget, PriorityWidget, QuoteWidget, refTextOf, UpcomingWidget, ValuesWidget, VisionWidget, type WidgetCtx,
} from "./widgets";

interface WidgetDef { title: string; sub: string; span2?: boolean; optional?: boolean; render: (ctx: WidgetCtx) => ReactNode }

const DEFS: Record<string, WidgetDef> = {
  cal: { title: "Monthly Grid", sub: "Pilih tanggal untuk ringkasan", render: (c) => <CalendarWidget ctx={c} /> },
  activity: { title: "Radar Hari Ini", sub: "Ringkasan aktivitas tanggal terpilih", render: (c) => <ActivityWidget ctx={c} /> },
  priority: { title: "Tugas Prioritas", sub: "Mendekati deadline dan terlambat", render: (c) => <PriorityWidget ctx={c} /> },
  finance: { title: "Ringkasan Keuangan", sub: "Desember 2026", render: () => <FinanceWidget /> },
  habits: { title: "Habit Streaks", sub: "Check-in hari ini & konsistensi", render: () => <HabitsWidget /> },
  goals: { title: "Tujuan Aktif", sub: "Progres tujuan & milestone", render: () => <GoalsWidget /> },
  upcoming: { title: "Agenda & Tagihan Mendatang", sub: "7 hari ke depan", render: () => <UpcomingWidget /> },
  focus: { title: "High-Level Focus", sub: "Top 3 hari ini dan minggu ini", span2: true, render: (c) => <FocusWidget ctx={c} /> },
  focusmode: { title: "Focus Mode", sub: "Prioritas eksekusi hari ini", render: (c) => <FocusModeWidget ctx={c} /> },
  briefing: { title: "Daily Briefing", sub: "Target eksekusi & metrik utama", render: () => <BriefingWidget /> },
  inbox: { title: "Inbox", sub: "Catatan cepat untuk diproses", render: () => <InboxWidget /> },
  quote: { title: "Daily Inspiration", sub: "Kutipan motivasi hari ini", optional: true, render: () => <QuoteWidget /> },
  vision: { title: "Vision Board", sub: "Inspirasi visual jangka panjang", optional: true, render: () => <VisionWidget /> },
  links: { title: "Favorite Links", sub: "Akses cepat", optional: true, render: () => <LinksWidget /> },
  values: { title: "Core Values", sub: "Nilai yang memandu perilaku", optional: true, render: () => <ValuesWidget /> },
};

/** Isi dialog Atur Layout; memakai useApp agar daftar ikut berubah setelah tiap aksi. */
function LayoutEditor({ onClose }: { onClose: () => void }) {
  const { data, repos, refresh } = useApp();
  const toast = useToast();
  const ws = data.workspace.widgets;
  async function save(next: typeof ws) {
    saveLayout(next);
    await repos.workspace.update({ widgets: next });
    await refresh();
  }
  return (
    <>
      <p className="sub" style={{ marginBottom: 8 }}>Tampilkan, sembunyikan, atau ubah urutan widget. Perubahan tersimpan otomatis.</p>
      <div className="list">
        {ws.map((w, i) => (
          <div className="li" key={w.id}>
            <label className="chk grow">
              <input type="checkbox" checked={w.on} onChange={(e) => save(ws.map((x) => (x.id === w.id ? { ...x, on: e.target.checked } : x)))} />
              <span>{DEFS[w.id].title}{DEFS[w.id].optional && <> <span className="chip">opsional</span></>}</span>
            </label>
            <button type="button" className="ibtn" disabled={i === 0} aria-label={`Naikkan ${DEFS[w.id].title}`}
              onClick={() => { const n = [...ws]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; save(n); }}><Icon name="up" size={16} /></button>
            <button type="button" className="ibtn" disabled={i === ws.length - 1} aria-label={`Turunkan ${DEFS[w.id].title}`}
              onClick={() => { const n = [...ws]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; save(n); }}><Icon name="down" size={16} /></button>
          </div>
        ))}
      </div>
      <div className="df" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={async () => { await save(ws.map((w) => ({ id: w.id, on: true }))); toast("Layout dikembalikan ke default"); }}>Kembalikan default</button>
        <button type="button" className="btn pri" onClick={onClose}>Selesai</button>
      </div>
    </>
  );
}

/** Membuka dialog Atur Layout (dipakai Overview dan Settings). */
export function useLayoutDialog() {
  const dlg = useDialog();
  return () => dlg.open({ title: "Atur layout Overview", nofoot: true, render: (f) => <LayoutEditor onClose={f.close} /> });
}

export function OverviewView() {
  const { data, today, fmt, repos, refresh } = useApp();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const [focusMode, setFocusMode] = useState(false);

  const focusRefs = data.workspace.focusRefs;
  const ctx = useMemo<WidgetCtx>(() => {
    const setRefs = async (refs: string[]) => { await repos.workspace.update({ focusRefs: refs }); await refresh(); };
    return {
      date, setDate, focusRefs,
      refText: (id) => refTextOf(data, id),
      addFocus: (id) => {
        if (focusRefs.includes(id)) { toast("Sudah ada di Focus Mode", "info"); return; }
        setRefs([...focusRefs, id]);
        toast("Ditambahkan ke Focus Mode", "zap");
      },
      removeFocus: (id) => setRefs(focusRefs.filter((x) => x !== id)),
      clearFocus: () => setRefs([]),
    };
  }, [date, focusRefs, data, repos, refresh, toast]);

  const vis = data.workspace.widgets.filter((w) => w.on);
  const list = focusMode ? vis.filter((w) => ["focus", "focusmode", "priority", "habits"].includes(w.id)) : vis;
  const openLayout = useLayoutDialog();

  return (
    <>
      <div className="bar2">
        <div className="live"><i />LIFLOO PERSONAL COMMAND CENTER <span>· <Icon name="check" size={12} /> Tersimpan otomatis</span></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={openLayout}><Icon name="layout" size={15} /> Layout</button>
          <button type="button" className={`btn ${focusMode ? "on" : ""}`} aria-pressed={focusMode} onClick={() => setFocusMode((x) => !x)}>
            <Icon name="zap" size={15} />{focusMode ? "Keluar Focus Mode" : "Masuk Focus Mode"}
          </button>
        </div>
      </div>
      {focusMode && <Alert kind="inf" icon="info" role="status">Focus Mode aktif: hanya menampilkan prioritas, tugas, dan habit. Widget lain tersembunyi sementara.</Alert>}
      {list.length ? (
        <div className="g">
          {list.map((w) => {
            const d = DEFS[w.id];
            return <Widget key={w.id} title={d.title} sub={d.sub} className={d.span2 ? "s2" : ""} grip>{d.render(ctx)}</Widget>;
          })}
        </div>
      ) : (
        <div className="empty">Semua widget disembunyikan. <button type="button" className="btn sm" onClick={openLayout}>Atur Layout</button></div>
      )}
      <footer className="sub" style={{ marginTop: 26, borderTop: "1px solid #2b2435", paddingTop: 12, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
        <span>LIFLOO · PERSONAL COMMAND CENTER</span>
        <span>Data contoh · {fmt(today)}</span>
      </footer>
    </>
  );
}
