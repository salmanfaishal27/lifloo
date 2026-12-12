"use client";

import { BillStatusBadge, Badge } from "@/components/ui/badge";
import { Empty, PageHead, Phase2Note, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { addDays, billStatus, isValidDate, parseAmount, rp, type Bill } from "@/lib/domain";

export function CommitmentsView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const bs = [...data.bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const un = data.bills.filter((b) => !b.paid);
  const sub = data.bills.filter((b) => b.subscription && b.frequency === "Monthly").reduce((a, b) => a + b.amount, 0);

  function newBill() {
    dlg.open({
      title: "New bill", submit: "Save", initial: { n: "", amt: "", due: addDays(today, 7), freq: "Monthly" },
      render: () => (
        <>
          <TextField name="n" label="Bill / subscription name" req />
          <div className="row2">
            <TextField name="amt" label="Amount (Rp)" req num />
            <TextField name="due" label="Due date" type="date" req />
          </div>
          <SelectField name="freq" label="Frequency" options={["One-time", "Monthly", "Quarterly", "Yearly"]} />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Name is required.";
        const a = parseAmount(d.amt);
        if (isNaN(a) || a <= 0) e.amt = "Amount must be greater than 0.";
        if (!isValidDate(String(d.due))) e.due = "Invalid date.";
        if (Object.keys(e).length) return e;
        await repos.bills.create({ name: String(d.n).trim(), amount: Math.round(a), dueDate: String(d.due), frequency: d.freq as Bill["frequency"], paid: false });
        await refresh();
        toast("Bill saved");
      },
    });
  }

  async function togglePaid(b: Bill) {
    await repos.bills.update(b.id, { paid: !b.paid, paidOn: b.paid ? undefined : today });
    await refresh();
    toast(!b.paid ? `Marked as paid: ${b.name}` : "Payment undone");
  }

  return (
    <>
      <PageHead sub="Bills and subscriptions with due dates and payment status.">
        <button type="button" className="btn pri keep" onClick={newBill}><Icon name="plus" size={15} /><span className="lb">New bill</span></button>
      </PageHead>
      <Phase2Note>Unpaid bills also appear on the Overview.</Phase2Note>
      <div className="stats sec">
        <Stat label="Unpaid" value={rp(un.reduce((a, b) => a + b.amount, 0))} />
        <Stat label="Overdue" value={`${data.bills.filter((b) => billStatus(b, today) === "Overdue").length} ${data.bills.filter((b) => billStatus(b, today) === "Overdue").length === 1 ? "bill" : "bills"}`} />
        <Stat label="Monthly subscriptions" value={rp(sub)} />
      </div>
      {!bs.length && (
        <Empty>
          <p style={{ marginBottom: 10 }}>No bills or subscriptions yet. Add the ones that recur so due dates are never missed.</p>
          <button type="button" className="btn pri" onClick={newBill}><Icon name="plus" size={15} /> Add your first bill</button>
        </Empty>
      )}
      <section className="w" aria-label="Bill list">
        <div className="list">
          {bs.map((b) => (
            <div className="li" key={b.id} style={{ flexWrap: "wrap" }}>
              <span style={{ width: 34, height: 34, borderRadius: 11, background: "#251d31", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}><Icon name="receipt" size={17} /></span>
              <div className="grow" style={{ minWidth: 160 }}>
                <div className="t">{b.name}{b.subscription && <> <Badge kind="mu">Subscription</Badge></>}</div>
                <div className="s">Due {fmt(b.dueDate)} · {b.frequency}{b.paid ? ` · paid ${fmt(b.paidOn)}` : ""}</div>
              </div>
              <b>{rp(b.amount)}</b>
              <BillStatusBadge value={billStatus(b, today)} />
              <button type="button" className="btn sm" onClick={() => togglePaid(b)}>{b.paid ? "Undo payment" : "Mark as paid"}</button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
