"use client";

import { Alert, Empty, PageHead, Phase2Note, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { Stat } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { addDays, hasHealthData, isValidDate, parseAmount } from "@/lib/domain";

export function HealthView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const h = data.health;
  const w = h.weight.slice(-6);
  const sleep = h.sleep.slice(-7);
  const weekStart = addDays(today, -6);
  const sessions = h.exercise.filter((e) => e[0] >= weekStart && e[0] <= today).length;
  const mn = Math.min(...w.map((x) => x[1])) - 0.3, mx = Math.max(...w.map((x) => x[1])) + 0.3;
  const pts = w.map((x, i): [number, number] => [20 + i * (260 / Math.max(1, w.length - 1)), 70 - ((x[1] - mn) / (mx - mn)) * 60]);
  const water = h.water.toFixed(2);

  function logDialog() {
    dlg.open({
      title: "Log health data", submit: "Save", initial: { k: "weight", val: "", date: today },
      render: () => (
        <>
          <SelectField name="k" label="Entry type" options={[["weight", "Weight (kg)"], ["sleep", "Sleep (hours)"], ["ex", "Exercise (minutes)"]]} />
          <div className="row2">
            <TextField name="val" label="Value" req num />
            <TextField name="date" label="Date" type="date" req />
          </div>
          <p className="hint">Unit and date are saved with every measurement.</p>
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const n = parseAmount(d.val);
        if (isNaN(n) || n <= 0) e.val = "Value must be a number greater than 0.";
        if (!isValidDate(String(d.date))) e.date = "Invalid date.";
        if (Object.keys(e).length) return e;
        const date = String(d.date);
        await repos.health.update((x) => {
          if (d.k === "weight") x.weight.push([date, n]);
          else if (d.k === "sleep") x.sleep.push(n);
          else x.exercise.unshift([date, "Workout", n, "min"]);
          return x;
        });
        await refresh();
        toast("Health entry saved");
      },
    });
  }

  return (
    <>
      <PageHead sub="Body measurements, sleep, exercise, and hydration.">
        <button type="button" className="btn pri keep" onClick={logDialog}><Icon name="plus" size={15} /><span className="lb">Log</span></button>
      </PageHead>
      <Phase2Note>The Health module is scheduled after the MVP stabilizes.</Phase2Note>
      {!hasHealthData(h) && (
        <Empty>
          <p style={{ marginBottom: 10 }}>No health entries yet. Log a weight, a night of sleep or a workout to see your trends here.</p>
          <button type="button" className="btn pri" onClick={logDialog}><Icon name="plus" size={15} /> Log your first entry</button>
        </Empty>
      )}
      <Alert kind="inf" icon="info">LIFLOO only shows your trends and entries. This is <b>not a diagnosis or medical advice</b>.</Alert>
      <div className="stats sec">
        <Stat label="Latest weight" value={w.length ? `${w[w.length - 1][1].toFixed(1)} kg` : "–"} />
        <Stat label="Average sleep, 7 days" value={sleep.length ? `${(sleep.reduce((a, x) => a + x, 0) / sleep.length).toFixed(1)} hours` : "–"} />
        <Stat label="Exercise this week" value={`${sessions} ${sessions === 1 ? "session" : "sessions"}`} />
        <Stat label="Water today" value={`${water} / 2.5 L`} />
      </div>
      <div className="cols">
        <Widget title="Weight trend" sub="Last 6 measurements (kg)">
          {!w.length ? <p className="sub">No weight entries yet.</p> : (
          <svg viewBox="0 0 300 90" width="100%" role="img" aria-label={`Weight went from ${w[0][1]} to ${w[w.length - 1][1]} kg`}>
            <polyline fill="none" stroke="var(--ac2)" strokeWidth="2.5" points={pts.map((p) => p.join(",")).join(" ")} />
            {pts.map((p, i) => (
              <g key={i}>
                <circle cx={p[0]} cy={p[1]} r="4" fill="var(--bg)" stroke="var(--ac2)" strokeWidth="2" />
                <text x={p[0]} y={p[1] - 8} fill="var(--mu)" fontSize="13" textAnchor="middle">{w[i][1]}</text>
              </g>
            ))}
          </svg>
          )}
        </Widget>
        <Widget title="7-day sleep" sub="Hours per night">
          {!sleep.length && <p className="sub">No sleep entries yet.</p>}
          <div className="kbar">
            {sleep.map((v, i) => (
              <div key={i}><div className="p"><i className="k-ex" style={{ height: `${(v / 9) * 100}%`, width: "70%", maxWidth: 30 }} /></div><span>{v}</span></div>
            ))}
          </div>
        </Widget>
        <Widget title="Hydration today" sub="Target 2.5 liters">
          <Metric label="Water intake" value={`${water} L`} pct={(h.water / 2.5) * 100} />
          <button type="button" className="btn" style={{ marginTop: 12, alignSelf: "flex-start" }}
            onClick={async () => { await repos.health.update((x) => ({ ...x, water: Math.min(4, +(x.water + 0.25).toFixed(2)) })); await refresh(); }}>
            <Icon name="drop" size={15} /> +250 ml
          </button>
        </Widget>
        <Widget title="Recent exercise" sub="With date and unit">
          <div className="list">
            {!h.exercise.length && <div className="sub">No workouts logged yet.</div>}
            {h.exercise.map((e, i) => (
              <div className="li" key={i}><Icon name="flame" size={16} /><div className="grow"><div className="t">{e[1]}</div><div className="s">{fmt(e[0])}</div></div><b>{e[2]} {e[3]}</b></div>
            ))}
          </div>
        </Widget>
      </div>
    </>
  );
}
