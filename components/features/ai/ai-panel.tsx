"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers/app-provider";
import { Icon } from "@/components/ui/icon";
import { createCaller } from "@/lib/adapters/http/call";
import { AI_CONSENT_VERSION, aiConsented } from "@/lib/ai/consent";
import { userMessage } from "@/lib/repositories/errors";

type Status = { configured: boolean; enabled: boolean; model: string; limits: { perHour: number; perDay: number } };
type Scope = "with_notes" | "summary";
const EXAMPLES = ["How much did I spend on food last month?", "Which category grew the most compared with the previous month?", "Berapa total pemasukan dan pengeluaran saya bulan ini?"];

export const AI_DISCLOSURE = "Your questions and the finance data needed to answer are sent to Anthropic (Claude API) so it can write the answer. The assistant is read-only and nothing is stored on LIFLOO's side. Transaction notes are cleaned before sending. Anthropic handles API data under its own terms: see Anthropic's current API data-handling terms before you enable this.";

/** Panel Asisten AI (dibuka dari tombol header). Tanpa riwayat: jawaban hanya ada di layar ini. */
export function AiPanel({ onClose }: { onClose: () => void }) {
  const { data, repos, refresh, showcase } = useApp();
  const api = useMemo(() => createCaller(), []);
  const prefs = data.workspace.prefs;
  const [status, setStatus] = useState<Status | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("with_notes");
  const [answer, setAnswer] = useState<{ text: string; scope: Scope; truncated: boolean; cutOff: boolean } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => { if (showcase) return; api.call<Status>("GET", "/ai/status").then(setStatus, (e) => setLoadErr(userMessage(e))); }, [api, showcase, prefs.aiEnabled, prefs.aiScope.tx, prefs.aiConsent]);

  async function setEnabled(on: boolean) {
    setErr("");
    try {
      await repos.workspace.update({ prefs: { ...prefs, aiEnabled: on, aiScope: { ...prefs.aiScope, tx: on ? true : prefs.aiScope.tx }, ...(on ? { aiConsent: AI_CONSENT_VERSION } : {}) } });
      await refresh();
    } catch (e) { setErr(userMessage(e)); }
  }
  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true); setErr(""); setAnswer(null);
    try {
      const r = await api.call<{ answer: string; scope: Scope; truncated: boolean; dataTruncated: boolean }>("POST", "/ai/ask", { question, scope });
      setAnswer({ text: r.answer, scope: r.scope, truncated: r.dataTruncated, cutOff: r.truncated });
    } catch (e) { setErr(userMessage(e)); } finally { setBusy(false); }
  }

  if (showcase) return <div className="al inf" role="status"><Icon name="lock" size={16} /><div><b>Off in this demo.</b> In the real app the owner can ask questions about their finances here, answered by Claude. The demo sends nothing to any service.</div></div>;
  if (loadErr) return <div className="al" role="alert"><Icon name="alert" size={16} /><div>{loadErr}</div></div>;
  if (!status) return <p role="status" style={{ color: "#e4e2d8" }}>Loading…</p>;
  const on = aiConsented(prefs);
  const reconsent = prefs.aiEnabled && prefs.aiScope.tx && !on;

  if (!status.configured) {
    return (
      <>
        <div className="al wn" role="status"><Icon name="alert" size={16} /><div><b>AI is not set up yet.</b> The owner needs to add the <code>ANTHROPIC_API_KEY</code> secret to the Worker (see docs/AI-FINANCE.md). Nothing is sent anywhere until then.</div></div>
        <div className="df" style={{ marginTop: 12 }}><button type="button" className="btn" onClick={onClose}>Close</button></div>
      </>
    );
  }
  if (!on) {
    return (
      <>
        <div className="al inf"><Icon name="lock" size={16} /><div><b>Off.</b> No data is sent to any service.{reconsent ? " The AI provider changed, so please read the notice below and confirm again before anything is sent." : ""}</div></div>
        <p style={{ color: "#e4e2d8", margin: "10px 0" }}>{AI_DISCLOSURE}</p>
        <p style={{ color: "#e4e2d8", margin: "10px 0" }}>Cleaning removes long numbers, emails and phone numbers from transaction notes, and you can choose &quot;Summary only&quot; to leave notes out.</p>
        {err && <div className="al" role="alert"><Icon name="alert" size={16} /><div>{err}</div></div>}
        <div className="df" style={{ marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn pri" onClick={() => void setEnabled(true)}>I understand, enable AI Assistant</button>
        </div>
      </>
    );
  }
  return (
    <>
      <div role="group" aria-label="What is sent" style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        <button type="button" className={`btn sm ${scope === "with_notes" ? "pri" : ""}`} aria-pressed={scope === "with_notes"} onClick={() => setScope("with_notes")}>Notes are included</button>
        <button type="button" className={`btn sm ${scope === "summary" ? "pri" : ""}`} aria-pressed={scope === "summary"} onClick={() => setScope("summary")}>Summary only</button>
      </div>
      <div className="fld">
        <label htmlFor="ai_q">Ask about your finances</label>
        <textarea id="ai_q" className="in" maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How much did I spend on transport in November?" />
        <div className="hint">{q.length}/500 · {scope === "with_notes" ? "Cleaned transaction notes are sent with the question." : "Only totals and balances are sent."}</div>
      </div>
      <div className="chips" style={{ marginBottom: 10 }}>
        {EXAMPLES.map((x) => <button key={x} type="button" className="chip" disabled={busy} onClick={() => { setQ(x); void ask(x); }}>{x}</button>)}
      </div>
      <div className="df">
        <button type="button" className="btn" onClick={onClose}>Close</button>
        <button type="button" className="btn pri" disabled={busy || !q.trim()} onClick={() => void ask(q)}>{busy ? "Thinking…" : "Ask"}</button>
      </div>
      {err && <div className="al" role="alert" style={{ marginTop: 10 }}><Icon name="alert" size={16} /><div>{err}</div></div>}
      {answer && (
        <div style={{ marginTop: 12 }} role="status" aria-live="polite">
          {answer.cutOff && <div className="al wn" role="status"><Icon name="alert" size={16} /><div>The answer was cut off. Try again, or ask a shorter question.</div></div>}
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#f3eef9" }}>{answer.text}</p>
          <p className="hint" style={{ marginTop: 8 }}>Generated by Claude (Anthropic) from your data; may contain mistakes.{answer.truncated ? " Only the most relevant rows fit, so older data may be missing." : ""}</p>
        </div>
      )}
      <p className="hint" style={{ marginTop: 12 }}>{AI_DISCLOSURE} Nothing is saved on LIFLOO&apos;s side: no chat history.</p>
      <button type="button" className="btn sm dng" style={{ marginTop: 8 }} onClick={() => void setEnabled(false)}>Turn AI Assistant off</button>
    </>
  );
}
