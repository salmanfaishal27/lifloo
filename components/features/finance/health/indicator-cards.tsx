import type { ReactNode } from "react";
import { Alert, Chip } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { LoanNote } from "../loan-note";
import { StatusBadge, Meter, dayLabel, rangeLabel } from "./shared";
import {
  addDays, pc, rp, rpr, type HealthReport, type IndicatorKey, type IndicatorStatus, type NoData, type TrendRow,
} from "@/lib/domain";

type Wrapped = { id: string; name: string; status: IndicatorStatus | "info"; badgeLabel?: string; period: string; source: string; how: { formula: string; note: string }; children: ReactNode };

function Card({ id, name, status, badgeLabel, period, source, how, children }: Wrapped) {
  return (
    <article className="ic" id={`ind-${id}`} aria-labelledby={`h-${id}`} tabIndex={-1}>
      <h3 id={`h-${id}`}><span>{name}</span><StatusBadge status={status} label={badgeLabel} /></h3>
      {children}
      <div className="meta"><Icon name="cal" size={12} /> {period} · {source}</div>
      <details className="how">
        <summary><Icon name="chd" size={14} /> How it&apos;s calculated</summary>
        <p><code>{how.formula}</code></p>
        <p>{how.note}</p>
        <p><b>Period:</b> {period}<br /><b>Data used:</b> {source}</p>
      </details>
    </article>
  );
}

const NoDataBody = ({ x, unlock }: { x: NoData; unlock: string }) => (
  <>
    <div className="val">–</div>
    <div className="tgt">{x.reason}</div>
    <div className="meta">To unlock: {unlock}</div>
  </>
);

function TrendLine({ r }: { r: TrendRow }) {
  const badge = r.kind === "up" ? <span className="bdg b-wn"><Icon name="up" size={13} />Up {pc(r.changePct ?? 0)}</span>
    : r.kind === "down" ? <span className="bdg b-ok"><Icon name="down" size={13} />Down {pc(Math.abs(r.changePct ?? 0))}</span>
    : r.kind === "new" ? <span className="bdg b-in"><Icon name="plus" size={13} />New this month</span>
    : <span className="bdg b-mu"><Icon name="eq" size={13} />Steady</span>;
  return (
    <div className="catrow">
      <span className="n">{r.name}</span><span>{badge}</span>
      <span className="s">{rp(r.mtd)} now vs {rp(r.prev)} last month{r.diff ? ` (${r.diff > 0 ? "+" : "−"}${rp(Math.abs(r.diff))})` : ""}</span>
    </div>
  );
}

