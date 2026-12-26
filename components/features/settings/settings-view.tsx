"use client";

import { useState } from "react";
import { Alert, PageHead, Tabs, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { ExportPanel } from "@/components/features/settings/export-panel";
import { HealthSettings } from "@/components/features/finance/health/health-settings";
import { useLayoutDialog } from "@/components/features/overview/overview-view";
import { signOutAndRedirect } from "@/lib/auth/client";
import { formatDate, rp, type Preferences } from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";

type STab = "pref" | "sec" | "priv" | "data" | "health";

export function SettingsView({ initialTab = "pref" }: { initialTab?: STab }) {
  const { data, repos, refresh, today, mode, showcase } = useApp();
  const toast = useToast();
  const openLayout = useLayoutDialog();
  const [tab, setTab] = useState<STab>(initialTab);
  const p = data.workspace.prefs;
  const shownName = data.workspace.profile?.displayName ?? "";
  const [name, setName] = useState(shownName);
  const [nameErr, setNameErr] = useState("");

  async function setPref(patch: Partial<Preferences>) {
    await repos.workspace.update({ prefs: { ...p, ...patch } });
    await refresh();
    toast("Preferences saved");
  }

  async function saveName() {
    const v = name.trim();
    if (v.length < 1 || v.length > 80) { setNameErr("Enter a name of 1 to 80 characters."); return; }
    setNameErr("");
    try {
      await repos.workspace.update({ profile: { displayName: v } });
      await refresh();
      toast("Display name saved");
    } catch (e) { setNameErr(userMessage(e)); }
  }

  const logout = () => { void signOutAndRedirect(); };
  const sel = (id: string, label: string, hint: React.ReactNode, value: string, opts: [string, string][], onChange: (v: string) => void, disabled?: string[]) => (
    <div className="fld"><label htmlFor={id}>{label}</label>
      <select id={id} className="in" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v} disabled={disabled?.includes(v)}>{l}</option>)}</select>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
  const scopeRows: [keyof Preferences["aiScope"], string][] = [["tx", "Financial transactions"], ["task", "Tasks"], ["hab", "Habits"], ["jr", "Journal (very personal)"]];

  return (
    <>
      <PageHead sub="Preferences, sign-in, privacy, and your data." />
      <Tabs<STab> value={tab} onChange={setTab} tabs={[{ key: "pref", label: "Preferences" }, { key: "sec", label: "Account" }, { key: "priv", label: "Privacy" }, { key: "data", label: "Data" }, { key: "health", label: "Financial health" }]} />
      {tab === "pref" && (
        <div className="cols">
          <Widget title="General preferences" sub="Saved automatically when changed">
            <div className="fld"><label htmlFor="p_name">Display name</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input id="p_name" className="in" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-invalid={!!nameErr} />
                <button type="button" className="btn" disabled={name.trim() === shownName} onClick={saveName}>Save</button>
              </div>
              {nameErr ? <div className="hint" role="alert" style={{ color: "var(--er)" }}>{nameErr}</div> : <div className="hint">Shown in the greeting and account menu.</div>}
            </div>
            {sel("p_tz", "Time zone", "Dates are stored and displayed consistently in this time zone.", p.timezone,
              [["Asia/Jakarta", "WIB · Asia/Jakarta (UTC+7)"], ["Asia/Makassar", "WITA · Asia/Makassar (UTC+8)"], ["Asia/Jayapura", "WIT · Asia/Jayapura (UTC+9)"]], (v) => setPref({ timezone: v }))}
            {sel("p_df", "Date format", <>Preview: <b>{formatDate(today, p.dateFormat)}</b></>, p.dateFormat,
              [["short", "12 Dec 2026"], ["dmy", "12/12/2026"], ["iso", "2026-12-12"]], (v) => setPref({ dateFormat: v as Preferences["dateFormat"] }))}
            {sel("p_cur", "Currency", <>Example: {rp(1250000)}. Multi-currency is an open decision.</>, "IDR",
              [["IDR", "IDR — Indonesian Rupiah (Rp)"], ["USD", "USD — US Dollar (under consideration, not in MVP)"], ["EUR", "EUR — Euro (under consideration, not in MVP)"]], () => {}, ["USD", "EUR"])}
            {sel("p_de", "Display density", null, p.density, [["nyaman", "Comfortable"], ["padat", "Compact"]], (v) => setPref({ density: v as Preferences["density"] }))}
          </Widget>
          <Widget title="Overview layout" sub="Widgets can be hidden or rearranged">
            <p style={{ marginBottom: 10, color: "#e4e2d8" }}>{data.workspace.widgets.filter((w) => w.on).length} of {data.workspace.widgets.length} widgets shown.</p>
            <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={openLayout}><Icon name="layout" size={15} /> Arrange Layout</button>
          </Widget>
        </div>
      )}
      {tab === "sec" && showcase && (
        <Widget title="Sign-in" sub="Demo">
          <p style={{ color: "#e4e2d8" }}>You are viewing the demo without an account. Only the owner can sign in, with Google.</p>
        </Widget>
      )}
      {tab === "sec" && !showcase && (
        <div className="cols">
          <Widget title="Sign-in" sub="Google account">
            <p style={{ color: "#e4e2d8" }}>You sign in with your Google account, so there is no LIFLOO password to change. Manage your password and two-step verification in your Google account.</p>
            <button type="button" className="btn dng" style={{ marginTop: 10, alignSelf: "flex-start" }} onClick={logout}><Icon name="out" size={15} /> Sign out of this device</button>
          </Widget>
        </div>
      )}
      {tab === "priv" && (
        <section className="w" style={{ maxWidth: 640 }} aria-label="Privacy permissions">
          <div className="wh"><div><h2>Privacy permissions</h2><p>Personal data is never sent to external services without consent</p></div></div>
          <div className="sw">
            <div><b>Enable Finance Assistant</b><div className="sub">Questions go to an external text service. Confirm in the assistant panel before anything is sent. When off, no data is sent.</div></div>
            <input type="checkbox" role="switch" aria-label="Enable Finance Assistant" checked={p.aiEnabled} onChange={(e) => setPref({ aiEnabled: e.target.checked })} />
          </div>
          {scopeRows.map(([k, l]) => (
            <div className="sw" key={k} style={p.aiEnabled ? undefined : { opacity: 0.65 }}>
              <div><b>{l}</b><div className="sub">{k === "jr" ? "Journal content is never sent without explicit permission." : "Allow the assistant to read this category"}</div></div>
              <input type="checkbox" role="switch" aria-label={`Allow the assistant to read ${l}`} checked={p.aiScope[k]} disabled={!p.aiEnabled} onChange={(e) => setPref({ aiScope: { ...p.aiScope, [k]: e.target.checked } })} />
            </div>
          ))}
        </section>
      )}
      {tab === "health" && <HealthSettings />}
      {tab === "data" && (
        <div className="cols">
          <Widget title="Backup" sub="Status">
            <Alert kind="wn" icon="alert" role="status">
              <div><b>This app does not back itself up.</b> Your data lives in the database. A weekly encrypted backup can be set up outside the app (a private GitHub repository; see docs/BACKUP.md). It is configured and checked there, not here, so this page cannot tell you whether it is running. Use Export data to keep your own copy now and then.</div>
            </Alert>
            <p className="sub" style={{ marginTop: 10 }}>{mode === "supabase" ? "Finance, habits, goals, journal, health, assets, commitments and settings are stored in the database." : showcase ? "This is a demo with invented data. Your changes are kept in this browser only." : "You are viewing sample data in development mode; nothing here is stored."}</p>
          </Widget>
          {showcase ? <Widget title="Export data" sub="Excel or CSV"><p className="sub">Off in the demo. When signed in, the owner can export everything to Excel or CSV here.</p></Widget> : <ExportPanel connected={mode === "supabase"} />}
        </div>
      )}
    </>
  );
}
