"use client";

import { useState } from "react";
import { Alert, Empty, Stat } from "@/components/ui/blocks";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { ProgressBar } from "@/components/ui/metric";
import { CheckField, SelectField, TextField, type Errors } from "@/components/modal/form";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { DEBT_LINK_MAX, debtProgress, isValidDate, parseAmount, paymentsLeft, rp, totalOutstandingDebt, type DebtWithProgress, type Transaction } from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";

const optInt = (v: unknown): number | undefined => { const s = String(v ?? "").trim(); if (!s) return undefined; const n = parseAmount(s); return Number.isNaN(n) ? NaN : Math.round(n); };

/** Finance › Debts: pinjaman yang harus dibayar pemilik. Pembayaran = pengeluaran biasa yang tertaut ke utang. */
export function DebtsTab() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const unavailable = data.modules?.debts === false;
  const debts = data.debts;
  const owed = totalOutstandingDebt(debts);
  const accOpts = (): [string, string][] => data.accounts.filter((a) => !a.archived).map((a) => [a.id, a.name]);
  const expenseCats = data.categories.filter((c) => c.kind === "expense");

  function debtDialog(d?: DebtWithProgress) {
    dlg.open({
      title: d ? "Edit debt" : "Add debt", submit: d ? "Save changes" : "Save debt",
      initial: {
        name: d?.name ?? "", principal: d ? String(d.principal) : "", monthly: d?.monthlyPayment ? String(d.monthlyPayment) : "", count: d?.installmentCount ? String(d.installmentCount) : "",
        due: d?.dueDay ? String(d.dueDay) : "", start: d?.startDate ?? "", settled: d?.settled ? "1" : "",
      },
      render: () => (
        <>
          <TextField name="name" label="Name" req placeholder="e.g. PT Sinar Digital Terdepan" />
          <TextField name="principal" label="Original amount owed (Rp)" req num hint="The full loan amount. Remaining = this minus the payments linked to the debt." />
          <div className="row2">
            <TextField name="monthly" label="Monthly payment (Rp)" num placeholder="Optional" />
            <TextField name="count" label="Number of installments" num placeholder="Optional" />
          </div>
          <div className="row2">
            <TextField name="due" label="Due day of month (1–31)" num placeholder="Optional" />
            <TextField name="start" label="Start date" type="date" />
          </div>
          {d && <CheckField name="settled" label="Mark as paid off" hint="A paid-off debt counts as 0 in net worth even if payments do not add up to the full amount." />}
        </>
      ),
      onSubmit: async (v) => {
        const e: Errors = {};
        const name = String(v.name).trim();
        if (!name || name.length > 120) e.name = "Enter a name (up to 120 characters).";
        const principal = parseAmount(v.principal);
        if (Number.isNaN(principal) || principal <= 0) e.principal = "Enter the amount owed as a number greater than 0.";
        const monthly = optInt(v.monthly), count = optInt(v.count), due = optInt(v.due);
        if (monthly !== undefined && (Number.isNaN(monthly) || monthly <= 0)) e.monthly = "Must be a number greater than 0, or leave empty.";
        if (count !== undefined && (Number.isNaN(count) || count <= 0 || count > 1200)) e.count = "Must be a whole number from 1 to 1200, or leave empty.";
        if (due !== undefined && (Number.isNaN(due) || due < 1 || due > 31)) e.due = "Must be a day from 1 to 31, or leave empty.";
        const start = String(v.start || "");
        if (start && !isValidDate(start)) e.start = "Invalid date.";
        if (Object.keys(e).length) return e;
        if (d) {
          await repos.debts.update(d.id, {
            name, principal: Math.round(principal), monthlyPayment: monthly ?? 0, installmentCount: count ?? 0, dueDay: due ?? 0, startDate: start, settled: v.settled === "1",
          });
        } else {
          await repos.debts.create({ name, principal: Math.round(principal), settled: false, ...(monthly ? { monthlyPayment: monthly } : {}), ...(count ? { installmentCount: count } : {}), ...(due ? { dueDay: due } : {}), ...(start ? { startDate: start } : {}) });
        }
        await refresh();
        toast(d ? "Debt updated" : "Debt added");
      },
    });
  }

  function paymentDialog(d: DebtWithProgress) {
    const opId = crypto.randomUUID();
    const cat0 = expenseCats.find((c) => c.debt) ?? expenseCats[0];
    dlg.open({
      title: `Record payment: ${d.name}`, submit: "Save payment",
      initial: { date: today, amt: d.monthlyPayment ? String(d.monthlyPayment) : "", acc: accOpts()[0]?.[0] ?? "", cat: cat0?.name ?? "", note: `Payment ${d.name}` },
      render: () => (
        <>
          <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>This saves a normal <b>expense</b> (it reduces the account balance and shows in Transactions) and links it to this debt.</Alert>
          <div className="row2">
            <TextField name="date" label="Date" type="date" req />
            <TextField name="amt" label="Amount (Rp)" req num />
          </div>
          <SelectField name="acc" label="Paid from account" req options={accOpts()} />
          <SelectField name="cat" label="Expense category" req options={expenseCats.map((c) => c.name)} />
          <TextField name="note" label="Note" />
        </>
      ),
      onSubmit: async (v) => {
        const e: Errors = {};
        if (!isValidDate(String(v.date))) e.date = "Invalid date.";
        const a = parseAmount(v.amt);
        if (Number.isNaN(a) || a <= 0) e.amt = "Amount must be a number greater than 0.";
        if (!v.acc) e.acc = "Select an account.";
        if (!v.cat) e.cat = "Select a category (create one in Categories first).";
        if (Object.keys(e).length) return e;
        await repos.transactions.create({ date: String(v.date), kind: "expense", amount: Math.round(a), accountId: String(v.acc), category: String(v.cat), subcategory: "", note: String(v.note).trim(), debtId: d.id, opId });
        await refresh();
        toast(`Payment of ${rp(a)} saved`);
      },
    });
  }

  if (unavailable) return <Alert kind="er" icon="alert" role="alert">Debts could not be loaded right now. Reload the page. Nothing was changed.</Alert>;

  return (
    <>
      <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>
        Debts are loans <b>you owe</b> (money owed to you is not tracked). A payment is a normal expense linked to the debt; the remaining balance is the amount owed minus those payments.
        Installments you track as bills stay as bills: a debt record is optional.
      </Alert>
      <div className="fbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <div className="stats" style={{ margin: 0 }}>
          <Stat label="Total still owed" value={rp(owed)} />
          <Stat label="Debts" value={String(debts.length)} />
        </div>
        <button type="button" className="btn pri" onClick={() => debtDialog()}><Icon name="plus" size={15} /> Add debt</button>
      </div>
      {!debts.length && <Empty>No debts recorded. Add a loan you owe to see how much is left and link its payments. Nothing is subtracted from your net worth until you do.</Empty>}
      <div className="g">
        {debts.map((d) => {
          const p = debtProgress(d);
          const left = paymentsLeft(d);
          return (
            <section className="w" key={d.id} aria-label={d.name}>
              <div className="wh">
                <div><h2>{d.name}</h2><p>{d.dueDay ? `Due day ${d.dueDay} each month` : "No due day"}{d.monthlyPayment ? ` · ${rp(d.monthlyPayment)} per month` : ""}</p></div>
                {p.cleared ? <Badge kind="ok" icon="check">{d.settled && p.remaining > 0 ? "Marked paid off" : "Paid off"}</Badge> : <Badge kind="mu" icon="dot">Active</Badge>}
              </div>
              <Stat label="Still owed" value={rp(d.settled ? 0 : p.remaining)} />
              <div style={{ margin: "8px 0" }}><ProgressBar label={`${d.name} paid`} pct={p.pct} kind={p.cleared ? "" : "wn"} /></div>
              <p className="sub">Paid {rp(p.paid)} of {rp(d.principal)} ({p.pct}%){left ? ` · about ${left} ${left === 1 ? "payment" : "payments"} left` : ""}</p>
              {p.overpaid > 0 && <p className="sub" role="status" style={{ color: "var(--wn)" }}>Payments exceed the amount owed by {rp(p.overpaid)}. Check that every linked payment belongs to this debt.</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button type="button" className="btn sm" onClick={() => paymentDialog(d)}><Icon name="plus" size={14} /> Record payment</button>
                <button type="button" className="btn sm" aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? null : d.id)}><Icon name="receipt" size={14} /> Payments</button>
                <button type="button" className="btn sm" aria-expanded={linkFor === d.id} onClick={() => setLinkFor(linkFor === d.id ? null : d.id)}><Icon name="link" size={14} /> Link existing</button>
                <button type="button" className="btn sm" onClick={() => debtDialog(d)}><Icon name="edit" size={14} /> Edit</button>
                <button type="button" className="btn sm" onClick={() => dlg.confirm("Archive debt?", <><b>{d.name}</b> will be hidden and no longer counted in net worth. Its payments stay in Transactions. This app cannot restore an archived debt yet.</>, "Archive", async () => {
                  await repos.debts.remove(d.id); await refresh(); toast("Debt archived", "arch");
                })}><Icon name="arch" size={14} /> Archive</button>
              </div>
              {open === d.id && <PaymentList key={d.paid} debt={d} fmt={fmt} />}
              {linkFor === d.id && <LinkPanel debt={d} onDone={() => setLinkFor(null)} />}
            </section>
          );
        })}
      </div>
    </>
  );
}

