"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useFinanceDialogs } from "@/components/features/finance/dialogs";
import { useTaskDialogs } from "@/components/features/activities/dialogs";
import { useJournalDialogs } from "@/components/features/journal/dialogs";
import { deriveReminders, DAY_NAMES, dayOfWeek, dueLabel, rp } from "@/lib/domain";
import { signOutAndRedirect } from "@/lib/auth/client";
import { AiPanel } from "@/components/features/ai/ai-panel";
import { NAV } from "./nav";

type Pop = null | "qc" | "bell" | "user";

export function Header() {
  const { data, today, fmt, showcase } = useApp();
  const path = usePathname();
  const router = useRouter();
  const dlg = useDialog();
  const { txDialog } = useFinanceDialogs();
  const { taskDialog } = useTaskDialogs();
  const { journalDialog } = useJournalDialogs();
  const [pop, setPop] = useState<Pop>(null);
  const [q, setQ] = useState("");
  // Ponsel: kolom cari disembunyikan di balik tombol (CSS), desktop selalu tampil.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLElement>(null);

  const displayName = data.workspace.profile?.displayName?.trim() || "Owner";
  const slug = path.split("/")[1] ?? "overview";
  const cur = NAV.find((n) => n.slug === slug) ?? NAV[0];

  // Pengingat NYATA: tugas telat/jatuh tempo hari ini + tagihan belum dibayar (telat, hari ini, <= 7 hari). Tanpa contoh.
  const notifs = useMemo(() => deriveReminders(data.tasks, data.bills, today).map((r) => (r.kind === "task"
    ? { key: r.key, icon: "alert" as IconName, t: (r.state === "overdue" ? "Overdue task: " : "Task due today: ") + r.title, s: dueLabel(r.dueDate, false, today), go: "activities" }
    : { key: r.key, icon: "receipt" as IconName, t: (r.state === "overdue" ? "Overdue bill: " : r.state === "today" ? "Bill due today: " : "Bill due soon: ") + r.title, s: `${rp(r.amount ?? 0)} · ${r.state === "overdue" ? "due " : ""}${fmt(r.dueDate)}`, go: "commitments" })),
  [data.tasks, data.bills, today, fmt]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return null;
    const m = (x: string) => x.toLowerCase().includes(s);
    const r: { go: string; icon: IconName; kind: string; text: string }[] = [];
    data.tasks.forEach((t) => m(t.title) && r.push({ go: "activities", icon: "tasks", kind: "Task", text: t.title }));
    data.transactions.forEach((t) => (m(t.note) || m(t.category)) && r.push({ go: "finance", icon: "wallet", kind: "Transaction", text: `${t.note} · ${t.kind === "transfer" ? "Transfer" : t.category}` }));
    data.journal.forEach((j) => (m(j.title) || m(j.text)) && r.push({ go: "journal", icon: "book", kind: "Journal", text: j.title }));
    data.goals.forEach((g) => m(g.name) && r.push({ go: "goals", icon: "target", kind: "Goal", text: g.name }));
    data.habits.forEach((h) => m(h.name) && r.push({ go: "habits", icon: "flame", kind: "Habit", text: h.name }));
    data.notes.forEach((n) => (m(n.title) || m(n.text)) && r.push({ go: "knowledge", icon: "bookopen", kind: "Note", text: n.title }));
    data.bills.forEach((b) => m(b.name) && r.push({ go: "commitments", icon: "receipt", kind: "Bill", text: b.name }));
    return r.slice(0, 8);
  }, [q, data]);

  // Tutup popover/hasil saat klik di luar atau tekan Escape; Ctrl/⌘+K fokus ke pencarian.
  useEffect(() => {
    function down(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current && !wrapRef.current.contains(t)) { setPop(null); setQ(""); setSearchOpen(false); }
    }
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); searchRef.current?.focus(); return; }
      if (e.key === "Escape" && !document.querySelector("[role=dialog][aria-modal=true]")) { setPop(null); setQ(""); setSearchOpen(false); }
    }
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, []);
  useEffect(() => { setPop(null); setQ(""); setSearchOpen(false); }, [path]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  const go = (s: string) => { setPop(null); setQ(""); setSearchOpen(false); router.push(`/${s}`); };
  const togglePop = (p: Exclude<Pop, null>) => setPop((x) => (x === p ? null : p));

  function aiDialog() {
    dlg.open({
      title: "Finance Assistant", nofoot: true,
      render: (f) => <AiPanel onClose={f.close} />,
    });
  }

  function logout() {
    if (showcase) { window.location.assign(`/login?next=${encodeURIComponent(path)}`); return; }
    void signOutAndRedirect();
  }

  const quick = (fn: () => void) => () => { setPop(null); fn(); };

  return (
    <header className="top" ref={wrapRef}>
      <div>
        {slug === "overview" ? (
          <>
            <h1 className="hi">Hello, <span>{displayName}</span></h1>
            <div className="dt">{DAY_NAMES[dayOfWeek(today)]}, {fmt(today)}</div>
          </>
        ) : (
          <>
            <h1>{cur.label}</h1>
            <div className="dt">{cur.desc}{cur.phase2 ? " · Phase 2" : ""}</div>
          </>
        )}
      </div>
      <div className={`spill ${searchOpen ? "open" : ""}`} id="gsearch" role="search">
        <Icon name="search" size={18} className="mu" />
        <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks, transactions, journal…" aria-label="Global search" autoComplete="off" />
        <kbd>Ctrl K</kbd>
        {results && (
          <div className="pop" role="listbox" aria-label="Search results">
            <h3>{results.length ? "RESULTS" : "NO RESULTS"}</h3>
            {results.length
              ? results.map((x, i) => (
                  <button key={i} type="button" className="it" onClick={() => go(x.go)}>
                    <Icon name={x.icon} size={16} /><span><small>{x.kind}</small>{x.text}</span>
                  </button>
                ))
              : <div className="empty" style={{ padding: 10 }}>Nothing matches &quot;{q}&quot;.</div>}
          </div>
        )}
      </div>
      <div className="tools">
        <button type="button" className="btn pri" aria-label="Quick add" aria-haspopup="true" aria-expanded={pop === "qc"} onClick={() => togglePop("qc")}>
          <Icon name="plus" size={16} /><span className="lb">Quick add</span>
        </button>
        <button type="button" className="ib sbtn" aria-label="Search" aria-expanded={searchOpen} aria-controls="gsearch" onClick={() => { setPop(null); setSearchOpen((x) => !x); }}><Icon name="search" size={18} /></button>
        <button type="button" className="ib aib" aria-label="Finance Assistant" onClick={aiDialog}><Icon name="spark" size={18} /></button>
        <button type="button" className="ib" aria-label={notifs.length ? `Notifications, ${notifs.length} new` : "Notifications"} aria-haspopup="true" aria-expanded={pop === "bell"} onClick={() => togglePop("bell")}>
          <Icon name="bell" size={18} />{notifs.length > 0 && <span className="dot">{notifs.length}</span>}
        </button>
        <button type="button" className="avatar" aria-label="Account menu" aria-haspopup="true" aria-expanded={pop === "user"} onClick={() => togglePop("user")}>{displayName.charAt(0).toUpperCase()}</button>
        {slug !== "overview" && <Link prefetch={false} href="/overview" className="ib close" aria-label={`Close ${cur.label} and go to Overview`}><Icon name="x" size={18} /></Link>}
        {pop === "qc" && (
          <div className="pop" role="menu">
            <h3>QUICK ADD</h3>
            <button type="button" role="menuitem" className="it" onClick={quick(() => txDialog(undefined, "expense"))}><Icon name="wallet" size={16} /><span>Expense<small>Amount and account; category optional</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => txDialog(undefined, "income"))}><Icon name="trend" size={16} /><span>Income<small>Salary, freelance, other</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => taskDialog())}><Icon name="tasks" size={16} /><span>Task<small>Title, priority, deadline</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={quick(() => journalDialog())}><Icon name="book" size={16} /><span>Journal entry<small>Optional mood and tags</small></span></button>
          </div>
        )}
        {pop === "bell" && (
          <div className="pop" role="dialog" aria-label="Notifications">
            <h3>REMINDERS ({notifs.length})</h3>
            {notifs.length
              ? notifs.map((x, i) => (
                  <button key={i} type="button" className="it" onClick={() => go(x.go)}><Icon name={x.icon} size={16} /><span>{x.t}<small>{x.s}</small></span></button>
                ))
              : <div className="empty">No reminders.</div>}
          </div>
        )}
        {pop === "user" && (
          <div className="pop" role="menu">
            <h3>{displayName.toUpperCase()}</h3>
            <button type="button" role="menuitem" className="it ph-only" onClick={quick(aiDialog)}><Icon name="spark" size={16} /><span>Finance Assistant<small>Ask about your data</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={() => go("settings")}><Icon name="sliders" size={16} /><span>Settings<small>Preferences, thresholds, layout</small></span></button>
            <button type="button" role="menuitem" className="it" onClick={logout}><Icon name="out" size={16} />{showcase ? <span>Log in<small>For the owner</small></span> : <span>Sign out<small>Ends the session on this device</small></span>}</button>
          </div>
        )}
      </div>
    </header>
  );
}
