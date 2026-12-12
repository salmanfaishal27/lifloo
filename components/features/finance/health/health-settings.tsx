"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { userMessage } from "@/lib/repositories/errors";
import {
  DEFAULT_THRESHOLDS, resolveThresholds, THRESHOLD_GROUPS, THRESHOLD_KEYS, validateThresholds,
  type ThresholdErrors, type ThresholdKey,
} from "@/lib/domain";

type Draft = Record<ThresholdKey, string>;
const toDraft = (t: Record<ThresholdKey, number>): Draft => Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, String(t[k])])) as Draft;

/** Settings › Financial health: ambang yang dapat diubah, dengan validasi dan reset ke default. */
export function HealthSettings() {
  const { data, repos, refresh } = useApp();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(() => toDraft(resolveThresholds(data.workspace.financeHealth)));
  const [errors, setErrors] = useState<ThresholdErrors>({});
  const nErr = Object.keys(errors).length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validateThresholds(draft);
    if (!v.ok) {
      setErrors(v.errors);
      // fokus ke kolom pertama yang salah
      const first = THRESHOLD_KEYS.find((k) => v.errors[k]);
      if (first) setTimeout(() => document.getElementById(`c_${first}`)?.focus(), 0);
      return;
    }
    setErrors({});
    try {
      await repos.workspace.update({ financeHealth: v.value });
      await refresh();
    } catch (err) {
      toast(userMessage(err), "alert");
      return;
    }
    setDraft(toDraft(v.value));
    toast("Thresholds saved. Financial health is recalculated.");
  }

  return (
    <>
      <p className="sub" style={{ fontSize: 13, maxWidth: "70ch", marginBottom: 12 }}>
        Financial health uses fixed, visible rules. These thresholds are common rules of thumb, not standards or financial advice. Change them to fit your situation.
        The period and data source of each indicator are shown on the Financial Health tab in Finance.
      </p>
      {nErr > 0 && <Alert role="alert" icon="alert">Fix {nErr} field(s) before saving. Nothing was changed.</Alert>}
      <form className="w" noValidate onSubmit={submit} aria-label="Financial health thresholds" style={{ gap: 6 }}>
        {THRESHOLD_GROUPS.map((g) => (
          <div className="fg" key={g.title}>
            <h3>{g.title}</h3>
            <div className="fgrid">
              {g.fields.map((f) => {
                const err = errors[f.key];
                return (
                  <div className="fld" key={f.key}>
                    <label htmlFor={`c_${f.key}`}>{f.label} <span className="sub">({f.unit})</span></label>
                    <input id={`c_${f.key}`} className="in" inputMode="decimal" value={draft[f.key]}
                      aria-invalid={err ? true : undefined} aria-describedby={err ? `c_${f.key}_e` : `c_${f.key}_h`}
                      onChange={(ev) => setDraft({ ...draft, [f.key]: ev.target.value })} />
                    {err
                      ? <div className="err" id={`c_${f.key}_e`}><Icon name="alert" size={14} /><span>{err}</span></div>
                      : <div className="hint" id={`c_${f.key}_h`}>Default {DEFAULT_THRESHOLDS[f.key].toLocaleString("en-US")}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <div className="fg">
          <h3>AI</h3>
          <div className="sw">
            <label htmlFor="fh-ai"><b>AI insights</b><br /><span className="sub">Not available yet. Off by default; the status and suggestions never depend on AI.</span></label>
            <input id="fh-ai" type="checkbox" role="switch" disabled checked={false} readOnly />
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
          <button type="submit" className="btn pri">Save thresholds</button>
          <button type="button" className="btn" onClick={() => { setDraft(toDraft(DEFAULT_THRESHOLDS)); setErrors({}); toast("Defaults restored in the form. Save to apply.", "reset"); }}>
            <Icon name="reset" size={15} /> Reset to defaults
          </button>
        </div>
      </form>
    </>
  );
}
