"use client";

import { useState } from "react";
import { Alert, Empty, Stat } from "@/components/ui/blocks";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { ProgressBar } from "@/components/ui/metric";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { isValidDate, parseAmount, rp, savingsProgress, type SavingsWithProgress, type Transaction } from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";

/** Finance › Savings: target tabungan. Setoran = transfer ke akun tertaut; belum ada penarikan. */
export function SavingsTab() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const unavailable = data.modules?.debts === false;
  const goals = data.savings;
  const accName = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? "?";
  const active = data.accounts.filter((a) => !a.archived);

  function goalDialog(g?: SavingsWithProgress) {
    const accounts = [...active].sort((a, b) => Number(b.type === "Savings") - Number(a.type === "Savings"));
    dlg.open({
      title: g ? "Edit savings goal" : "Add savings goal", submit: g ? "Save changes" : "Save goal",
      initial: { name: g?.name ?? "", target: g ? String(g.targetAmount) : "", date: g?.targetDate ?? "", acc: g?.accountId ?? "" },
      render: () => (
        <>
          <TextField name="name" label="Name" req placeholder="e.g. Emergency fund" />
          <TextField name="target" label="Target amount (Rp)" req num />
          <TextField name="date" label="Target date" type="date" hint="Optional." />
          <SelectField name="acc" label="Savings account" options={[["", "— None yet —"], ...accounts.map((a): [string, string] => [a.id, `${a.name} (${a.type})`])]}
            hint="Contributions are transfers into this account. Without an account you can see the goal but not add contributions." />
        </>
      ),
      onSubmit: async (v) => {
        const e: Errors = {};
        const name = String(v.name).trim();
        if (!name || name.length > 120) e.name = "Enter a name (up to 120 characters).";
        const t = parseAmount(v.target);
        if (Number.isNaN(t) || t <= 0) e.target = "Target must be a number greater than 0.";
        const date = String(v.date || "");
        if (date && !isValidDate(date)) e.date = "Invalid date.";
        if (Object.keys(e).length) return e;
        if (g) await repos.savings.update(g.id, { name, targetAmount: Math.round(t), targetDate: date, accountId: String(v.acc || "") });
        else await repos.savings.create({ name, targetAmount: Math.round(t), ...(date ? { targetDate: date } : {}), ...(v.acc ? { accountId: String(v.acc) } : {}) });
        await refresh();
        toast(g ? "Goal updated" : "Goal added");
      },
    });
  }

  function contributeDialog(g: SavingsWithProgress) {
    if (!g.accountId) return;
    const opId = crypto.randomUUID();
    const sources = active.filter((a) => a.id !== g.accountId).map((a): [string, string] => [a.id, a.name]);
    dlg.open({
      title: `Add contribution: ${g.name}`, submit: "Save contribution",
      initial: { date: today, from: sources[0]?.[0] ?? "", amt: "", note: `Contribution ${g.name}` },
      render: () => (
        <>
          <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>This moves money from one of your accounts into <b>{accName(g.accountId)}</b> as a transfer. It is not counted as income or an expense.</Alert>
          <SelectField name="from" label="From account" req options={sources} />
          <div className="row2">
            <TextField name="date" label="Date" type="date" req />
            <TextField name="amt" label="Amount (Rp)" req num />
          </div>
          <TextField name="note" label="Note" />
        </>
      ),
      onSubmit: async (v) => {
        const e: Errors = {};
        if (!isValidDate(String(v.date))) e.date = "Invalid date.";
        const a = parseAmount(v.amt);
        if (Number.isNaN(a) || a <= 0) e.amt = "Amount must be a number greater than 0.";
        if (!v.from) e.from = "Select the account the money comes from.";
        if (Object.keys(e).length) return e;
        await repos.transactions.create({ date: String(v.date), kind: "transfer", amount: Math.round(a), accountId: String(v.from), toAccountId: g.accountId, category: "", subcategory: "", note: String(v.note).trim() || "Savings contribution", savingsGoalId: g.id, opId });
        await refresh();
        toast(`Contribution of ${rp(a)} saved`);
      },
    });
  }

  if (unavailable) return <Alert kind="er" icon="alert" role="alert">Savings goals could not be loaded right now. Reload the page. Nothing was changed.</Alert>;
  const totalSaved = goals.reduce((s, g) => s + savingsProgress(g).saved, 0);
  return (
    <>
      <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>
        Progress counts only contributions recorded here (transfers into the goal’s account). <b>Withdrawals are not supported yet</b>: money you take out of the savings account is not subtracted from a goal.
      </Alert>
      <div className="fbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <div className="stats" style={{ margin: 0 }}>
          <Stat label="Saved toward goals" value={rp(totalSaved)} />
          <Stat label="Goals" value={String(goals.length)} />
        </div>
        <button type="button" className="btn pri" onClick={() => goalDialog()}><Icon name="plus" size={15} /> Add goal</button>
      </div>
      {!goals.length && <Empty>No savings goals yet. Add a goal with a target and a savings account, then record contributions to see progress.</Empty>}
      <div className="g">
        {goals.map((g) => {
          const p = savingsProgress(g);
          return (
            <section className="w" key={g.id} aria-label={g.name}>
              <div className="wh">
                <div><h2>{g.name}</h2><p>{g.accountId ? `Account: ${accName(g.accountId)}` : "No account linked"}{g.targetDate ? ` · by ${fmt(g.targetDate)}` : ""}</p></div>
                {p.reached ? <Badge kind="ok" icon="check">Reached</Badge> : <Badge kind="mu" icon="dot">In progress</Badge>}
              </div>
              <Stat label="Saved" value={rp(p.saved)} />
              <div style={{ margin: "8px 0" }}><ProgressBar label={`${g.name} progress`} pct={p.pct} kind={p.reached ? "" : "wn"} /></div>
              <p className="sub">{p.pct}% of {rp(g.targetAmount)}{p.reached ? (p.over ? ` · ${rp(p.over)} over target` : "") : ` · ${rp(p.remaining)} to go`}</p>
              {!g.accountId && <p className="sub" role="status">Link a savings account (Edit) to add contributions.</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button type="button" className="btn sm" disabled={!g.accountId} onClick={() => contributeDialog(g)}><Icon name="plus" size={14} /> Add contribution</button>
                <button type="button" className="btn sm" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}><Icon name="receipt" size={14} /> Contributions</button>
                <button type="button" className="btn sm" onClick={() => goalDialog(g)}><Icon name="edit" size={14} /> Edit</button>
                <button type="button" className="btn sm" onClick={() => dlg.confirm("Archive goal?", <><b>{g.name}</b> will be hidden. Its contributions stay as transfers between your accounts. This app cannot restore an archived goal yet.</>, "Archive", async () => {
                  await repos.savings.remove(g.id); await refresh(); toast("Goal archived", "arch");
                })}><Icon name="arch" size={14} /> Archive</button>
              </div>
              {open === g.id && <Contributions key={g.saved} goal={g} accName={accName} fmt={fmt} />}
            </section>
          );
        })}
      </div>
    </>
  );
}

