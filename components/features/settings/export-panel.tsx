"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { createCaller } from "@/lib/adapters/http/call";
import { isValidDate } from "@/lib/domain/time";
import type { ExportFormat, ExportScope } from "@/lib/export/build";
import { lastExportStatus, readLastExport, recordExport } from "@/lib/export/last-export";
import { userMessage } from "@/lib/repositories/errors";

type ScopeKey = "all" | "finance" | "range";
const SCOPES: { key: ScopeKey; label: string; hint: string }[] = [
  { key: "all", label: "All data", hint: "Every connected module: finance, tasks, inbox, agenda (about the last 2 years and next year), habits, goals, journal, assets, health." },
  { key: "finance", label: "Finance only", hint: "Transactions (full history), accounts, categories, budgets, bills." },
  { key: "range", label: "Transactions by date range", hint: "Only transactions between two dates." },
];

function download(name: string, mime: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ExportPanel({ connected }: { connected: boolean }) {
  const [scope, setScope] = useState<ScopeKey>("all");
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [lastAt, setLastAt] = useState<Date | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => { setLastAt(readLastExport(window.localStorage)); }, []);

  const dateErr = scope !== "range" ? "" :
    (from && !isValidDate(from)) || (to && !isValidDate(to)) ? "Enter valid dates." :
    from && to && from > to ? "The end date must not be before the start date." : "";

  async function run() {
    setError(""); setDone(""); setProgress("Starting…");
    const ac = new AbortController(); ctl.current = ac; setBusy(true);
    try {
      // Dimuat malas: kode ekspor tidak ikut bundel halaman biasa.
      const [{ collectExport }, { buildExportFile }, { ExportCancelled }] = await Promise.all([
        import("@/lib/export/collect"), import("@/lib/export/build"), import("@/lib/export/paginate"),
      ]);
      const sc: ExportScope = scope === "range" ? { kind: "range", from: from || undefined, to: to || undefined } : { kind: scope };
      const { call } = createCaller();
      try {
        const data = await collectExport(sc, <T,>(p: string) => call<T>("GET", p), {
          signal: ac.signal,
          onProgress: (p) => setProgress(p.pages ? `${p.step}: page ${p.pages}, ${p.rows?.toLocaleString("en-US")} transactions so far…` : `${p.step}…`),
        });
        setProgress("Building the file…");
        const file = buildExportFile(data, sc, format, new Date());
        download(file.filename, file.mime, file.bytes);
        const when = new Date(); recordExport(window.localStorage, when); setLastAt(when);
        setDone(`Downloaded ${file.filename} (${data.transactions.length.toLocaleString("en-US")} transactions, ${(file.bytes.length / 1024).toFixed(0)} KB). Check that it opens and the counts look right.`);
      } catch (e) {
        if (e instanceof ExportCancelled) setError("Export cancelled. Nothing was downloaded.");
        else throw e;
      }
    } catch (e) {
      setError(e instanceof Error && e.name === "ExportError" ? e.message : userMessage(e));
    } finally { setBusy(false); setProgress(""); ctl.current = null; }
  }

  return (
    <Widget title="Export data" sub="Manual backup to Excel or CSV">
      <Alert kind="inf" icon="alert" role="note">
        <div><b>These files contain your private financial data.</b> They are created in this browser and saved on this device only. Nothing is uploaded and no one else receives them. Store them somewhere safe and delete copies you no longer need.</div>
      </Alert>
      {(() => {
        const st = lastExportStatus(lastAt, new Date());
        const text = st.state === "never" ? "Last export: never on this device. Export now to keep your own copy." :
          `Last export: ${st.at!.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} (${st.days === 0 ? "today" : `${st.days} day${st.days === 1 ? "" : "s"} ago`})${st.state === "stale" ? ". It is more than 7 days old; export again." : "."}`;
        return <Alert kind={st.state === "fresh" ? "ok" : "wn"} icon={st.state === "fresh" ? "check" : "alert"} role="status" style={{ marginTop: 10 }}><div>{text} <span className="hint">Remembered on this device only. The automatic weekly backup is configured outside the app.</span></div></Alert>;
      })()}
      {!connected ? (
        <p className="sub" style={{ marginTop: 10 }}>Export is available when connected to the database. This session shows sample data only, so there is nothing real to export.</p>
      ) : (
        <>
          <fieldset className="fld" style={{ border: 0, padding: 0, marginTop: 10 }} disabled={busy}>
            <legend style={{ fontWeight: 600, marginBottom: 6 }}>What to export</legend>
            {SCOPES.map((s) => (
              <label key={s.key} style={{ display: "block", marginBottom: 6 }}>
                <input type="radio" name="export-scope" checked={scope === s.key} onChange={() => setScope(s.key)} /> <b>{s.label}</b>
                <div className="hint" style={{ marginLeft: 22 }}>{s.hint}</div>
              </label>
            ))}
          </fieldset>
          {scope === "range" && (
            <div className="fld" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label>From <input className="in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy} /></label>
              <label>To <input className="in" type="date" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy} /></label>
              <div className="hint" style={{ flexBasis: "100%" }}>Leave a date empty for no limit on that side.</div>
              {dateErr && <div className="hint" role="alert" style={{ color: "var(--er)" }}>{dateErr}</div>}
            </div>
          )}
          <div className="fld"><label htmlFor="exp_fmt">Format</label>
            <select id="exp_fmt" className="in" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)} disabled={busy}>
              <option value="xlsx">Excel workbook (.xlsx): one sheet per dataset + Summary</option>
              <option value="csv">{scope === "range" ? "CSV (.csv): transactions" : "CSV: one file per dataset, in a .zip"}</option>
            </select>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button type="button" className="btn pri" onClick={run} disabled={busy || !!dateErr}><Icon name="dl" size={15} /> {busy ? "Exporting…" : "Download export"}</button>
            {busy && <button type="button" className="btn" onClick={() => ctl.current?.abort()}>Cancel</button>}
          </div>
          {busy && <p className="sub" role="status" aria-live="polite" style={{ marginTop: 8 }}>{progress}</p>}
          {error && <Alert kind="er" role="alert" style={{ marginTop: 10 }}><div><b>Export failed.</b> {error}</div></Alert>}
          {done && <Alert kind="ok" icon="check" role="status" style={{ marginTop: 10 }}><div>{done}</div></Alert>}
          <p className="sub" style={{ marginTop: 10 }}>Large histories load in pages of 500 transactions, one at a time, so a full export can take a little while. Not exported: Knowledge and Growth (not connected to the database yet).</p>
        </>
      )}
    </Widget>
  );
}
