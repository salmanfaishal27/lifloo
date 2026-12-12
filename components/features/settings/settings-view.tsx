"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Empty, PageHead, Tabs, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { FormError, TextField, useForm, type Errors } from "@/components/modal/form";
import { HealthSettings } from "@/components/features/finance/health/health-settings";
import { useLayoutDialog } from "@/components/features/overview/overview-view";
import { endDemoSession } from "@/lib/auth/demo-session";
import { formatDate, rp, type BackupRecord, type Preferences, type Snapshot } from "@/lib/domain";

type STab = "pref" | "sec" | "priv" | "data" | "health";

/* ---------- ekspor ---------- */
type Dataset = "transactions" | "tasks" | "habits" | "goals" | "journal";
function buildExport(d: Snapshot, ds: Dataset, format: "csv" | "json", today: string): string {
  const acc = (id?: string) => d.accounts.find((a) => a.id === id)?.name ?? "";
  const sets: Record<Dataset, { h: string[]; rows: () => (string | number)[][]; json: () => unknown }> = {
    transactions: { h: ["id", "date", "type", "amount", "account", "to_account", "category", "subcategory", "note"], rows: () => d.transactions.map((t) => [t.id, t.date, t.kind, t.amount, acc(t.accountId), acc(t.toAccountId), t.category, t.subcategory, t.note]), json: () => d.transactions },
    tasks: { h: ["id", "title", "status", "priority", "area", "deadline"], rows: () => d.tasks.map((t) => [t.id, t.title, t.status, t.priority, t.area, t.dueDate]), json: () => d.tasks },
    habits: { h: ["habit", "date", "note", "time"], rows: () => d.checkins.map((c) => [d.habits.find((h) => h.id === c.habitId)?.name ?? "", c.date, c.note, c.time]), json: () => d.checkins },
    goals: { h: ["id", "name", "category", "status", "target_date"], rows: () => d.goals.map((g) => [g.id, g.name, g.category, g.status, g.dueDate]), json: () => d.goals },
    journal: { h: ["date", "title", "mood", "tags", "text"], rows: () => d.journal.map((j) => [j.date, j.title, j.mood || "", j.tags.join("|"), j.text]), json: () => d.journal },
  };
  const s = sets[ds];
  if (format === "json") return JSON.stringify({ app: "LIFLOO", version: 1, exported: today, dataset: ds, data: s.json() }, null, 2);
  const q = (x: unknown) => `"${String(x ?? "").replace(/"/g, '""')}"`;
  return [s.h.join(","), ...s.rows().map((r) => r.map(q).join(","))].join("\n");
}

