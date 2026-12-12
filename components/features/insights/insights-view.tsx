"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Alert, Empty, PageHead, Stat, Widget } from "@/components/ui/blocks";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import {
  accountBalance, addDays, adherenceInRange, diffDays, goalProgress, inRange, isOverdue, isValidDate, rp, sumByKind,
  type DateRange,
} from "@/lib/domain";

type RangeKey = "7" | "30" | "bulan" | "lalu" | "kustom";
type SrcKey = "tx" | "task" | "hab" | "goal" | "jr";
const NAMES: Record<SrcKey, string> = { tx: "Transaksi", task: "Tugas", hab: "Habit", goal: "Tujuan", jr: "Jurnal" };

export function InsightsView() {
  const { data, today, fmt, checkinSet } = useApp();
  const [rk, setRk] = useState<RangeKey>("bulan");
  const [custom, setCustom] = useState<[string, string]>(["2026-12-01", today]);
  const [src, setSrc] = useState<Record<SrcKey, boolean>>({ tx: true, task: true, hab: true, goal: true, jr: true });

  const r: DateRange = rk === "7" ? [addDays(today, -6), today] : rk === "30" ? [addDays(today, -29), today] : rk === "bulan" ? ["2026-12-01", today] : rk === "lalu" ? ["2026-11-01", "2026-11-30"] : custom;
  const bad = !isValidDate(r[0]) || !isValidDate(r[1]) || r[0] > r[1];
  const days = bad ? 0 : diffDays(r[1], r[0]) + 1;
  const editDate = (i: 0 | 1, v: string) => { const next: [string, string] = [r[0], r[1]]; next[i] = v; setCustom(next); setRk("kustom"); };

  const bals = (id?: string) => { const a = data.accounts.find((x) => x.id === id); return a ? accountBalance(a, data.transactions) : undefined; };
  const sections: React.ReactNode[] = [];
  if (!bad) {
    if (src.tx) {
      const inc = sumByKind(data.transactions, "income", r), ex = sumByKind(data.transactions, "expense", r);
      const by: Record<string, number> = {};
      data.transactions.filter((t) => t.kind === "expense" && inRange(t.date, r)).forEach((t) => { by[t.category] = (by[t.category] ?? 0) + t.amount; });
      const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const n = data.transactions.filter((t) => inRange(t.date, r)).length;
      sections.push(
        <Widget key="tx" title="Keuangan" sub={`${n} transaksi · transfer tidak dihitung`}>
          <div className="stats" style={{ marginBottom: 12 }}><Stat label="Pemasukan" value={rp(inc)} /><Stat label="Pengeluaran" value={rp(ex)} /><Stat label="Arus kas bersih" value={rp(inc - ex)} /></div>
          {top.length ? <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{top.map(([c, v]) => <Metric key={c} label={`${c} (${rp(v)})`} value={`${Math.round((v / ex) * 100)}%`} pct={(v / ex) * 100} />)}</div> : <Empty>Tidak ada pengeluaran pada periode ini.</Empty>}
        </Widget>,
      );
    }
    if (src.task) {
      const due = data.tasks.filter((t) => t.dueDate && inRange(t.dueDate, r));
      const dn = due.filter((t) => t.status === "Selesai");
      const dd = data.tasks.filter((t) => t.doneOn && inRange(t.doneOn, r)).length;
      const od = data.tasks.filter((t) => isOverdue(t, today) && inRange(t.dueDate, r)).length;
      sections.push(
        <Widget key="task" title="Tugas" sub="Penyelesaian terhadap tugas jatuh tempo">
          <div className="stats" style={{ marginBottom: 12 }}><Stat label="Jatuh tempo" value={due.length} /><Stat label="Selesai" value={dn.length} /><Stat label="Terlambat" value={od} /></div>
          <Metric label="Task completion rate" value={due.length ? `${Math.round((dn.length / due.length) * 100)}%` : "–"} pct={due.length ? (dn.length / due.length) * 100 : 0} />
          <p className="sub" style={{ marginTop: 8 }}>{dd} tugas diselesaikan pada periode ini.</p>
        </Widget>,
      );
    }
    if (src.hab) {
      const rows = data.habits.filter((h) => !h.archived).map((h) => ({ h, a: adherenceInRange(h, checkinSet, r, today) }));
      const tot = rows.reduce((a, x) => a + x.a.scheduled, 0), ch = rows.reduce((a, x) => a + x.a.done, 0);
      sections.push(
        <Widget key="hab" title="Habit" sub="Check-in dibanding jadwal">
          <Metric label={`Rata-rata adherence (${ch} dari ${tot} terjadwal)`} value={tot ? `${Math.round((ch / tot) * 100)}%` : "–"} pct={tot ? (ch / tot) * 100 : 0} />
          <div className="list" style={{ marginTop: 8 }}>
            {rows.map((x) => <div className="li" key={x.h.id}><span className="grow t">{x.h.name}</span><span className="sub">{x.a.done}/{x.a.scheduled}</span><b style={{ width: 44, textAlign: "right" }}>{x.a.pct}%</b></div>)}
          </div>
        </Widget>,
      );
    }
    if (src.goal) {
      const act = data.goals.filter((g) => g.status === "Aktif");
      const mdone = data.goals.flatMap((g) => g.milestones).filter((m) => m.done && m.doneOn && inRange(m.doneOn, r)).length;
      sections.push(
        <Widget key="goal" title="Tujuan" sub={`Kondisi per ${fmt(r[1])}`}>
          <div className="stats" style={{ marginBottom: 10 }}><Stat label="Tujuan aktif" value={act.length} /><Stat label="Milestone selesai di periode" value={mdone} /></div>
          <div className="list">{act.map((g) => <div className="li" key={g.id}><span className="grow t">{g.name}</span><b>{goalProgress(g, bals(g.linkedAccountId)).pct}%</b></div>)}</div>
        </Widget>,
      );
    }
    if (src.jr) {
      const e = data.journal.filter((j) => inRange(j.date, r));
      const mv = e.filter((j) => j.mood);
      const av = mv.length ? mv.reduce((a, j) => a + j.mood, 0) / mv.length : 0;
      sections.push(
        <Widget key="jr" title="Jurnal & mood" sub="Hanya dihitung lokal, tidak dikirim ke AI">
          <div className="stats"><Stat label="Entri" value={e.length} /><Stat label="Rata-rata mood" value={mv.length ? `${av.toFixed(1)} / 5` : "–"} /></div>
        </Widget>,
      );
    }
  }

  return (
    <>
      <PageHead sub="Ringkasan periode. Setiap laporan menyebut rentang tanggal dan sumber data." />
      <section className="w" style={{ marginBottom: 16 }} aria-label="Filter laporan">
        <div className="fbar" style={{ marginBottom: 10 }}>
          <div className="chips" role="group" aria-label="Periode">
            {([["7", "7 hari"], ["30", "30 hari"], ["bulan", "Bulan ini"], ["lalu", "Bulan lalu"], ["kustom", "Kustom"]] as [RangeKey, string][]).map(([k, l]) => (
              <button key={k} type="button" className={`btn sm ${rk === k ? "on" : ""}`} aria-pressed={rk === k} onClick={() => { if (k === "kustom") setCustom([r[0], r[1]]); setRk(k); }}>{l}</button>
            ))}
          </div>
        </div>
        <div className="row2">
          <div className="fld"><label htmlFor="ifrom">Dari tanggal</label><input id="ifrom" className="in" type="date" value={r[0]} onChange={(e) => editDate(0, e.target.value)} /></div>
          <div className="fld"><label htmlFor="ito">Sampai tanggal</label><input id="ito" className="in" type="date" value={r[1]} onChange={(e) => editDate(1, e.target.value)} /></div>
        </div>
        <div className="lbl" style={{ marginBottom: 4 }}>Sumber data</div>
        <div className="chips" style={{ gap: 12 }}>
          {(Object.keys(NAMES) as SrcKey[]).map((k) => (
            <label key={k} className="chk"><input type="checkbox" checked={src[k]} onChange={(e) => setSrc({ ...src, [k]: e.target.checked })} /> {NAMES[k]}</label>
          ))}
        </div>
      </section>
      {bad
        ? <Alert role="alert">Rentang tanggal tidak valid. Isi kedua tanggal dan pastikan tanggal awal tidak melewati tanggal akhir.</Alert>
        : <Alert kind="inf" icon="info" role="status"><b>Periode {fmt(r[0])} – {fmt(r[1])}</b> ({days} hari) · Sumber data: {(Object.keys(NAMES) as SrcKey[]).filter((k) => src[k]).map((k) => NAMES[k]).join(", ") || "tidak ada yang dipilih"}. Angka dihitung dari data di LIFLOO; tidak ada skor tunggal &quot;kualitas hidup&quot;.</Alert>}
      {!Object.values(src).some(Boolean) ? <Empty>Pilih minimal satu sumber data.</Empty> : <div className="g">{sections}</div>}
      <div style={{ marginTop: 16 }} />
      <Widget title="Asisten AI" sub="Opsional · Fase 3 · nonaktif" right={<Badge kind="mu" icon="lock">Nonaktif</Badge>}>
        <p style={{ color: "#d9d1e4" }}>Jika diaktifkan nanti: AI hanya membaca kategori data yang Anda izinkan, menyebut periode dan sumber setiap insight, dan <b>tidak membuat, mengubah, atau menghapus data tanpa konfirmasi Anda</b>. Fitur inti tetap berjalan tanpa AI.</p>
        <Link href="/settings?tab=priv" className="btn sm" style={{ marginTop: 10, alignSelf: "flex-start" }}>Atur izin AI di Settings</Link>
      </Widget>
    </>
  );
}
