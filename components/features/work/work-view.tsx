"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Empty } from "@/components/ui/blocks";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { diffDays, formatDate } from "@/lib/domain";
import { safeNotionUrl, type StatusGroup, type WorkTask } from "@/lib/notion/work";
import { useWorkTasks } from "./use-work";

function NotConfigured() {
  return (
    <Alert kind="inf" icon="info" role="status">
      <b>Notion is not connected yet.</b> Add the <code>NOTION_API_KEY</code> and <code>NOTION_DATABASE_ID</code> secrets in Cloudflare, share your work database with a read-only Notion integration, then reload. Steps are in <code>docs/NOTION-WORK.md</code>.
    </Alert>
  );
}

function DueChip({ t, today, fmtKey }: { t: WorkTask; today: string; fmtKey: Parameters<typeof formatDate>[1] }) {
  if (!t.due) return <span className="chip"><Icon name="cal" size={11} /> No due date</span>;
  const n = diffDays(t.due, today);
  if (t.statusGroup !== "done" && n < 0) return <Badge kind="er" icon="alert">{-n} {-n === 1 ? "day" : "days"} overdue</Badge>;
  const label = t.statusGroup === "done" ? formatDate(t.due, fmtKey) : n === 0 ? "Today" : n === 1 ? "Tomorrow" : formatDate(t.due, fmtKey);
  return <span className="chip"><Icon name="cal" size={11} /> {label}</span>;
}

function OpenLink({ url, title }: { url: string; title: string }) {
  const safe = safeNotionUrl(url);   // pertahanan berlapis: server sudah memvalidasi
  if (!safe) return null;
  return <a className="ibtn" href={safe} target="_blank" rel="noopener noreferrer" aria-label={`Open in Notion: ${title}`} title="Open in Notion"><Icon name="ext" size={16} /></a>;
}

function Row({ t, today, fmtKey }: { t: WorkTask; today: string; fmtKey: Parameters<typeof formatDate>[1] }) {
  return (
    <div className={`li ${t.statusGroup === "done" ? "done" : ""}`} style={{ flexWrap: "wrap" }}>
      <div className="grow" style={{ minWidth: 180 }}>
        <div className="t">{t.title}</div>
        <div className="s" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 3 }}>
          <DueChip t={t} today={today} fmtKey={fmtKey} />
          <span className="chip">{t.status}</span>
          {t.priority && <span className="chip"><Icon name="up" size={11} /> {t.priority}</span>}
        </div>
      </div>
      <OpenLink url={t.url} title={t.title} />
    </div>
  );
}

const GROUPS: { key: StatusGroup; label: string }[] = [{ key: "todo", label: "To do" }, { key: "doing", label: "In progress" }, { key: "done", label: "Done" }];

export function WorkTab() {
  const { today, mode, data } = useApp();
  const fmtKey = data.workspace.prefs.dateFormat;
  const live = mode === "supabase";
  const w = useWorkTasks(live, true);
  const [showDone, setShowDone] = useState(false);
  const time = w.fetchedAt ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" }).format(new Date(w.fetchedAt)) : null;

  return (
    <>
      <div className="fbar" style={{ alignItems: "center", justifyContent: "space-between" }}>
        <span className="sub">Read-only view of your Notion work list. Nothing here is saved in LIFLOO and changes are made in Notion.{time && <> Last refreshed {time} WIB.</>}</span>
        <button type="button" className="btn sm" onClick={() => void w.refresh()} disabled={!live || w.status === "loading"}><Icon name="reset" size={14} /> {w.status === "loading" ? "Refreshing…" : "Refresh"}</button>
      </div>
      {!live && <Empty>The Work list is available once LIFLOO runs on your own data.</Empty>}
      {live && w.status === "not_configured" && <NotConfigured />}
      {live && w.status === "error" && <Alert role="alert" icon="alert">{w.message}</Alert>}
      {live && w.status === "loading" && !w.tasks.length && <Empty>Loading work tasks…</Empty>}
      {live && w.status === "ready" && w.truncated && <Alert kind="wn" icon="info" role="status">Only the 300 most recently edited items are shown.</Alert>}
      {live && w.status === "ready" && !w.tasks.length && <Empty>No work tasks found.</Empty>}
      {live && w.tasks.length > 0 && GROUPS.map((g) => {
        const items = w.tasks.filter((t) => t.statusGroup === g.key);
        const done = g.key === "done";
        return (
          <section className="w" key={g.key} aria-label={`${g.label} work tasks`}>
            <div className="wh" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>{g.label} ({items.length})</h3>
              {done && <button type="button" className="btn sm" aria-expanded={showDone} onClick={() => setShowDone((x) => !x)}>{showDone ? "Hide" : "Show"}</button>}
            </div>
            {(!done || showDone) && (
              <div className="list">
                {items.map((t) => <Row key={t.id} t={t} today={today} fmtKey={fmtKey} />)}
                {!items.length && <Empty>Nothing here.</Empty>}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

/** Overview: 5 item terbuka terdekat. Dimuat lambat di klien; galat/tidak dikonfigurasi tidak pernah merusak halaman. */
export function WorkWidget() {
  const { today, mode, data } = useApp();
  const fmtKey = data.workspace.prefs.dateFormat;
  const w = useWorkTasks(mode === "supabase", false);
  const open = w.tasks.filter((t) => t.statusGroup !== "done").slice(0, 5);
  return (
    <>
      {mode !== "supabase" && <Empty>Work list needs your own data mode.</Empty>}
      {w.status === "loading" && !w.tasks.length && <Empty>Loading…</Empty>}
      {w.status === "not_configured" && <Empty>Notion is not connected. See <code>docs/NOTION-WORK.md</code>.</Empty>}
      {w.status === "error" && <Empty>Work list unavailable right now.</Empty>}
      {w.status === "ready" && !open.length && <Empty>No open work items.</Empty>}
      {open.length > 0 && <div className="list">{open.map((t) => <Row key={t.id} t={t} today={today} fmtKey={fmtKey} />)}</div>}
      <Link prefetch={false} href="/activities?tab=work" className="btn sm" style={{ marginTop: 8, alignSelf: "flex-start" }}>View all work <Icon name="chr" size={14} /></Link>
    </>
  );
}
