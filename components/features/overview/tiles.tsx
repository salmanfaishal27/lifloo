"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { LoanNote } from "@/components/features/finance/loan-note";
import {
  budgetPercent, computeNetWorth, dueLabel, hasCheckin, isScheduled, loanTotals, monthRange, rp, spentInCategory, sumByKind, totalBalance,
} from "@/lib/domain";

/** Ring gauge; `total` 0 = belum ada data, tampil "–" (bukan 0% palsu). */
function Ring({ value, total, color, icon, text }: { value: number; total: number; color: string; icon: IconName; text?: string }) {
  const pct = total > 0 ? Math.min(100, (value / total) * 100) : 0;
  return (
    <svg viewBox="0 0 80 80" width="84" height="84" aria-hidden="true">
      <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="6" />
      {pct > 0 && <circle cx="40" cy="40" r="34" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" pathLength="100" strokeDasharray={`${pct} 100`} transform="rotate(-90 40 40)" />}
      <g transform="translate(32 17)" style={{ color }}><Icon name={icon} size={16} /></g>
      <text x="40" y="53" textAnchor="middle" fill="currentColor" fontSize="15" fontWeight="700">{total > 0 ? (text ?? `${value}/${total}`) : "–"}</text>
    </svg>
  );
}

function Tile({ href, cap, label, wide, grad, children }: { href: string; cap: string; label: string; wide?: boolean; grad?: boolean; children: ReactNode }) {
  return (
    <Link prefetch={false} href={href} className={`tl ${wide ? "wide" : ""}`} aria-label={`${cap}: ${label}`}>
      <span className={`box ${grad ? "grad" : ""}`}>{children}</span>
      <span className="cap">{cap}</span>
    </Link>
  );
}

function Spark({ values }: { values: number[] }) {
  const lo = Math.min(...values), span = Math.max(...values) - lo || 1;
  const pts = values.map((v, i) => `${(i * 200) / (values.length - 1)},${44 - ((v - lo) / span) * 40}`).join(" ");
  return (
    <svg viewBox="0 0 200 48" preserveAspectRatio="none" width="100%" height="48" aria-hidden="true">
      <polygon points={`0,48 ${pts} 200,48`} fill="rgba(84,200,240,.16)" />
      <polyline points={pts} fill="none" stroke="#54c8f0" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Ringkasan ala widget macOS. Hanya angka yang sudah dihitung aplikasi; tanpa metrik karangan. */
export function OverviewTiles({ inbox }: { inbox: boolean }) {
  const { data, today, month, fmt, checkinSet } = useApp();
  const due = data.tasks.filter((t) => t.dueDate === today);
  const dueDone = due.filter((t) => t.status === "Done").length;
  const sched = data.habits.filter((h) => !h.archived && isScheduled(h, today));
  const checked = sched.filter((h) => hasCheckin(h, today, checkinSet)).length;
  const inboxDone = data.inbox.filter((x) => x.done).length;
  const buds = data.budgets.filter((b) => b.month === month);
  const budget = buds.reduce((a, b) => a + b.amount, 0);
  const used = buds.reduce((a, b) => a + spentInCategory(data.transactions, b.category, month), 0);
  const range = monthRange(month);
  const nw = useMemo(() => computeNetWorth({ accounts: data.accounts, transactions: data.transactions, assets: data.assets, debts: data.debts, today, history: data.history }),
    [data.accounts, data.transactions, data.assets, data.debts, today, data.history]);
  const bill = data.bills.filter((b) => !b.paid).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const billDue = bill ? dueLabel(bill.dueDate, false, today, data.workspace.prefs.dateFormat) : "";
  const money = (label: string, value: string, sub: string) => (
    <Tile href="/finance" cap={label} label={`${value}, ${sub}`} wide><b>{value}</b><small>{sub}</small></Tile>
  );

  return (
    <>
      <h2 className="shead"><Icon name="zap" size={16} />Today</h2>
      <div className="tiles">
        <Tile href="/activities" cap="Tasks due" label={due.length ? `${dueDone} of ${due.length} done` : "none today"}><Ring value={dueDone} total={due.length} color="#4ade80" icon="tasks" /></Tile>
        <Tile href="/habits" cap="Habits" label={sched.length ? `${checked} of ${sched.length} checked in` : "none scheduled"}><Ring value={checked} total={sched.length} color="#ff9f43" icon="flame" /></Tile>
        {inbox && <Tile href="#inbox" cap="Inbox" label={data.inbox.length ? `${inboxDone} of ${data.inbox.length} processed` : "empty"}><Ring value={inboxDone} total={data.inbox.length} color="#4fd8ee" icon="check" /></Tile>}
        <Tile href="/finance" cap="Budget used" label={budget ? `${Math.round(budgetPercent(used, budget))}%` : "no budget set"}><Ring value={used} total={budget} text={`${Math.round(budgetPercent(used, budget))}%`} color="#4aa8ff" icon="wallet" /></Tile>
        <Tile href="/commitments" cap="Next bill" label={bill ? `${bill.name}, ${rp(bill.amount)}, ${billDue}` : "none unpaid"} wide grad>
          {bill ? <><b>{rp(bill.amount)}</b><small>{bill.name} · {billDue}</small></> : <><b>All clear</b><small>No unpaid bills · {fmt(today)}</small></>}
        </Tile>
      </div>
      <h2 className="shead"><Icon name="wallet" size={16} />Money</h2>
      <div className="tiles">
        {money("Total balance", rp(totalBalance(data.accounts, data.transactions)), "All active accounts")}
        {money("Income", rp(sumByKind(data.transactions, "income", range)), "This month")}
        {money("Expenses", rp(sumByKind(data.transactions, "expense", range)), "This month")}
        {nw.accountCount > 0 && nw.trend.length >= 2 && (
          <Tile href="/finance" cap="Net worth trend" label={rp(nw.netWorth)} wide>
            {/* tanpa utang angkanya sama dengan Total balance: jangan diulang */}
            {nw.debtCount > 0 && <small>{rp(nw.netWorth)}</small>}<Spark values={nw.trend.map((p) => p.total)} />
          </Tile>
        )}
      </div>
      <LoanNote x={loanTotals(data.transactions, range)} />
    </>
  );
}