function Contributions({ goal, accName, fmt }: { goal: SavingsWithProgress; accName: (id?: string) => string; fmt: (d: string) => string }) {
  const { repos } = useApp();
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [err, setErr] = useState("");
  const [started, setStarted] = useState(false);
  if (!started) {
    setStarted(true);
    repos.savings.contributions(goal.id).then(setRows, (e) => setErr(userMessage(e)));
  }
  return (
    <div style={{ marginTop: 12 }} role="region" aria-label={`Contributions to ${goal.name}`}>
      {err && <Alert kind="er" icon="alert" role="alert">{err}</Alert>}
      {rows === null && !err && <p className="sub" role="status">Loading contributions…</p>}
      {rows && !rows.length && <Empty>No contributions yet.</Empty>}
      {rows && rows.length > 0 && (
        <div className="list">
          {rows.map((t) => (
            <div className="li" key={t.id}>
              <div className="grow"><div className="t">{t.note || "(no note)"}</div><div className="s">{fmt(t.date)} · from {accName(t.accountId)}</div></div>
              <b style={{ fontSize: 14 }}>{rp(t.amount)}</b>
            </div>
          ))}
        </div>
      )}
      <p className="sub" style={{ marginTop: 6 }}>To undo a contribution, cancel the transfer in Transactions.</p>
    </div>
  );
}
