"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { AiPanel } from "@/components/features/ai/ai-panel";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { createCaller } from "@/lib/adapters/http/call";
import { aiConsented } from "@/lib/ai/consent";
import { clearAnalysis, loadAnalysis, saveAnalysis, sectionTitle, splitReport, type CachedAnalysis } from "@/lib/ai/analysis-cache";
import { sampleReport } from "@/lib/showcase/sample-report";
import { userMessage } from "@/lib/repositories/errors";

type Status = { configured: boolean; enabled: boolean };
type Scope = CachedAnalysis["scope"];
type Period = CachedAnalysis["period"];
type Reply = CachedAnalysis & { dataTruncated?: boolean; remaining?: { hour: number; day: number } };

const ls = (): Storage | null => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };
const SCOPE_LABEL: Record<Scope, string> = { with_notes: "Notes included", summary: "Summary only" };
const PERIOD_LABEL: Record<Period, string> = { month: "This month vs last month", quarter: "Last 3 months vs the 3 before" };

/** Isi laporan (asli dan contoh demo). Selalu teks biasa berbahasa Indonesia. */
function ReportBody({ report }: { report: string }) {
  const parts = splitReport(report);
  return (
    <div lang="id">
      {parts.intro && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{parts.intro}</p>}
      {parts.sections.map((s) => (
        <section key={s.title} style={{ marginTop: 10 }}>
          <h4 style={{ margin: "0 0 2px", fontSize: 13 }}>{sectionTitle(s.title)}</h4>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#f3eef9", margin: 0 }}>{s.body || "-"}</p>
        </section>
      ))}
    </div>
  );
}