function ExportBody({ initialFormat, onClose }: { initialFormat: "csv" | "json"; onClose: () => void }) {
  const { data, today } = useApp();
  const toast = useToast();
  const [ds, setDs] = useState<Dataset>("transactions");
  const [fm, setFm] = useState<"csv" | "json">(initialFormat);
  const text = buildExport(data, ds, fm, today);
  return (
    <>
      <div className="row2">
        <div className="fld"><label htmlFor="ex_ds">Dataset</label>
          <select id="ex_ds" className="in" value={ds} onChange={(e) => setDs(e.target.value as Dataset)}>
            {[["transactions", "Transactions"], ["tasks", "Tasks"], ["habits", "Habit check-ins"], ["goals", "Goals"], ["journal", "Journal"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></div>
        <div className="fld"><label htmlFor="ex_f">Format</label>
          <select id="ex_f" className="in" value={fm} onChange={(e) => setFm(e.target.value as "csv" | "json")}><option value="csv">CSV</option><option value="json">JSON</option></select></div>
      </div>
      <p className="sub" style={{ marginBottom: 8 }}>lifloo-{ds}-{today}.{fm} · {text.split("\n").length} lines · {Math.max(1, Math.round((text.length / 1024) * 10) / 10)} KB</p>
      <pre tabIndex={0} aria-label="File content preview">{text.slice(0, 2400)}{text.length > 2400 ? "\n…" : ""}</pre>
      <div className="df" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={onClose}>Close</button>
        <button type="button" className="btn pri" onClick={() => navigator.clipboard.writeText(text).then(() => toast("File content copied to clipboard"), () => toast("Copying was blocked by the browser", "alert"))}>
          <Icon name="file" size={15} /> Copy file content
        </button>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>In the real app this button downloads a file. This preview uses the sample data currently shown.</p>
    </>
  );
}

function RestoreConfirm() {
  const f = useForm();
  return (
    <>
      <label className="chk"><input type="checkbox" checked={f.str("ok") === "1"} onChange={(e) => f.set("ok", e.target.checked ? "1" : "")} /> I understand and want to continue</label>
      <FormError name="ok" />
    </>
  );
}

export function SettingsView({ initialTab = "pref" }: { initialTab?: STab }) {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const openLayout = useLayoutDialog();
  const [tab, setTab] = useState<STab>(initialTab);
  const p = data.workspace.prefs;

  async function setPref(patch: Partial<Preferences>) {
    await repos.workspace.update({ prefs: { ...p, ...patch } });
    await refresh();
    toast("Preferences saved");
  }

  function pwDialog() {
    dlg.open({
      title: "Change password", submit: "Save password", initial: {},
      render: () => (
        <>
          <TextField name="old" label="Current password" type="password" req />
          <TextField name="n1" label="New password" type="password" req hint="At least 8 characters" />
          <TextField name="n2" label="Repeat new password" type="password" req />
        </>
      ),
      onSubmit: (d) => {
        const e: Errors = {};
        if (!d.old) e.old = "Enter your current password.";
        if (String(d.n1 ?? "").length < 8) e.n1 = "New password must be at least 8 characters.";
        else if (d.n1 === d.old) e.n1 = "New password must differ from the old one.";
        if (d.n2 !== d.n1) e.n2 = "Confirmation does not match the new password.";
        if (Object.keys(e).length) return e;
        toast("Password changed (simulation). Other sessions ended.", "lock");
      },
    });
  }

  function restoreDialog(src: { at: string; records: Record<string, number> }) {
    const cur: Record<string, number> = { accounts: data.accounts.length, transactions: data.transactions.length, tasks: data.tasks.length, habits: data.habits.length, goals: data.goals.length, journal: data.journal.length };
    dlg.open({
      title: "Validation before restore", wide: true, submit: "Restore data", danger: true, initial: { ok: "" },
      render: () => (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>Source: <b>{src.at}</b></p>
          <div className="list" style={{ marginBottom: 12 }}>
            {["File format is readable", "Schema version matches (v1)", "Integrity checksum is valid", "Data relations are complete (accounts, categories, goals)"].map((x) => (
              <div className="li" key={x}><Icon name="check" size={16} /><span className="t grow">{x}</span><Badge kind="ok" icon="check">Passed</Badge></div>
            ))}
          </div>
          <div className="card" style={{ marginBottom: 12, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <caption className="sr">Data count comparison</caption>
              <thead><tr><th style={{ textAlign: "left", padding: 4 }}>Data</th><th style={{ textAlign: "right", padding: 4 }}>Current</th><th style={{ textAlign: "right", padding: 4 }}>Backup</th></tr></thead>
              <tbody>{Object.keys(cur).map((k) => <tr key={k}><td style={{ padding: 4 }}>{k}</td><td style={{ textAlign: "right", padding: 4 }}>{cur[k]}</td><td style={{ textAlign: "right", padding: 4 }}>{src.records[k] ?? "–"}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="al wn"><Icon name="alert" size={16} /><div>Restoring <b>overwrites current data</b>. An automatic copy is made first so it can be undone. (Simulation: sample data is not actually replaced.)</div></div>
          <RestoreConfirm />
        </>
      ),
      onSubmit: async (d) => {
        if (!d.ok) return { ok: "Tick this statement to continue with the restore." };
        await repos.workspace.addBackup({ at: `${today} 09:41`, size: "412 KB", auto: true, records: cur });
        await refresh();
        dlg.open({
          title: "Restore complete", nofoot: true,
          render: (f) => (
            <>
              <div className="al ok"><Icon name="check" size={16} /><div>Data restored from <b>{src.at}</b>. A copy from before the restore is saved in the backup list.</div></div>
              <div className="list">
                {["Record counts match the backup", "Account balances recalculated and match", "No orphaned relations (without account/category)"].map((x) => (
                  <div className="li" key={x}><Icon name="check" size={16} /><span className="t grow">{x}</span><Badge kind="ok" icon="check">Valid</Badge></div>
                ))}
              </div>
              <div className="df" style={{ marginTop: 12 }}><button type="button" className="btn pri" onClick={f.close}>Done</button></div>
            </>
          ),
        });
        return "keep";
      },
    });
  }

  function onRestoreFile(file: File | undefined, input: HTMLInputElement) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const j = JSON.parse(String(reader.result));
        const keys = ["transactions", "tasks", "habits", "goals", "journal"];
        const src = j.data ?? j;
        if (!keys.some((k) => k in src || k in (j.rec ?? {})) && !j.rec) throw new Error("structure");
        const records: Record<string, number> = j.rec ?? Object.fromEntries(keys.map((k) => [k, Array.isArray(src[k]) ? src[k].length : 0]));
        restoreDialog({ at: file.name, records });
      } catch {
        dlg.open({
          title: "File cannot be restored", nofoot: true,
          render: (f) => (
            <>
              <div className="al" role="alert"><Icon name="alert" size={16} /><div><b>Validation failed.</b> {file.name} is not a valid LIFLOO backup (format or structure not recognized). Your data has not been changed.</div></div>
              <div className="df"><button type="button" className="btn pri" onClick={f.close}>Got it</button></div>
            </>
          ),
        });
      }
      input.value = "";
    };
    reader.readAsText(file);
  }

  const openExport = (f: "csv" | "json") => dlg.open({ title: `Export ${f.toUpperCase()} data`, wide: true, nofoot: true, render: (fm) => <ExportBody initialFormat={f} onClose={fm.close} /> });
  const backups: BackupRecord[] = data.workspace.backups;
  const logout = () => { endDemoSession(); window.location.assign("/login?loggedout=1"); };
  const sel = (id: string, label: string, hint: React.ReactNode, value: string, opts: [string, string][], onChange: (v: string) => void, disabled?: string[]) => (
    <div className="fld"><label htmlFor={id}>{label}</label>
      <select id={id} className="in" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v} disabled={disabled?.includes(v)}>{l}</option>)}</select>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
  const scopeRows: [keyof Preferences["aiScope"], string][] = [["tx", "Financial transactions"], ["task", "Tasks"], ["hab", "Habits"], ["jr", "Journal (very personal)"]];

  return (
    <>
      <PageHead sub="Preferences, security, privacy, backup, export, and restore." />
      <Tabs<STab> value={tab} onChange={setTab} tabs={[{ key: "pref", label: "Preferences" }, { key: "sec", label: "Security" }, { key: "priv", label: "Privacy & AI" }, { key: "data", label: "Data & backup" }, { key: "health", label: "Financial health" }]} />
      {tab === "pref" && (
        <div className="cols">
          <Widget title="General preferences" sub="Saved automatically when changed">
            {sel("p_tz", "Time zone", "Dates are stored and displayed consistently in this time zone.", p.timezone,
              [["Asia/Jakarta", "WIB · Asia/Jakarta (UTC+7)"], ["Asia/Makassar", "WITA · Asia/Makassar (UTC+8)"], ["Asia/Jayapura", "WIT · Asia/Jayapura (UTC+9)"]], (v) => setPref({ timezone: v }))}
            {sel("p_df", "Date format", <>Preview: <b>{formatDate(today, p.dateFormat)}</b></>, p.dateFormat,
              [["short", "12 Dec 2026"], ["dmy", "12/12/2026"], ["iso", "2026-12-12"]], (v) => setPref({ dateFormat: v as Preferences["dateFormat"] }))}
            {sel("p_cur", "Currency", <>Example: {rp(1250000)}. Multi-currency is an open decision.</>, "IDR",
              [["IDR", "IDR — Indonesian Rupiah (Rp)"], ["USD", "USD — US Dollar (under consideration, not in MVP)"], ["EUR", "EUR — Euro (under consideration, not in MVP)"]], () => {}, ["USD", "EUR"])}
            {sel("p_de", "Display density", null, p.density, [["nyaman", "Comfortable"], ["padat", "Compact"]], (v) => setPref({ density: v as Preferences["density"] }))}
          </Widget>
          <Widget title="Overview layout" sub="Widgets can be hidden or rearranged">
            <p style={{ marginBottom: 10, color: "#d9d1e4" }}>{data.workspace.widgets.filter((w) => w.on).length} of {data.workspace.widgets.length} widgets shown.</p>
            <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={openLayout}><Icon name="layout" size={15} /> Arrange Layout</button>
          </Widget>
        </div>
      )}
      {tab === "sec" && (
        <div className="cols">
          <Widget title="Change password" sub="At least 8 characters, different from the old one">
            <button type="button" className="btn pri" style={{ alignSelf: "flex-start" }} onClick={pwDialog}><Icon name="lock" size={15} /> Change password</button>
            <p className="sub" style={{ marginTop: 10 }}>Forgot your password? The reset flow is available from the sign-in page. (Real authentication is not built yet — all of these flows are simulations.)</p>
          </Widget>
          <Widget title="Sessions & devices" sub="Authorized devices (Could)">
            <div className="list">
              {data.workspace.devices.map((v) => (
                <div className="li" key={v.id}>
                  <Icon name="phone" size={17} />
                  <div className="grow"><div className="t">{v.name}</div><div className="s">{v.lastActive}</div></div>
                  {v.current ? <Badge kind="ok" icon="check">This device</Badge>
                    : <button type="button" className="btn sm" onClick={async () => { await repos.workspace.update({ devices: data.workspace.devices.filter((x) => x.id !== v.id) }); await refresh(); toast("Device signed out", "out"); }}>Sign out</button>}
                </div>
              ))}
              {data.workspace.devices.length === 0 && <Empty>No other devices.</Empty>}
            </div>
            <button type="button" className="btn dng" style={{ marginTop: 10, alignSelf: "flex-start" }} onClick={logout}><Icon name="out" size={15} /> Sign out of this device</button>
          </Widget>
        </div>
      )}
      {tab === "priv" && (
        <section className="w" style={{ maxWidth: 640 }} aria-label="Privacy and AI permissions">
          <div className="wh"><div><h2>Privacy &amp; AI permissions</h2><p>Personal data is never sent to external services without consent</p></div></div>
          <div className="sw">
            <div><b>Enable AI assistant</b><div className="sub">Phase 3. When off, no data is sent.</div></div>
            <input type="checkbox" role="switch" aria-label="Enable AI assistant" checked={p.aiEnabled} onChange={(e) => setPref({ aiEnabled: e.target.checked })} />
          </div>
          {scopeRows.map(([k, l]) => (
            <div className="sw" key={k} style={p.aiEnabled ? undefined : { opacity: 0.65 }}>
              <div><b>{l}</b><div className="sub">{k === "jr" ? "Journal content is never sent without explicit permission." : "Allow the AI to read this category"}</div></div>
              <input type="checkbox" role="switch" aria-label={`Allow AI to read ${l}`} checked={p.aiScope[k]} disabled={!p.aiEnabled} onChange={(e) => setPref({ aiScope: { ...p.aiScope, [k]: e.target.checked } })} />
            </div>
          ))}
        </section>
      )}
      {tab === "health" && <HealthSettings />}
      {tab === "data" && (
        <div className="cols">
          <Widget title="Backup" sub="Data copies for recovery">
            {sel("p_bs", "Automatic backup schedule", null, p.backupSchedule, [["harian", "Daily · 02:00"], ["mingguan", "Weekly · Sunday 02:00"], ["mati", "Off (manual only)"]], (v) => setPref({ backupSchedule: v as Preferences["backupSchedule"] }))}
            <button type="button" className="btn pri" style={{ alignSelf: "flex-start" }} onClick={async () => {
              await repos.workspace.addBackup({ at: `${today} 09:41`, size: "418 KB", auto: false, records: { accounts: data.accounts.length, transactions: data.transactions.length, tasks: data.tasks.length, habits: data.habits.length, goals: data.goals.length, journal: data.journal.length } });
              await refresh(); toast("Manual backup created (09:41)", "dl");
            }}><Icon name="dl" size={15} /> Back up now</button>
            <div className="list" style={{ marginTop: 12 }}>
              {backups.map((b) => (
                <div className="li" key={b.id}>
                  <Icon name="file" size={17} />
                  <div className="grow"><div className="t">{b.at} {b.auto ? "(automatic)" : "(manual)"}</div><div className="s">{b.size} · {Object.values(b.records).reduce((a, x) => a + x, 0)} records</div></div>
                  <button type="button" className="btn sm" onClick={() => restoreDialog({ at: b.at, records: b.records })}>Restore…</button>
                </div>
              ))}
            </div>
          </Widget>
          <Widget title="Export data" sub="Common CSV or JSON formats">
            <p style={{ marginBottom: 10, color: "#d9d1e4" }}>Export core data: transactions, tasks, habits, goals, and journal.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn" onClick={() => openExport("csv")}><Icon name="dl" size={15} /> Export CSV</button>
              <button type="button" className="btn" onClick={() => openExport("json")}><Icon name="dl" size={15} /> Export JSON</button>
            </div>
          </Widget>
          <Widget title="Restore from file" sub="Validated before any data is overwritten">
            <div className="fld"><label htmlFor="rf">Backup file (.json)</label>
              <input id="rf" className="in" type="file" accept=".json,application/json" onChange={(e) => onRestoreFile(e.target.files?.[0], e.target)} />
              <div className="hint">The file is checked on this device. Validation results are shown before restoring.</div></div>
          </Widget>
        </div>
      )}
    </>
  );
}