/** Sembilan kartu indikator. Setiap kartu menampilkan angka, ambang, periode dan sumber data (FR-ANA-002). */
export function IndicatorCards({ report }: { report: HealthReport }) {
  const { indicators: ind, thresholds: c, period: p } = report;
  const P30 = rangeLabel(p.rollingStart, p.today);
  const MTD = rangeLabel(p.monthStart, p.today);
  const out: ReactNode[] = [];

  {
    const x = ind.savings;
    out.push(
      <Card key="savings" id="savings" name="Savings rate" status={x.status} period={`Last 30 days · ${P30}`} source="Transactions (income and expenses; transfers and loans excluded)"
        how={{ formula: "(income − expenses) ÷ income × 100", note: `Income ${rp(x.status === "no-data" ? 0 : x.income)}, expenses ${rp(x.status === "no-data" ? 0 : x.expenses)}. Loans given and repaid are not counted. Shared costs repaid are not income; they lower expenses.` }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock={`record income and daily expenses for ${c.minDays} days`} /> : (
          <>
            <div className="val">{pc(x.rate, 1)} <small>of income kept</small></div>
            <Meter label="Savings rate" pct={(x.rate / 40) * 100} status={x.status} marks={[[(c.saveRisk / 40) * 100, `${c.saveRisk}%`], [(c.saveGood / 40) * 100, `${c.saveGood}%`]]} />
            <div className="tgt">On track at {c.saveGood}% or more · at risk below {c.saveRisk}%</div>
            <div className="meta">{rp(x.saved)} kept from {rp(x.income)} income</div>
            <LoanNote x={x.loans} />
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.emergency;
    out.push(
      <Card key="emergency" id="emergency" name="Emergency fund coverage" status={x.status} period="Balances today · average of the last 3 full months"
        source="Accounts (Emergency fund) + transactions"
        how={{ formula: "emergency balance ÷ average monthly expenses", note: "Average of the last 3 complete months (fewer if you have fewer, minimum 1). Loans given and repaid are not counted; shared costs repaid lower the total." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock="mark an account as Emergency fund and record a full month of spending" /> : (
          <>
            <div className="val">{x.months.toFixed(1)} <small>months of spending</small></div>
            <Meter label="Emergency fund coverage" pct={(x.months / c.emTarget) * 100} status={x.status} marks={[[(c.emRisk / c.emTarget) * 100, `${c.emRisk} mo`], [100, `${c.emTarget} mo`]]} />
            <div className="tgt">Target {c.emTarget} months (adjustable) · at risk below {c.emRisk}</div>
            <div className="meta">{rp(x.balance)} saved ÷ {rp(x.avgMonthly)} average monthly spending</div>
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.budget;
    out.push(
      <Card key="budget" id="budget" name="Budget adherence" status={x.status} period={`${MTD} (month to date)`} source="Budgets + transactions"
        how={{ formula: "category spent ÷ category budget × 100; pace = spent ÷ days elapsed × days in month", note: "Fixed categories (bills, rent) use spent + unpaid bills due this month instead of pace. Shared costs repaid are not taken off a budget, because the record does not say which category they belong to." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock="set a monthly budget" /> : (
          <>
            <div className="val">{x.safe} <small>of {x.total} categories safe</small></div>
            <div className="chips">
              <Chip icon="check">{x.safe} safe</Chip>
              <Chip icon="alert">{x.near.length + x.pace.length} near limit / on pace to exceed</Chip>
              <Chip icon="stop">{x.over.length} over</Chip>
            </div>
            <div className="tgt">Safe under {c.budNear}% · near limit {c.budNear}–100% · over above 100%. Pace flag above {c.budPace}% projected.</div>
            <div className="meta">{rp(x.totalSpent)} spent of {rp(x.totalBudget)} total budget ({pc(x.usedPct)})</div>
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.cash;
    out.push(
      <Card key="cash" id="cash" name="Cash vs upcoming bills" status={x.status} period={`${dayLabel(p.today)} → ${dayLabel(x.horizon, true)}`} source="Accounts (spendable) + unpaid bills"
        how={{ formula: `spendable balance ÷ unpaid bills due within ${c.billDays} days`, note: "Spendable = accounts with purpose Spendable; Emergency fund and other accounts are excluded. Overdue bills count." }}>
        <div className="val">{x.billsDue ? `${x.ratio.toFixed(1)}×` : "No bills"} <small>{x.billsDue ? "cover of bills due" : `due in ${c.billDays} days`}</small></div>
        {x.billsDue > 0 && <Meter label="Cash cover" pct={(Math.min(x.ratio, 3) / 3) * 100} status={x.status} marks={[[(c.cashRisk / 3) * 100, `${c.cashRisk}×`], [(c.cashGood / 3) * 100, `${c.cashGood}×`]]} />}
        <div className="tgt">On track at {c.cashGood}× or more · at risk below {c.cashRisk}× (cash cannot cover the bills)</div>
        <div className="meta">
          {rp(x.spendable)} spendable − {rp(x.billsDue)} bills due in {c.billDays} days = <b>{rp(x.left)}</b>
          {x.daysOfSpending !== null && x.left > 0 ? ` · about ${Math.round(x.daysOfSpending)} days of everyday spending` : ""}
          {x.laterTotal ? ` · another ${rp(x.laterTotal)} due later` : ""}
        </div>
      </Card>,
    );
  }
  {
    const x = ind.balance;
    const row = (label: string, value: string) => <div className="met"><dt>{label}</dt><dd>{value}</dd></div>;
    out.push(
      <Card key="balance" id="balance" name="Total balance after debts" status={x.status} period={`Balances today · bills due by ${dayLabel(ind.cash.horizon, true)}`}
        source="All active accounts + debts + unpaid bills + transactions"
        how={{ formula: "(all balances − debts − upcoming bills) ÷ average monthly expenses", note: "Average of the last 3 complete months (fewer if you have fewer, minimum 1). Loans given and repaid are not counted; shared costs repaid lower the total. Overdue bills count. When debts are subtracted, bills in debt categories are left out so an installment is not counted twice. Estimated asset values are not included." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock="add an account and record a full month of spending" /> : (
          <>
            {x.months !== null && x.real > 0
              ? <div className="val">{x.months.toFixed(1)} <small>months of spending</small></div>
              : <div className="val">{rp(x.real)} <small>after debts and bills</small></div>}
            {x.months !== null && <Meter label="Total balance after debts and bills" pct={(x.months / (c.balGood * 2)) * 100} status={x.status} marks={[[(c.balRisk / (c.balGood * 2)) * 100, `${c.balRisk} mo`], [50, `${c.balGood} mo`]]} />}
            <div className="tgt">On track at {c.balGood} months or more · at risk below {c.balRisk}, or when nothing is left</div>
            <dl className="sumup">
              {row("All balances", rp(x.total))}
              {row("Minus debts", x.debts === null ? "Not included" : rp(x.debts))}
              {row("Minus upcoming bills", rp(x.bills))}
              {row("Real balance", rp(x.real))}
            </dl>
            {x.debts === null && <Alert kind="wn"><b>Debts are not included</b> because they could not be loaded. The real balance may be lower.</Alert>}
            {x.skippedBills > 0 && <div className="meta">{rp(x.skippedBills)} of debt bills is already part of your debts, so it is not subtracted again.</div>}
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.debt;
    out.push(
      <Card key="debt" id="debt" name="Debt payments vs income" status={x.status} period={`Last 30 days · ${P30}`} source="Transactions in categories flagged as debt"
        how={{ formula: "debt & installment payments ÷ income × 100", note: "Payments come from categories flagged “Debt or installment payment” in Finance › Categories." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock={`record income for ${c.minDays} days`} /> : (
          <>
            <div className="val">{pc(x.pct, 1)} <small>of income</small></div>
            <Meter label="Debt payments" pct={(x.pct / 50) * 100} status={x.status} marks={[[(c.debtWatch / 50) * 100, `${c.debtWatch}%`], [(c.debtRisk / 50) * 100, `${c.debtRisk}%`]]} />
            <div className="tgt">On track up to {c.debtWatch}% · at risk above {c.debtRisk}%</div>
            <div className="meta">{x.debt ? `${rp(x.debt)} in installments and debt payments` : "No debt payments recorded"}</div>
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.essential;
    out.push(
      <Card key="essential" id="essential" name="Essential vs discretionary" status={x.status} period={`Last 30 days · ${P30}`} source="Transactions + category flags (Essential / Discretionary)"
        how={{ formula: "essential spending ÷ income × 100", note: "Which categories are essential is set in Finance › Categories." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock={`record income for ${c.minDays} days`} /> : (
          <>
            <div className="val">{pc(x.pct)} <small>of income goes to essentials</small></div>
            {x.total > 0 && (
              <div className="split2" role="img" aria-label={`Spending split: ${Math.round((x.essential / x.total) * 100)} percent essential, ${Math.round((x.discretionary / x.total) * 100)} percent discretionary`}>
                <i className="sp-e" style={{ width: `${(x.essential / x.total) * 100}%` }} /><i className="sp-d" style={{ width: `${(x.discretionary / x.total) * 100}%` }} />
              </div>
            )}
            <div className="chips">
              <Chip icon="home">Essential {rp(x.essential)} ({x.total ? pc((x.essential / x.total) * 100) : "0%"} of spending)</Chip>
              <Chip icon="spark">Discretionary {rp(x.discretionary)} ({x.total ? pc((x.discretionary / x.total) * 100) : "0%"})</Chip>
              {x.shared > 0 && <Chip icon="swap">Shared costs repaid {rp(-x.shared)}</Chip>}
            </div>
            <div className="tgt">On track up to {c.essWatch}% of income · at risk above {c.essRisk}%</div>
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.projection;
    out.push(
      <Card key="projection" id="projection" name="Projected month-end spending" status={x.status} period={`${rangeLabel(p.monthStart, p.monthEnd)} (projected)`} source="Transactions + budgets + unpaid bills"
        how={{ formula: "Σ variable: spent ÷ days elapsed × days in month;  Σ fixed: spent + unpaid bills due this month", note: "Compared against the sum of budgets. Needs at least 7 days into the month." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock="set budgets and record spending for a week" /> : (
          <>
            <div className="val">{rpr(x.projected, 10_000)} <small>projected</small></div>
            <Meter label="Projected spending" pct={(Math.min(x.pct, 150) / 150) * 100} status={x.status} marks={[[(c.projWatch / 150) * 100, `${c.projWatch}%`], [(c.projRisk / 150) * 100, `${c.projRisk}%`]]} />
            <div className="tgt">{pc(x.pct)} of the {rp(x.budget)} total budget · on track up to {c.projWatch}% · at risk above {c.projRisk}%</div>
            <div className="meta">{x.gap > 0 ? `About ${rpr(x.gap)} over budget at the current pace.` : `About ${rpr(-x.gap)} under budget at the current pace.`}</div>
          </>
        )}
      </Card>,
    );
  }
  {
    const x = ind.trend;
    const prevEnd = addDays(p.monthStart, -1);
    const prevStart = `${prevEnd.slice(0, 7)}-01`;
    const same = addDays(prevStart, p.daysElapsed - 1);
    const prevTo = same < prevEnd ? same : prevEnd;
    out.push(
      <Card key="trend" id="trend" name="Spending trend vs last month" status={x.status === "no-data" ? "no-data" : "info"} badgeLabel={x.status === "no-data" ? undefined : "For information"}
        period={`${MTD} vs ${rangeLabel(prevStart, prevTo)}`} source="Transactions"
        how={{ formula: "(spent this month − spent same days last month) ÷ last month × 100", note: "Fixed bills are left out; they rarely change month to month. Does not change the overall status." }}>
        {x.status === "no-data" ? <NoDataBody x={x} unlock="one previous month of records" /> : (
          <>
            <div className="tgt">Same {p.daysElapsed} days compared. Flagged up at +{c.trendPct}% and at least {rp(c.trendMin)}. Does not change the overall status.</div>
            <div>{x.rows.slice(0, 6).map((r) => <TrendLine key={r.name} r={r} />)}</div>
          </>
        )}
      </Card>,
    );
  }
  return <div className="ind">{out}</div>;
}

export const INDICATOR_NAMES: Record<IndicatorKey, string> = {
  savings: "Savings rate", emergency: "Emergency fund", budget: "Budget adherence", cash: "Cash vs bills", balance: "Total balance",
  debt: "Debt payments", essential: "Essential spending", projection: "Projected spending",
};

/** Nilai ringkas satu indikator (baris "Why this status" dan kartu Overview). */
export function indicatorValue(report: HealthReport, k: IndicatorKey): string {
  const x = report.indicators[k];
  if (x.status === "no-data") return "No data";
  switch (k) {
    case "savings": return pc((x as { rate: number }).rate, 1);
    case "debt": return pc((x as { pct: number }).pct, 1);
    case "essential": case "projection": return pc((x as { pct: number }).pct);
    case "emergency": return `${(x as { months: number }).months.toFixed(1)} months`;
    case "balance": { const y = x as { months: number | null; real: number }; return y.months !== null && y.real > 0 ? `${y.months.toFixed(1)} months` : rp(y.real); }
    case "cash": { const y = report.indicators.cash; return y.billsDue ? `${y.ratio.toFixed(1)}×` : "No bills"; }
    case "budget": { const y = report.indicators.budget; return y.status === "no-data" ? "" : `${y.over.length} over · ${y.near.length + y.pace.length} near`; }
  }
}
