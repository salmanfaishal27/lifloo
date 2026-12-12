"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useFinanceDialogs } from "@/components/features/finance/dialogs";
import { useTaskDialogs } from "@/components/features/activities/dialogs";
import { useJournalDialogs } from "@/components/features/journal/dialogs";
import { billStatus, DAY_NAMES, dayOfWeek, diffDays, dueLabel, isOverdue, rp } from "@/lib/domain";
import { endDemoSession } from "@/lib/auth/demo-session";
import { NAV } from "./nav";

type Pop = null | "qc" | "bell" | "user";

export function Header() {
  const { data, today, fmt } = useApp();
  const path = usePathname();
  const router = useRouter();
  const dlg = useDialog();
  const { txDialog } = useFinanceDialogs();
  const { taskDialog } = useTaskDialogs();
  const { journalDialog } = useJournalDialogs();
  const [pop, setPop] = useState<Pop>(null);
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLElement>(null);

  const slug = path.split("/")[1] ?? "overview";
  const cur = NAV.find((n) => n.slug === slug) ?? NAV[0];

  const notifs = useMemo(() => {
    const a: { icon: IconName; t: string; s: string; go: string }[] = [];
    data.tasks.filter((t) => isOverdue(t, today)).forEach((t) => a.push({ icon: "alert", t: "Tugas terlambat: " + t.title, s: dueLabel(t.dueDate, false, today), go: "activities" }));
    data.bills.filter((b) => billStatus(b, today) === "Terlambat").forEach((b) => a.push({ icon: "receipt", t: "Tagihan terlambat: " + b.name, s: `${rp(b.amount)} · jatuh tempo ${fmt(b.dueDate)}`, go: "commitments" }));
    data.bills.filter((b) => !b.paid && b.dueDate >= today && diffDays(b.dueDate, today) <= 7).forEach((b) => a.push({ icon: "receipt", t: "Tagihan segera: " + b.name, s: `${rp(b.amount)} · ${fmt(b.dueDate)}`, go: "commitments" }));
    return a;
  }, [data.tasks, data.bills, today, fmt]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return null;
    const m = (x: string) => x.toLowerCase().includes(s);
    const r: { go: string; icon: IconName; kind: string; text: string }[] = [];
    data.tasks.forEach((t) => m(t.title) && r.push({ go: "activities", icon: "tasks", kind: "Tugas", text: t.title }));
    data.transactions.forEach((t) => (m(t.note) || m(t.category)) && r.push({ go: "finance", icon: "wallet", kind: "Transaksi", text: `${t.note} · ${t.kind === "transfer" ? "Transfer" : t.category}` }));
    data.journal.forEach((j) => (m(j.title) || m(j.text)) && r.push({ go: "journal", icon: "book", kind: "Jurnal", text: j.title }));
    data.goals.forEach((g) => m(g.name) && r.push({ go: "goals", icon: "target", kind: "Tujuan", text: g.name }));
    data.habits.forEach((h) => m(h.name) && r.push({ go: "habits", icon: "flame", kind: "Habit", text: h.name }));
    data.notes.forEach((n) => (m(n.title) || m(n.text)) && r.push({ go: "knowledge", icon: "bookopen", kind: "Catatan", text: n.title }));
    data.bills.forEach((b) => m(b.name) && r.push({ go: "commitments", icon: "receipt", kind: "Tagihan", text: b.name }));
    return r.slice(0, 8);
  }, [q, data]);

  // Tutup popover/hasil saat klik di luar atau tekan Escape; Ctrl/⌘+K fokus ke pencarian.
  useEffect(() => {
    function down(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current && !wrapRef.current.contains(t)) { setPop(null); setQ(""); }
    }
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === "Escape" && !document.querySelector("[role=dialog][aria-modal=true]")) { setPop(null); setQ(""); }
    }
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, []);
  useEffect(() => { setPop(null); setQ(""); }, [path]);

  const go = (s: string) => { setPop(null); setQ(""); router.push(`/${s}`); };
  const togglePop = (p: Exclude<Pop, null>) => setPop((x) => (x === p ? null : p));

  function aiDialog() {
    dlg.open({
      title: "Asisten AI", nofoot: true,
      render: (f) => (
        <>
          <div className="al inf"><Icon name="lock" size={16} /><div><b>Nonaktif (Fase 3, opsional).</b> Tidak ada data yang dikirim ke layanan mana pun.</div></div>
          <p style={{ color: "#d9d1e4" }}>Bila diaktifkan, AI hanya membaca kategori data yang Anda izinkan, menyebut periode dan sumber setiap insight, dan tidak mengubah data tanpa konfirmasi Anda.</p>
          <div className="df" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={f.close}>Tutup</button>
            <button type="button" className="btn pri" onClick={() => { f.close(); router.push("/settings?tab=priv"); }}>Atur izin di Settings</button>
          </div>
        </>
      ),
    });
  }

  function logout() {
    endDemoSession();
    window.location.assign("/login?keluar=1");
  }

  const quick = (fn: () => void) => () => { setPop(null); fn(); };

  return (
    <header className="top" ref={wrapRef}>
      <div>
        {slug === "overview" ? (
          <>
            <h1 className="hi">Halo, <span>Owner</span></h1>
            <div className="dt">{DAY_NAMES[dayOfWeek(today)]}, {fmt(today)}</div>
          </>
        ) : (
          <>
            <h1>{cur.label}</h1>
            <div className="dt">{cur.desc}{cur.phase2 ? " · Fase 2" : ""}</div>
          </>
        )}
      </div>
      <div className="spill" role="search">
        <Icon name="search" size={18} className="mu" />
        <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari tugas, transaksi, jurnal…" aria-label="Pencarian global" autoComplete="off" />
        <kbd>Ctrl K</kbd>
        {results && (
          <div className="pop" role="listbox" aria-label="Hasil pencarian">
            <h3>{results.length ? "HASIL" : "TIDAK ADA HASIL"}</h3>
            {results.length
              ? results.map((x, i) => (
                  <button key={i} type="button" className="it" onClick={() => go(x.go)}>
                    <Icon name={x.icon} size={16} /><span><small>{x.kind}</small>{x.text}</span>
                  </button>
                ))
              : <div className="empty" style={{ padding: 10 }}>Tidak ada yang cocok dengan &quot;{q}&quot;.</div>}
          </div>
        )}
      </div>
      <div className="tools">
        <button type="button" className="btn pri" aria-label="Catat cepat" aria-haspopup="true" aria-expanded={pop === "qc"} onClick={() => togglePop("qc")}>
          <Icon name="plus" size={16} /><span className="lb">Catat cepat</span>
        </button>
        <button type="button" className="ib" aria-label="Asisten AI" onClick={aiDialog}><Icon name="spark" size={18} /></button>
        <button type="button" className="ib" aria-label={`Notifikasi, ${notifs.length} baru`} aria-haspopup="true" aria-expanded={pop === "bell"} onClick={() => togglePop("bell")}>
          <Icon name="bell" size={18} />{notifs.length > 0 && <span className="dot">{notifs.length}</span>}
        </button>
        <button type="button" className="avatar" aria-label="Menu akun" aria-haspopup="true" aria-expanded={pop === "user"} onClick={() => togglePop("user")}>O</button>
        {pop === "qc" && (
          <div className="pop" role="menu">
            <h3>CATAT CEPAT</h3>
            <button type="button" role="menuitem" className="it" onClick={quick(() => txDialog(undefined, "expense"))}><Icon name="wallet" size={16} /><span>Pengeluaran<small>Nominal, akun, kategori</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => txDialog(undefined, "income"))}><Icon name="trend" size={16} /><span>Pemasukan<small>Gaji, freelance, lainnya</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => taskDialog())}><Icon name="tasks" size={16} /><span>Tugas<small>Judul, prioritas, deadline</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => journalDialog())}><Icon name="book" size={16} /><span>Entri jurnal<small>Mood dan tag opsional</small></span></button>
          </div>
        )}
        {pop === "bell" && (
          <div className="pop" role="dialog" aria-label="Notifikasi">
            <h3>PENGINGAT ({notifs.length})</h3>
            {notifs.length
              ? notifs.map((x, i) => (
                  <button key={i} type="button" className="it" onClick={() => go(x.go)}><Icon name={x.icon} size={16} /><span>{x.t}<small>{x.s}</small></span></button>
                ))
              : <div className="empty">Tidak ada pengingat.</div>}
          </div>
        )}
        {pop === "user" && (
          <div className="pop" role="menu">
            <h3>AKUN PEMILIK</h3>
            <button type="button" role="menuitem" className="it" onClick={() => go("settings")}><Icon name="sliders" size={16} /><span>Pengaturan<small>Preferensi, backup, ekspor</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={logout}><Icon name="out" size={16} /><span>Keluar<small>Mengakhiri sesi di perangkat ini</small></span></button>
          </div>
        )}
      </div>
    </header>
  );
}