/** Kartu "AI analysis" (Finance › Summary). Hasil terakhir hanya di localStorage browser ini; tidak disimpan di server. */
export function AiAnalysisCard() {
  const { data, showcase, today } = useApp();
  const dlg = useDialog();
  const api = useMemo(() => createCaller(), []);
  const prefs = data.workspace.prefs;
  const [status, setStatus] = useState<Status | null>(null);
  const [statusErr, setStatusErr] = useState("");
  const [scope, setScope] = useState<Scope>("with_notes");
  const [period, setPeriod] = useState<Period>("month");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<Reply | null>(null);
  const [remaining, setRemaining] = useState<{ hour: number; day: number } | null>(null);

  useEffect(() => { if (!showcase) setResult(loadAnalysis(ls())); }, [showcase]);
  useEffect(() => { if (showcase) return; api.call<Status>("GET", "/ai/status").then((s) => { setStatus(s); setStatusErr(""); }, (e) => setStatusErr(userMessage(e))); }, [api, showcase, prefs.aiEnabled, prefs.aiScope.tx, prefs.aiConsent]);

  const on = aiConsented(prefs);
  const openPanel = () => dlg.open({ title: "Finance Assistant", nofoot: true, render: (f) => <AiPanel onClose={f.close} /> });

  async function analyze() {
    if (busy) return;
    if (!on) { openPanel(); return; }
    setBusy(true); setErr("");
    try {
      const r = await api.call<{ report: string; scope: Scope; period: Period; generatedAt: string; truncated: boolean; dataTruncated: boolean; remaining: { hour: number; day: number } }>("POST", "/ai/analyze", { scope, period });
      const rec: CachedAnalysis = { report: r.report, scope: r.scope, period: r.period, generatedAt: r.generatedAt, ...(r.truncated ? { truncated: true } : {}) };
      saveAnalysis(ls(), rec);
      setResult({ ...rec, dataTruncated: r.dataTruncated });
      setRemaining(r.remaining);
    } catch (e) { setErr(userMessage(e)); } finally { setBusy(false); }
  }
  function clear() { clearAnalysis(ls()); setResult(null); setRemaining(null); }

  const notConfigured = status && !status.configured;
  if (showcase) return (
    <div role="region" aria-label="Sample report">
      <Badge kind="in">Sample report</Badge>
      <p className="sub" style={{ margin: "8px 0" }}>An example written in advance, using this demo&apos;s figures. Reports are in Indonesian, the owner&apos;s language.</p>
      <ReportBody report={sampleReport(data, today)} />
    </div>
  );
  return (
    <div>
      <p className="sub" style={{ marginBottom: 8 }}>Get a short report on your finances: condition, what changed, risks and suggestions. Read-only: it cannot change anything. One analysis uses one of your requests (limits: 20 per hour, 100 per day).</p>
      {statusErr && <div className="al" role="alert"><Icon name="alert" size={16} /><div>{statusErr}</div></div>}
      {notConfigured && <div className="al wn" role="status"><Icon name="alert" size={16} /><div><b>Analysis is not set up yet.</b> The owner needs to add its service key (see the setup docs). Nothing is sent until then.</div></div>}
      {status && status.configured && !on && (
        <div className="al inf" role="status"><Icon name="lock" size={16} /><div><b>Analysis is off{prefs.aiEnabled && prefs.aiScope.tx ? " or its data-sharing terms changed" : ""}.</b> Nothing is sent. Press Analyze to read the notice and turn it on.</div></div>
      )}
      <div role="group" aria-label="What is sent" style={{ display: "flex", gap: 6, margin: "8px 0", flexWrap: "wrap" }}>
        <button type="button" className={`btn sm ${scope === "with_notes" ? "pri" : ""}`} aria-pressed={scope === "with_notes"} onClick={() => setScope("with_notes")}>Notes included</button>
        <button type="button" className={`btn sm ${scope === "summary" ? "pri" : ""}`} aria-pressed={scope === "summary"} onClick={() => setScope("summary")}>Summary only</button>
      </div>
      <div role="group" aria-label="Period" style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        <button type="button" className={`btn sm ${period === "month" ? "pri" : ""}`} aria-pressed={period === "month"} onClick={() => setPeriod("month")}>Month</button>
        <button type="button" className={`btn sm ${period === "quarter" ? "pri" : ""}`} aria-pressed={period === "quarter"} onClick={() => setPeriod("quarter")}>Quarter</button>
      </div>
      <p className="sub" style={{ marginBottom: 8 }}>{PERIOD_LABEL[period]}. {scope === "with_notes" ? "Cleaned notes of the 10 largest expenses are sent too." : "Only totals, balances, bills and debts are sent."}</p>
      <div className="df" style={{ flexWrap: "wrap" }}>
        <button type="button" className="btn pri" disabled={busy || !!notConfigured || !status} onClick={() => void analyze()}>
          {busy ? <><span className="spin" aria-hidden="true" /> Analyzing…</> : on ? (result?.truncated ? "Try again" : "Analyze") : "Turn on and analyze"}
        </button>
        {result && !busy && <button type="button" className="btn" onClick={clear}>Clear</button>}
      </div>
      {busy && <p role="status" className="sub" style={{ marginTop: 8 }}>Writing the report. This can take up to 30 seconds.</p>}
      {err && <div className="al" role="alert" style={{ marginTop: 10 }}><Icon name="alert" size={16} /><div>{err}</div></div>}
      {remaining && <p className="sub" style={{ marginTop: 8 }}>Remaining requests: {remaining.hour} this hour, {remaining.day} today.</p>}
      {result && !busy && (
        <div style={{ marginTop: 12 }} role="region" aria-label="Financial analysis report">
          {result.truncated && <div className="al wn" role="status" style={{ marginBottom: 8 }}><Icon name="alert" size={16} /><div>The report was cut off. Try again, or choose Summary only / Month.</div></div>}
          <ReportBody report={result.report} />
          <p className="sub" style={{ marginTop: 10 }}>{SCOPE_LABEL[result.scope]} · {PERIOD_LABEL[result.period]} · generated {new Date(result.generatedAt).toLocaleString()}{result.dataTruncated ? " · some older rows were not read" : ""}</p>
          <p className="sub" style={{ marginTop: 4 }}>Generated automatically from your data; may contain mistakes. Not financial advice.</p>
        </div>
      )}
      <p className="sub" style={{ marginTop: 10 }}>The last report is kept only in this browser (local storage) so you can read it again. Nothing is stored on LIFLOO&apos;s servers; use Clear to remove it.</p>
    </div>
  );
}