function PaymentList({ debt, fmt }: { debt: DebtWithProgress; fmt: (d: string) => string }) {
  const { repos, refresh } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [err, setErr] = useState("");
  const [key, setKey] = useState(0);
  const [seen, setSeen] = useState(-1);
  // Muat saat dibuka dan setelah perubahan (key).
  if (seen !== key) {
    setSeen(key);
    repos.debts.payments(debt.id).then((r) => { setRows(r); setErr(""); }, (e) => setErr(userMessage(e)));
  }
  return (
    <div style={{ marginTop: 12 }} role="region" aria-label={`Payments for ${debt.name}`}>
      {err && <Alert kind="er" icon="alert" role="alert">{err}</Alert>}
      {rows === null && !err && <p className="sub" role="status">Loading payments…</p>}
      {rows && !rows.length && <Empty>No payments linked yet. Record a payment, or link existing expenses.</Empty>}
      {rows && rows.length > 0 && (
        <div className="list">
          {rows.map((t) => (
            <div className="li" key={t.id}>
              <div className="grow"><div className="t">{t.note || "(no note)"}</div><div className="s">{fmt(t.date)} · {t.category}</div></div>
              <b style={{ fontSize: 14 }}>{rp(t.amount)}</b>
              <button type="button" className="ibtn" aria-label={`Unlink payment ${t.note || fmt(t.date)}`} onClick={() =>
                dlg.confirm("Unlink payment?", <>The expense of {rp(t.amount)} on {fmt(t.date)} stays in Transactions but no longer counts toward <b>{debt.name}</b>.</>, "Unlink", async () => {
                  await repos.debts.unlink(debt.id, [t.id]); await refresh(); setKey((k) => k + 1); toast("Payment unlinked");
                })}><Icon name="x" size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Pratinjau + konfirmasi sebelum menautkan pengeluaran lama (maks. 200 per langkah). Tidak ada tautan massal otomatis. */
function LinkPanel({ debt, onDone }: { debt: DebtWithProgress; onDone: () => void }) {
  const { data, repos, refresh, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const expenseCats = data.categories.filter((c) => c.kind === "expense");
  const [cat, setCat] = useState(expenseCats.find((c) => c.debt)?.name ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function load() {
    setBusy(true); setErr(""); setSel(new Set());
    try { setRows(await repos.debts.candidates({ category: cat || undefined, from: from || undefined, to: to || undefined, limit: 500 })); } catch (e) { setErr(userMessage(e)); } finally { setBusy(false); }
  }
  const chosen = (rows ?? []).filter((t) => sel.has(t.id));
  const total = chosen.reduce((s, t) => s + t.amount, 0);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const tooMany = sel.size > DEBT_LINK_MAX;

  function confirmLink() {
    dlg.confirm(`Link ${chosen.length} ${chosen.length === 1 ? "payment" : "payments"}?`,
      <>
        <p>{chosen.length} {chosen.length === 1 ? "expense" : "expenses"} totalling <b>{rp(total)}</b> will count as payments toward <b>{debt.name}</b>.</p>
        <p className="sub" style={{ marginTop: 8 }}>Only the link changes: amounts, dates, categories and account balances stay the same. Expenses already linked to a debt are skipped. You can unlink any payment later.</p>
      </>, "Link payments", async () => {
        const r = await repos.debts.link(debt.id, chosen.map((t) => t.id));
        await refresh();
        toast(`Linked ${r.linked}${r.skipped ? `, skipped ${r.skipped} (already linked or changed)` : ""}`);
        setRows(null); setSel(new Set()); onDone();
      });
  }

  return (
    <div style={{ marginTop: 12, borderTop: "1px solid var(--bd)", paddingTop: 10 }} role="region" aria-label={`Link existing expenses to ${debt.name}`}>
      <p className="sub" style={{ marginBottom: 8 }}>Find existing expenses that are payments for this debt, check them, review the total, then confirm. Nothing is linked until you confirm.</p>
      <div className="row2">
        <div className="fld"><label htmlFor={`lk_cat_${debt.id}`}>Category</label>
          <select id={`lk_cat_${debt.id}`} className="in" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All expense categories</option>{expenseCats.map((c) => <option key={c.name}>{c.name}</option>)}
          </select></div>
        <div className="fld"><label htmlFor={`lk_from_${debt.id}`}>From date</label><input id={`lk_from_${debt.id}`} className="in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
      </div>
      <div className="fld"><label htmlFor={`lk_to_${debt.id}`}>To date</label><input id={`lk_to_${debt.id}`} className="in" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <button type="button" className="btn" disabled={busy} onClick={() => void load()}>{busy ? "Loading…" : rows ? "Search again" : "Find expenses"}</button>
      {err && <Alert kind="er" icon="alert" role="alert" style={{ marginTop: 10 }}>{err}</Alert>}
      {rows && !rows.length && <Empty>No unlinked expenses match. Try another category or dates.</Empty>}
      {rows && rows.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <p className="sub" role="status" aria-live="polite">{rows.length}{rows.length === 500 ? "+" : ""} unlinked expenses found (newest first). {sel.size} selected · {rp(total)}</p>
          <div className="fbar" style={{ gap: 8 }}>
            <button type="button" className="btn sm" onClick={() => setSel(new Set(rows.slice(0, DEBT_LINK_MAX).map((t) => t.id)))}>Select first {Math.min(rows.length, DEBT_LINK_MAX)}</button>
            <button type="button" className="btn sm" onClick={() => setSel(new Set())}>Clear</button>
          </div>
          <div className="list" style={{ maxHeight: 320, overflowY: "auto" }}>
            {rows.map((t) => (
              <label className="li chk" key={t.id} style={{ minHeight: 44, cursor: "pointer" }}>
                <input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} aria-label={`${fmt(t.date)} ${rp(t.amount)} ${t.note}`} />
                <span className="grow"><span className="t">{t.note || "(no note)"}</span><span className="s" style={{ display: "block" }}>{fmt(t.date)} · {t.category}</span></span>
                <b style={{ fontSize: 14 }}>{rp(t.amount)}</b>
              </label>
            ))}
          </div>
          {tooMany && <p className="sub" role="alert" style={{ color: "var(--er)" }}>Select at most {DEBT_LINK_MAX} at a time.</p>}
          <button type="button" className="btn pri" style={{ marginTop: 10 }} disabled={!chosen.length || tooMany} onClick={confirmLink}>Review and link ({chosen.length})</button>
        </div>
      )}
    </div>
  );
}
