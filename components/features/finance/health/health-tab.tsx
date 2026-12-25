"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Alert } from "@/components/ui/blocks";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { INDICATOR_NAMES, IndicatorCards, indicatorValue } from "./indicator-cards";
import { OverallBadge, PRIORITY_UI, SourceChips, STATUS_UI, TARGET_ROUTES, plural, rangeLabel } from "./shared";
import type { FinancialHealthView } from "./use-financial-health";
import {
  clamp, shortDate, snoozeOptions, type HealthReport, type Suggestion, type SuggestionTarget,
} from "@/lib/domain";

const SHOW_DEFAULT = 4;

function sourceChips(report: HealthReport, since?: string) {
  const k = report.counts;
  // Snapshot berjendela: hitungan transaksi hanya mencakup jendela (angka status tidak terpengaruh; lihat PERF-REPORT).
  return <SourceChips items={[["receipt", plural(k.transactions, "transaction") + (since ? ` since ${since}` : "")], ["target", plural(k.budgets, "budget")], ["clock", `${k.bills} unpaid ${k.bills === 1 ? "bill" : "bills"}`], ["target", plural(k.goals, "savings goal")]]} />;
}

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "start" });
  el.focus({ preventScroll: true });
}

function Hero({ report }: { report: HealthReport }) {
  const { data, fmt: fmtDate } = useApp();
  const since = data.history?.truncated ? fmtDate(data.history.windowStart) : undefined;
  const { overall: o, thresholds: c, period: p, indicators: ind } = report;
  const P30 = rangeLabel(p.rollingStart, p.today);
  const MTD = rangeLabel(p.monthStart, p.today);
  let headline: string, lead: string;
  let body: React.ReactNode = null;
  if (o.key === "no-data") {
    const have = Math.min(report.historyDays, c.minDays);
    const hasIncome = report.dataState !== "no-income";
    const hasEm = !(ind.emergency.status === "no-data" && /^No account/.test(ind.emergency.reason));
    const hasBud = ind.budget.status !== "no-data";
    headline = "Too early to give a status";
    lead = `${o.reason}. A status needs ${c.minDays} days of records and at least one income.`;
    const step = (ok: boolean, text: React.ReactNode) => <li><Icon name={ok ? "check" : "plus"} size={16} /><span>{text}</span></li>;
    body = (
      <>
        <div style={{ marginTop: 12 }}>
          <div className="met"><span>Days with records</span><b>{have} of {c.minDays}</b></div>
          <div className="bar" role="progressbar" aria-label="Days of data" aria-valuenow={have} aria-valuemin={0} aria-valuemax={c.minDays}><i style={{ width: `${clamp((have / c.minDays) * 100, 0, 100)}%` }} /></div>
        </div>
        <h3 className="sh">What to record</h3>
        <ul className="steps">
          {step(hasIncome, hasIncome ? "Income recorded" : <><b>Record your income</b> (salary, freelance) when you receive it</>)}
          {step(report.historyDays >= c.minDays, report.historyDays >= c.minDays ? "Daily records in place" : <><b>Record expenses daily</b>: {c.minDays - report.historyDays} more day(s) needed</>)}
          {step(hasEm, hasEm ? "Emergency fund account marked" : <><b>Mark your emergency-fund account</b> in Accounts</>)}
          {step(hasBud, hasBud ? "Budgets set" : <><b>Set budgets</b> for main categories</>)}
        </ul>
        <p className="sub" style={{ marginTop: 10 }}>Indicators that do not need history (budgets and bills vs cash) are still shown below.</p>
      </>
    );
  } else {
    const flagged = o.flagged;
    headline = o.key === "healthy" ? "Your finances look healthy" : o.key === "attention" ? `${flagged.length} of ${o.scored.length} indicators need attention` : "Act on these first";
    lead = o.key === "risk" ? `At least one critical rule is triggered: ${o.critical.map((x) => x.text.toLowerCase()).join("; ")}.`
      : o.key === "attention" ? "No critical rule is triggered, but some indicators are outside your thresholds." : "No indicator is outside your thresholds.";
    body = flagged.length ? (
      <>
        <h3 className="sh">Why this status</h3>
        <ul className="why">
          {flagged.map((k) => {
            const st = ind[k].status;
            const crit = o.critical.some((y) => y.key === k);
            return (
              <li key={k}>
                <a href={`#ind-${k}`} onClick={(e) => { e.preventDefault(); jump(`ind-${k}`); }}>
                  <Icon name={STATUS_UI[st].icon} size={16} />
                  <span>{INDICATOR_NAMES[k]}{crit && <> <span className="sub">(critical)</span></>}</span>
                  <span className="v">{indicatorValue(report, k)} · {STATUS_UI[st].label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </>
    ) : <p className="sub" style={{ marginTop: 12 }}>Every scored indicator is inside your thresholds.</p>;
  }
  return (
    <section className="w" aria-labelledby="hero-h">
      <div className="wh"><div><h2 id="hero-h">Financial health</h2><p>{MTD} month to date · rolling window {P30}</p></div></div>
      <div><OverallBadge k={o.key} label={o.label} large /></div>
      <p className="big">{headline}</p>
      <p className="sub" style={{ fontSize: 13 }}>{lead}</p>
      {body}
      {sourceChips(report, since)}
    </section>
  );
}

function Ladder({ report }: { report: HealthReport }) {
  const { overall: o, thresholds: c } = report;
  const ready = o.key !== "no-data";
  const hit = (k: string) => ready && o.key === k;
  return (
    <section className="w" aria-labelledby="lad-h">
      <div className="wh"><div><h2 id="lad-h">How the label is decided</h2><p>Plain rules, no hidden score. Checked top to bottom.</p></div></div>
      <ol className="ladder">
        <li className={hit("risk") ? "hit" : ""}>
          <b><Icon name="stop" size={16} />At risk{hit("risk") && <Badge kind="ac">Matched</Badge>}</b>
          Any one of: spendable cash is below bills due in {c.billDays} days; savings rate is below {c.saveRisk}%; month-to-date spending is above total budget.
          {hit("risk") && <div className="sub" style={{ marginTop: 4 }}>Triggered: {o.critical.map((x) => x.text).join("; ")}.</div>}
        </li>
        <li className={hit("attention") ? "hit" : ""}>
          <b><Icon name="alert" size={16} />Needs attention{hit("attention") && <Badge kind="ac">Matched</Badge>}</b>
          Otherwise, if any scored indicator is outside its threshold.
          {hit("attention") && <div className="sub" style={{ marginTop: 4 }}>{o.flagged.length} indicator(s) outside threshold.</div>}
        </li>
        <li className={hit("healthy") ? "hit" : ""}>
          <b><Icon name="shield" size={16} />Healthy{hit("healthy") && <Badge kind="ac">Matched</Badge>}</b>
          Every scored indicator is within its threshold.
        </li>
      </ol>
      <p className="sub" style={{ marginTop: 10 }}>
        {ready ? "Seven indicators are scored. The spending trend is shown for information and never changes the label." : "With too little data, no label is given. Nothing is guessed."}{" "}
        Thresholds are common rules of thumb, not standards, and you can change them in <Link prefetch={false} href="/settings?tab=health">Settings</Link>.
      </p>
    </section>
  );
}

function SuggestionCard({ s, view, snoozing, setSnoozing, onNavigate }: {
  s: Suggestion; view: FinancialHealthView; snoozing: boolean; setSnoozing: (k: string | null) => void;
  onNavigate: (t: SuggestionTarget, category?: string) => void;
}) {
  const { today } = useApp();
  const toast = useToast();
  const pr = PRIORITY_UI[s.priority];
  const hid = `rt-${s.key.replace(/\W/g, "_")}`;
  const route = TARGET_ROUTES[s.target];
  const inputs = Object.entries(s.inputs).map(([k, v]) => `${k}=${v}`).join(" · ");
  return (
    <article className={`rec p${s.priority}`} aria-labelledby={hid}>
      <div className="rh"><Badge kind={pr.kind} icon={pr.icon}>{pr.label} priority</Badge><span className="rid">{s.id}</span></div>
      <h3 id={hid}>{s.title}</h3>
      <dl><dt>Why</dt><dd>{s.why}</dd><dt>Expected impact</dt><dd>{s.impact}</dd></dl>
      <div className="ra">
        {route.tab ? (
          <button type="button" className="btn pri sm" onClick={() => onNavigate(s.target, s.category)}>Open {s.targetLabel} <Icon name="chr" size={14} /></button>
        ) : (
          <Link prefetch={false} className="btn pri sm" href={route.href}>Open {s.targetLabel} <Icon name="chr" size={14} /></Link>
        )}
        <button type="button" className="btn sm" aria-expanded={snoozing} onClick={() => setSnoozing(snoozing ? null : s.key)}><Icon name="clock" size={14} /> Snooze</button>
        <button type="button" className="btn sm" onClick={async () => { await view.dismiss(s.key); toast("Suggestion dismissed. Your data is unchanged. Restore it under “Dismissed or snoozed”.", "check"); }}><Icon name="x" size={14} /> Dismiss</button>
      </div>
      {snoozing && (
        <div className="sn" role="group" aria-label="Snooze for">
          <span>Hide until:</span>
          {snoozeOptions(today).map((o) => (
            <button key={o.id} type="button" className="btn sm" autoFocus={o.id === "tomorrow"} onClick={async () => { await view.snooze(s.key, o.until); setSnoozing(null); toast(`Snoozed until ${shortDate(o.until)}.`, "clock"); }}>{o.label}</button>
          ))}
          <button type="button" className="btn sm" onClick={() => setSnoozing(null)}>Cancel</button>
        </div>
      )}
      <details className="how" style={{ border: 0, margin: 0 }}>
        <summary><Icon name="chd" size={14} /> Rule inputs</summary>
        <p><code>{s.id}</code> {inputs || "no inputs"}</p>
      </details>
    </article>
  );
}

function Suggestions({ view, onNavigate }: { view: FinancialHealthView; onNavigate: (t: SuggestionTarget, category?: string) => void }) {
  const { fmt } = useApp();
  const [showAll, setShowAll] = useState(false);
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const show = showAll ? view.visible : view.visible.slice(0, SHOW_DEFAULT);
  const rest = view.visible.length - SHOW_DEFAULT;
  return (
    <section className="sec" id="recs" aria-labelledby="rec-h">
      <h2 id="rec-h" ref={heading} tabIndex={-1}>Suggestions</h2>
      <p className="lead">Generated by fixed rules from your own records, sorted by priority, then by how time-sensitive the rule is. Nothing changes in your data unless you do it yourself.</p>
      <Alert kind="inf" icon="info">General guidance based on your records. It is <b>not</b> financial, tax or investment advice, and LIFLOO never recommends buying investment products. Thresholds are rules of thumb you can change in <Link prefetch={false} href="/settings?tab=health">Settings</Link>.</Alert>
      <div className="recs">
        {show.length ? show.map((s) => (
          <SuggestionCard key={s.key} s={s} view={view} snoozing={snoozing === s.key} setSnoozing={setSnoozing} onNavigate={onNavigate} />
        )) : <div className="empty card">{view.hidden.length ? "All suggestions are dismissed or snoozed." : "No suggestions right now."}</div>}
      </div>
      {rest > 0 && <button type="button" className="btn" style={{ marginTop: 12 }} aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}>{showAll ? "Show fewer" : `Show ${rest} more`}</button>}
      {view.hidden.length > 0 && (
        <details className="how" style={{ marginTop: 12 }}>
          <summary><Icon name="clock" size={14} /> Dismissed or snoozed ({view.hidden.length})</summary>
          <div className="list">
            {view.hidden.map((s) => (
              <div className="li" key={s.key}>
                <div className="grow"><div className="t">{s.title}</div><div className="s">{s.dismissal.until ? `Snoozed until ${fmt(s.dismissal.until)}` : "Dismissed"}</div></div>
                <button type="button" className="btn sm" onClick={() => view.restore(s.key)}><Icon name="undo" size={14} /> Restore</button>
              </div>
            ))}
          </div>
          {view.hidden.length > 1 && <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => view.restoreAll()}>Restore all</button>}
        </details>
      )}
    </section>
  );
}

/** Slot AI: nonaktif dan hanya-baca. Tidak membaca data apa pun dan tidak dapat mengubah data. */
function AiSlot() {
  return (
    <section className="sec" aria-labelledby="ai-h">
      <div className="ai">
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <h2 id="ai-h" style={{ fontSize: 16, fontWeight: 600, margin: 0, display: "flex", gap: 6, alignItems: "center" }}><Icon name="spark" size={18} /> AI insights (optional)</h2>
          <Badge kind="mu" icon="lock">Off</Badge>
        </div>
        <p style={{ fontSize: 13, color: "#e4e2d8", maxWidth: "80ch" }}>A plain-language summary of the numbers on this page. It is off and not available yet. The status and the suggestions above never depend on it, and it could only propose text: it could not change your data without your confirmation.</p>
        <div className="sub" style={{ fontWeight: 600 }}>If it is turned on in a later version, it would read:</div>
        <ul>
          <li><Icon name="check" size={16} /><span>Totals per category and budget percentages for this period</span></li>
          <li><Icon name="check" size={16} /><span>The indicator values and statuses shown above</span></li>
          <li><Icon name="check" size={16} /><span>Balance totals by account purpose (spendable vs emergency)</span></li>
          <li><Icon name="x" size={16} /><span>Never: transaction notes, account names or numbers, journal entries</span></li>
        </ul>
        <div><button type="button" className="btn" disabled aria-describedby="ai-d"><Icon name="spark" size={15} /> Generate summary</button><span className="sub" id="ai-d" style={{ marginLeft: 10 }}>Turned off. Not available yet.</span></div>
      </div>
    </section>
  );
}

export function HealthTab({ view, onNavigate }: { view: FinancialHealthView; onNavigate: (t: SuggestionTarget, category?: string) => void }) {
  const { report } = view;
  const billAlert = report.overall.key === "no-data" && report.suggestions.some((s) => s.priority === 1 && s.id !== "FEW_DAYS" && s.id !== "NO_INCOME");
  return (
    <>
      <div className="hero"><Hero report={report} /><Ladder report={report} /></div>
      {billAlert && <Alert role="alert" icon="stop"><b>Heads up:</b> even with little data, a bill problem can be detected. See the critical suggestion below.</Alert>}
      <section className="sec" aria-labelledby="ind-h">
        <h2 id="ind-h">Indicators</h2>
        <p className="lead">Each card shows the number, the threshold and where it comes from. Status is always written out, never just a color.</p>
        <IndicatorCards report={report} />
      </section>
      <Suggestions view={view} onNavigate={onNavigate} />
      <AiSlot />
    </>
  );
}
