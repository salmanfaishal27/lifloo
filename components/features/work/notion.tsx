"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";

export type TaskState = "synced" | "stale" | "failed" | "pending";
export interface NotionStatus {
  configured: boolean; schemaOk?: boolean | null; missingProps?: string[]; problem?: string; lastSyncAt?: string | null; areas?: string[];
  tasks?: Record<string, TaskState>;
  diagnostics?: { key?: { present: boolean; length: number; looksLikeNotionToken: boolean }; database?: { present: boolean; normalizedOk: boolean } };
}
/** Satu baris fakta non-sensitif (panjang + boolean); tidak pernah karakter kunci. */
export function diagnosticsLine(d: NotionStatus["diagnostics"]): string | null {
  if (!d?.key?.present) return null;
  return `Key length ${d.key.length} · looks like a Notion token: ${d.key.looksLikeNotionToken ? "yes" : "no"}` + (d.database?.present ? ` · database id valid: ${d.database.normalizedOk ? "yes" : "no"}` : "");
}
interface SyncResult { taskId: string; status: "created" | "updated" | "unchanged" | "failed"; message?: string }

async function api<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const res = await fetch(`/api/v1${path}`, { method, credentials: "same-origin", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const p = await res.json().catch(() => null) as { data?: T; error?: { message?: string } } | null;
    if (res.ok && p?.data !== undefined) return { ok: true, data: p.data };
    return { ok: false, message: p?.error?.message ?? "The request failed." };
  } catch { return { ok: false, message: "Could not reach the server. Check your connection." }; }
}

/**
 * Status Notion dimuat SETELAH render (tidak di snapshot); galat tidak pernah merusak halaman.
 * `key` berubah saat daftar tugas berubah -> status dimuat ulang (auto-sync sudah terjadi di server).
 */
export function useNotion(enabled: boolean, key: string) {
  const [status, setStatus] = useState<NotionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!enabled) return;
    const my = ++seq.current;
    const r = await api<NotionStatus>("GET", "/work/notion/status");
    if (my !== seq.current) return;
    if (r.ok) setStatus(r.data); else setStatus({ configured: true, schemaOk: null, problem: r.message });
  }, [enabled]);
  useEffect(() => { const t = setTimeout(() => void load(), 400); return () => clearTimeout(t); }, [load, key]);
  const sync = useCallback(async (taskIds?: string[]) => {
    setBusy(true); setMessage("");
    const r = await api<{ results: SyncResult[]; remaining: number }>("POST", "/work/notion/sync", taskIds ? { taskIds } : {});
    if (!r.ok) setMessage(r.message);
    else {
      const n = (s: SyncResult["status"]) => r.data.results.filter((x) => x.status === s).length;
      const failed = r.data.results.find((x) => x.status === "failed");
      setMessage(failed ? `${n("failed")} failed: ${failed.message ?? "unknown error"}` : `Synced: ${n("created")} new, ${n("updated")} updated, ${n("unchanged")} unchanged.${r.data.remaining ? ` ${r.data.remaining} more waiting; press Sync again.` : ""}`);
    }
    await load(); setBusy(false);
  }, [load]);
  return { status, busy, message, sync };
}

export function NotionBar({ n, areas }: { n: ReturnType<typeof useNotion>; areas: string }) {
  const s = n.status;
  if (!s) return null;
  const when = s.lastSyncAt ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(s.lastSyncAt)) : null;
  const badge = !s.configured ? <Badge kind="mu">Notion: not configured</Badge>
    : s.schemaOk === false ? <Badge kind="wn" icon="alert">Notion: database setup problem</Badge>
    : s.schemaOk === null ? <Badge kind="er" icon="alert">Notion: unavailable</Badge>
    : <Badge kind="ok" icon="check">Notion: connected</Badge>;
  return (
    <section className="w" aria-label="Notion export" style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {badge}
        {s.configured && s.schemaOk && <span className="sub">{when ? `Last sync ${when} WIB` : "Not synced yet"}</span>}
        {s.configured && s.schemaOk && (
          <button type="button" className="btn sm keep" style={{ minHeight: 44 }} disabled={n.busy} onClick={() => void n.sync()}><Icon name="ul" size={14} /> {n.busy ? "Syncing…" : "Sync now"}</button>
        )}
      </div>
      <p className="sub" style={{ margin: "6px 0 0" }}>
        {!s.configured
          ? <>One-way export of your tasks to your own Notion database. Not connected: add the NOTION_API_KEY and NOTION_DATABASE_ID secrets (steps in docs/NOTION-WORK.md).</>
          : <>One-way export LIFLOO → Notion. Tasks in the area <b>{areas}</b> are sent automatically when you save them; use “Send to Notion” on any other task. Nothing is read back from Notion.</>}
      </p>
      {s.schemaOk === false && <p className="sub" role="alert" style={{ margin: "4px 0 0" }}>The Notion database is missing: {s.missingProps?.join(", ")}.</p>}
      {s.schemaOk === null && s.problem && <p className="sub" role="alert" style={{ margin: "4px 0 0" }}>{s.problem}</p>}
      {s.configured && s.schemaOk === null && diagnosticsLine(s.diagnostics) && <p className="sub" style={{ margin: "2px 0 0" }}>{diagnosticsLine(s.diagnostics)}</p>}
      {n.message && <p className="sub" role="status" style={{ margin: "4px 0 0" }}>{n.message}</p>}
    </section>
  );
}

/** Indikator + aksi per tugas. Hanya tampil bila Notion tersambung dan skema benar. */
export function NotionTaskControl({ n, taskId }: { n: ReturnType<typeof useNotion>; taskId: string }) {
  const s = n.status;
  if (!s?.configured || !s.schemaOk) return null;
  const st = s.tasks?.[taskId];
  const label = st === "synced" ? "Synced" : st === "stale" ? "Changed, not synced" : st === "failed" ? "Failed (retry)" : st === "pending" ? "Not synced" : null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {label && <span className="chip" title="Notion export status">{st === "synced" && <Icon name="check" size={11} />}{st === "failed" && <Icon name="alert" size={11} />} {label}</span>}
      {st !== "synced" && (
        <button type="button" className="btn sm" style={{ minHeight: 44 }} disabled={n.busy} onClick={() => void n.sync([taskId])}>
          {st === "failed" || st === "stale" ? "Retry" : "Send to Notion"}
        </button>
      )}
    </span>
  );
}
