"use client";

import { useState } from "react";
import { Alert, Empty, PageHead, Stat, Tabs, Widget } from "@/components/ui/blocks";
import { HealthTab } from "./health/health-tab";
import { OverallBadge } from "./health/shared";
import { healthSummaryLine } from "./health/health-widget";
import { useFinancialHealth } from "./health/use-financial-health";
import { Badge, BudgetBadge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Metric, ProgressBar } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import {
  accountBalance, budgetPercent, budgetStatus, formatNumber, goalProgress, monthOf, rp,
  monthLabel, prevMonth, spentInCategory, sumByKind, totalBalance, type Transaction,
} from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";
import { PURPOSE_LABELS, useFinanceDialogs } from "./dialogs";
import { SetupPanel } from "./setup-panel";

export type FTab = "ringkasan" | "akun" | "transaksi" | "anggaran" | "kategori" | "health";
const range = (m: string) => [`${m}-01`, `${m}-31`] as const;

function TxRow({ t }: { t: Transaction }) {
  const { fmt } = useApp();
  const { txDialog, accName } = useFinanceDialogs();
  const dlg = useDialog();
  const toast = useToast();
  const { repos, refresh } = useApp();
  const tr = t.kind === "transfer";
  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "−" : "⇄";
  return (
    <div className="li">
      <span style={{ width: 34, height: 34, borderRadius: 11, background: "#251d31", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}>
        <Icon name={tr ? "swap" : t.kind === "income" ? "trend" : "wallet"} size={17} />
      </span>
      <div className="grow">
        <div className="t">{t.note || "(no note)"}</div>
        <div className="s">{fmt(t.date)} · {tr ? `${accName(t.accountId)} → ${accName(t.toAccountId)}` : `${accName(t.accountId)} · ${t.category}${t.subcategory ? ` › ${t.subcategory}` : ""}`}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <b style={{ fontSize: 14 }}>{sign} {formatNumber(t.amount)}</b>
        <div className="s">{tr ? "Transfer · not income/expense" : t.kind === "income" ? "Income" : "Expense"}</div>
      </div>
      <button type="button" className="ibtn" onClick={() => txDialog(t.id)} aria-label={`Edit transaction ${t.note}`}><Icon name="edit" size={16} /></button>
      <button type="button" className="ibtn" aria-label={`Delete transaction ${t.note}`}
        onClick={() => dlg.confirm("Delete transaction?", <><b>{t.note || "Transaction"}</b> ({rp(t.amount)}, {fmt(t.date)}) will be deleted and the account balance recalculated. This cannot be undone.</>, "Delete", async () => {
          await repos.transactions.remove(t.id); await refresh(); toast("Transaction deleted", "trash");
        })}><Icon name="trash" size={16} /></button>
    </div>
  );
}

function WeekBars({ month }: { month: string }) {
  const { data } = useApp();
  const w = [[1, 7], [8, 14], [15, 21], [22, 31]];
  const rows = w.map(([a, b]) => {
    const r = [`${month}-${String(a).padStart(2, "0")}`, `${month}-${String(b).padStart(2, "0")}`] as const;
    return { l: `${a}–${b}`, i: sumByKind(data.transactions, "income", r), e: sumByKind(data.transactions, "expense", r) };
  });
  const mx = Math.max(1, ...rows.flatMap((x) => [x.i, x.e]));
  return (
    <>
      <div className="kbar" role="img" aria-label={`Weekly cash flow: ${rows.map((x) => `week ${x.l}: in ${rp(x.i)}, out ${rp(x.e)}`).join("; ")}`}>
        {rows.map((x) => (
          <div key={x.l}>
            <div className="p"><i className="k-in" style={{ height: `${Math.max(3, (x.i / mx) * 100)}%` }} /><i className="k-ex" style={{ height: `${Math.max(3, (x.e / mx) * 100)}%` }} /></div>
            <span>{x.l}</span>
          </div>
        ))}
      </div>
      <div className="chips" style={{ marginTop: 10 }}>
        <span className="chip"><i className="k-in" style={{ width: 10, height: 10, borderRadius: 3 }} />Income</span>
        <span className="chip"><i className="k-ex" style={{ width: 10, height: 10, borderRadius: 3 }} />Expenses</span>
      </div>
    </>
  );
}

export function FinanceView({ initialTab = "ringkasan", initialCategory = "" }: { initialTab?: FTab; initialCategory?: string }) {
  const { data, repos, refresh, month: MONTH } = useApp();
  const fh = useFinancialHealth();
  const dlg = useDialog();
  const toast = useToast();
  const d = useFinanceDialogs();
  const [tab, setTab] = useState<FTab>(initialTab);
  const [showArch, setShowArch] = useState(false);
  const [f, setF] = useState({ p: MONTH, a: "", t: "", c: initialCategory, q: "" });

  const head = (
    <>
      <SetupPanel />
      <PageHead sub="Accounts, transactions, budgets, categories, and financial health. Balances are calculated from opening balance + transactions.">
        <button type="button" className="btn" onClick={d.transferDialog}><Icon name="swap" size={15} /><span className="lb">Transfer</span></button>
        <button type="button" className="btn pri keep" onClick={() => d.txDialog()}><Icon name="plus" size={15} /><span className="lb">Transaction</span></button>
      </PageHead>
      <Tabs<FTab> value={tab} onChange={setTab} tabs={[
        { key: "ringkasan", label: "Summary" }, { key: "akun", label: "Accounts" }, { key: "transaksi", label: "Transactions" },
        { key: "anggaran", label: "Budgets" }, { key: "kategori", label: "Categories" },
        { key: "health", label: "Financial Health", adornment: (
          <>
            <span className={`bdg b-${fh.report.overall.key === "healthy" ? "ok" : fh.report.overall.key === "attention" ? "wn" : fh.report.overall.key === "risk" ? "er" : "in"}`} style={{ padding: "0 6px" }}>
              <Icon name={fh.report.overall.key === "healthy" ? "shield" : fh.report.overall.key === "risk" ? "stop" : fh.report.overall.key === "attention" ? "alert" : "info"} size={12} />
              <span className="sr">{fh.report.overall.label}</span>
            </span>
          </>
        ) },
      ]} label="Finance sections" />
    </>
  );

  if (tab === "health") {
    return (
      <>
        {head}
        <HealthTab view={fh} onNavigate={(t, category) => {
          const map = { accounts: "akun", transactions: "transaksi", budgets: "anggaran", categories: "kategori" } as const;
          if (t in map) {
            if (t === "transactions") setF({ p: MONTH, a: "", t: "", c: category ?? "", q: "" });
            setTab(map[t as keyof typeof map]);
            window.scrollTo(0, 0);
          }
        }} />
      </>
    );
  }

  if (tab === "ringkasan") {
    const r = range(MONTH);
    const inc = sumByKind(data.transactions, "income", r), ex = sumByKind(data.transactions, "expense", r);
    const total = totalBalance(data.accounts, data.transactions);
    const g1 = data.goals.find((g) => g.id === "g1")!;
    const acc = data.accounts.find((a) => a.id === g1.linkedAccountId);
    const p = goalProgress(g1, acc ? accountBalance(acc, data.transactions) : 0);
    return (
      <>
        {head}
        <button type="button" className="w hlink" onClick={() => setTab("health")} aria-label={`Open Financial Health: ${fh.report.overall.label}`}>
          <span className="hl-main">
            <OverallBadge k={fh.report.overall.key} label={fh.report.overall.label} />
            <span><b>Financial health</b><br /><span className="sub">{healthSummaryLine(fh.report)}</span></span>
          </span>
          <span className="btn sm" aria-hidden="true">See details <Icon name="chr" size={14} /></span>
        </button>
        <div className="stats sec">
          <Stat label="Total balance" value={rp(total)} />
          <Stat label={`Income ${monthLabel(MONTH)}`} value={rp(inc)} />
          <Stat label={`Expenses ${monthLabel(MONTH)}`} value={rp(ex)} />
          <Stat label="Net cash flow" value={`${inc - ex >= 0 ? "+ " : ""}${rp(inc - ex)}`} />
        </div>
        <div className="cols">
          <Widget title="Weekly cash flow" sub={`Period 1–31 ${monthLabel(MONTH)}. Transfers between accounts are not counted.`}><WeekBars month={MONTH} /></Widget>
          <Widget title="Savings & debt" sub="Savings targets and installments (Should)">
            <Metric label={`Emergency fund: ${p.label}`} value={`${p.pct}%`} pct={p.pct} />
            <div className="card" style={{ marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>Phone installment</b><Badge kind="wn" icon="clock">5 installments left</Badge></div>
              <div className="sub" style={{ marginTop: 4 }}>Remaining {rp(3625000)} · due on the 10th each month · Rp 725,000/month</div>
            </div>
          </Widget>
        </div>
      </>
    );
  }

  if (tab === "akun") {
    const list = data.accounts.filter((a) => showArch || !a.archived);
    return (
      <>
        {head}
        <div className="fbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <label className="chk"><input type="checkbox" checked={showArch} onChange={(e) => setShowArch(e.target.checked)} /> Show archived accounts</label>
          <button type="button" className="btn" onClick={() => d.accountDialog()}><Icon name="plus" size={15} /> Add account</button>
        </div>
        <div className="g">
          {list.map((a) => (
            <section className="w" key={a.id} style={a.archived ? { opacity: 0.8 } : undefined} aria-label={a.name}>
              <div className="wh"><div><h2>{a.name}</h2><p>{a.type}{a.archived ? " · Archived" : ""}</p></div>{a.archived ? <Badge kind="mu" icon="arch">Archived</Badge> : <Badge kind={a.purpose === "emergency" ? "ac" : "mu"} icon={a.purpose === "emergency" ? "shield" : a.purpose === "spendable" ? "wallet" : "dot"}>{PURPOSE_LABELS[a.purpose]}</Badge>}</div>
              <Stat label="Current balance" value={rp(accountBalance(a, data.transactions))} />
              <p className="sub" style={{ margin: "8px 0" }}>Opening balance {rp(a.openingBalance)} + related transactions · Purpose: {PURPOSE_LABELS[a.purpose]}</p>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => d.accountDialog(a.id)}><Icon name="edit" size={14} /> Edit</button>
                <button type="button" className="btn sm" onClick={() => {
                  if (a.archived) { repos.accounts.update(a.id, { archived: false }).then(refresh).then(() => toast("Account reactivated"), (e) => toast(userMessage(e), "alert")); return; }
                  dlg.confirm("Archive account?", <><b>{a.name}</b> (balance {rp(accountBalance(a, data.transactions))}) will be hidden from the active list and the total balance. Transaction history is kept.</>, "Archive", async () => {
                    await repos.accounts.update(a.id, { archived: true }); await refresh(); toast("Account archived", "arch");
                  });
                }}><Icon name="arch" size={14} /> {a.archived ? "Reactivate" : "Archive"}</button>
              </div>
            </section>
          ))}
        </div>
      </>
    );
  }

  if (tab === "transaksi") {
    const l = data.transactions
      .filter((t) => (f.p === "semua" || monthOf(t.date) === f.p) && (!f.a || t.accountId === f.a || t.toAccountId === f.a) && (!f.t || t.kind === f.t) && (!f.c || t.category === f.c)
        && (!f.q || (t.note + t.category + t.subcategory).toLowerCase().includes(f.q.toLowerCase())))
      .sort((a, b) => b.date.localeCompare(a.date));
    const i = l.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount, 0);
    const e = l.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount, 0);
    return (
      <>
        {head}
        <div className="fbar">
          <div className="fld" style={{ margin: 0, flex: "1 1 150px" }}>
            <label htmlFor="fp" className="sr">Period</label>
            <select id="fp" className="in" value={f.p} onChange={(ev) => setF({ ...f, p: ev.target.value })}>
              <option value={MONTH}>{monthLabel(MONTH)}</option><option value={prevMonth(MONTH)}>{monthLabel(prevMonth(MONTH))}</option><option value="semua">All periods</option>
            </select>
          </div>
          <select className="in" aria-label="Account" value={f.a} onChange={(ev) => setF({ ...f, a: ev.target.value })}>
            <option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className="in" aria-label="Type" value={f.t} onChange={(ev) => setF({ ...f, t: ev.target.value })}>
            <option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="transfer">Transfer</option>
          </select>
          <select className="in" aria-label="Category" value={f.c} onChange={(ev) => setF({ ...f, c: ev.target.value })}>
            <option value="">All categories</option>{data.categories.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
          <input className="in" type="search" value={f.q} placeholder="Search notes…" aria-label="Search transactions" onChange={(ev) => setF({ ...f, q: ev.target.value })} />
        </div>
        <div className="stats" style={{ marginBottom: 12 }}>
          <Stat label="Filtered results" value={`${l.length} ${l.length === 1 ? "transaction" : "transactions"}`} /><Stat label="Income" value={rp(i)} /><Stat label="Expenses" value={rp(e)} />
        </div>
        <section className="w" aria-label="Transaction list">
          <div className="list">
            {l.map((t) => <TxRow key={t.id} t={t} />)}
            {!l.length && <Empty>No transactions match the filters. <button type="button" className="btn sm" onClick={() => setF({ p: MONTH, a: "", t: "", c: "", q: "" })}>Reset filters</button></Empty>}
          </div>
        </section>
      </>
    );
  }

  if (tab === "anggaran") {
    const buds = data.budgets.filter((b) => b.month === MONTH);
    const bt = buds.reduce((a, b) => a + b.amount, 0);
    const bs = buds.reduce((a, b) => a + spentInCategory(data.transactions, b.category, MONTH), 0);
    const free = data.categories.filter((c) => c.kind === "expense" && !buds.some((b) => b.category === c.name));
    return (
      <>
        {head}
        <Alert kind="inf" icon="info">Budget period: <b>{monthLabel(MONTH, true)}</b>. Status uses text and icons: On track (&lt; 80%), Near limit (80–100%), Over budget (&gt; 100%).</Alert>
        <div className="stats sec"><Stat label="Total budget" value={rp(bt)} /><Stat label="Spent" value={rp(bs)} /><Stat label="Remaining" value={rp(bt - bs)} /></div>
        <section className="w" aria-label="Budget by category">
          <div className="list">
            {buds.map((b) => {
              const sp = spentInCategory(data.transactions, b.category, MONTH);
              const p = budgetPercent(sp, b.amount), st = budgetStatus(p);
              return (
                <div className="li" key={b.category} style={{ flexDirection: "column", alignItems: "stretch", gap: 6, padding: "12px 6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <b>{b.category}</b>
                    <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <BudgetBadge status={st} />
                      <button type="button" className="ibtn" onClick={() => d.budgetDialog(b.category)} aria-label={`Edit ${b.category} budget`}><Icon name="edit" size={16} /></button>
                    </span>
                  </div>
                  <ProgressBar label={`${b.category} spending`} pct={p} kind={st.level === "melebihi" ? "er" : st.level === "hampir" ? "wn" : ""} />
                  <div className="s">{rp(sp)} of {rp(b.amount)} ({Math.round(p)}%) · {b.amount - sp >= 0 ? `${rp(b.amount - sp)} left` : `${rp(sp - b.amount)} over`}</div>
                </div>
              );
            })}
          </div>
          {free.length > 0 && <button type="button" className="btn dash" style={{ marginTop: 8 }} onClick={() => d.budgetDialog()}><Icon name="plus" size={15} /> Set a budget for another category ({free.length})</button>}
        </section>
      </>
    );
  }

  return (
    <>
      {head}
      <div className="fbar" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={() => d.categoryDialog(true)}><Icon name="plus" size={15} /> Subcategory</button>
        <button type="button" className="btn pri" onClick={() => d.categoryDialog()}><Icon name="plus" size={15} /> Category</button>
      </div>
      <p className="sub" style={{ marginBottom: 10 }}>Essential, Fixed and Debt flags on expense categories feed <b>Financial Health</b>: essential vs discretionary spending, fixed bills in projections, and debt payments vs income.</p>
      <div className="cols">
        {(["expense", "income"] as const).map((k) => {
          const cs = data.categories.filter((c) => c.kind === k);
          return (
            <Widget key={k} title={k === "expense" ? "Expense categories" : "Income categories"} sub={`${cs.length} ${cs.length === 1 ? "category" : "categories"}`}>
              <div className="list">
                {cs.map((c) => (
                  <div className="li" key={c.name} style={{ alignItems: "flex-start" }}>
                    <div className="grow">
                      <b>{c.name}</b>
                      <div className="chips" style={{ marginTop: 5 }}>
                        {c.subcategories.map((s) => <span className="chip" key={s}>{s}</span>) }
                        {!c.subcategories.length && <span className="sub">No subcategories</span>}
                      </div>
                    </div>
                    {k === "expense" && (
                      <div className="flags" role="group" aria-label={`${c.name} flags for Financial Health`}>
                        {([["essential", "Essential"], ["fixed", "Fixed"], ["debt", "Debt"]] as const).map(([flag, lb]) => (
                          <label className="chk" key={flag}>
                            <input type="checkbox" checked={c[flag]} onChange={async (e) => { try { await repos.categories.update(c.name, { [flag]: e.target.checked }); await refresh(); } catch (err) { toast(userMessage(err), "alert"); } }} />
                            {lb}
                          </label>
                        ))}
                      </div>
                    )}
                    <button type="button" className="ibtn" aria-label={`Delete category ${c.name}`} onClick={() => {
                      const n = data.transactions.filter((x) => x.category === c.name).length;
                      const hasBud = data.budgets.some((b) => b.category === c.name);
                      if (n || hasBud) { toast(`"${c.name}" cannot be deleted: used by ${n} ${n === 1 ? "transaction" : "transactions"}${hasBud ? " and one budget" : ""}.`, "alert"); return; }
                      dlg.confirm("Delete category?", <>Category <b>{c.name}</b> is unused and will be deleted.</>, "Delete", async () => { await repos.categories.remove(c.name); await refresh(); });
                    }}><Icon name="trash" size={16} /></button>
                  </div>
                ))}
              </div>
            </Widget>
          );
        })}
      </div>
    </>
  );
}
