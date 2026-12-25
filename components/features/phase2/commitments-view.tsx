"use client";

import { BillStatusBadge, Badge } from "@/components/ui/badge";
import { Empty, PageHead, Phase2Note, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { activeAccounts, accountBalance, addDays, billNextDue, billStatus, isValidDate, parseAmount, rp, type Bill } from "@/lib/domain";
import { newUuid } from "@/lib/uuid";

export function CommitmentsView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const bs = [...data.bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const un = data.bills.filter((b) => !b.paid);
  const sub = data.bills.filter((b) => b.subscription && b.frequency === "Monthly").reduce((a, b) => a + b.amount, 0);

  const expenseCats = data.categories.filter((c) => c.kind === "expense").map((c) => c.name);

  function newBill() {
    dlg.open({
      title: "New bill", submit: "Save", initial: { n: "", amt: "", due: addDays(today, 7), freq: "Monthly", cat: expenseCats[0] ?? "" },
      render: () => (
        <>
          <TextField name="n" label="Bill / subscription name" req />
          <div className="row2">
            <TextField name="amt" label="Amount (Rp)" req num />
            <TextField name="due" label="Due date" type="date" req />
          </div>
          <SelectField name="freq" label="Frequency" options={["One-time", "Monthly", "Quarterly", "Yearly"]} />
          <SelectField name="cat" label="Expense category" options={[["", "— Choose —"], ...expenseCats]} hint="Required to pay the bill: the payment is recorded as an expense in this category." />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Name is required.";
        const a = parseAmount(d.amt);
        if (isNaN(a) || a <= 0) e.amt = "Amount must be greater than 0.";
        if (!isValidDate(String(d.due))) e.due = "Invalid date.";
        if (Object.keys(e).length) return e;
        await repos.bills.create({ name: String(d.n).trim(), amount: Math.round(a), dueDate: String(d.due), frequency: d.freq as Bill["frequency"], paid: false, ...(d.cat ? { category: String(d.cat) } : {}) });
        await refresh();
        toast("Bill saved");
      },
    });
  }

  /** Bayar: satu transaksi pengeluaran terhubung + tagihan lunas (+ periode berikutnya bila berulang), atomik di database. */
  function payBill(b: Bill) {
    const accounts = activeAccounts(data.accounts);
    const opId = newUuid();   // dibuat SEKALI saat dialog dibuka: klik ganda / coba lagi tidak membayar dua kali
    if (!accounts.length) { toast("Add an account first (Finance) to pay a bill from.", "alert"); return; }
    dlg.open({
      title: `Pay ${b.name}`, submit: `Pay ${rp(b.amount)}`,
      initial: { acc: (accounts.find((a) => a.purpose === "spendable") ?? accounts[0]).id, on: today, cat: b.category ?? expenseCats[0] ?? "" },
      render: (f) => {
        const acc = accounts.find((a) => a.id === f.str("acc"));
        const next = billNextDue(b.frequency, b.dueDate);
        return (
          <>
            <p style={{ marginBottom: 12, color: "#e4e2d8" }}>
              Records an expense of <b>{rp(b.amount)}</b> and marks the bill as paid.
              {next ? <> The next bill is created for <b>{fmt(next)}</b>.</> : null}
            </p>
            <SelectField name="acc" label="Pay from account" options={accounts.map((a): [string, string] => [a.id, `${a.name} · ${rp(accountBalance(a, data.transactions))}`])} />
            <TextField name="on" label="Payment date" type="date" />
            {!b.category && <SelectField name="cat" label="Expense category" options={[["", "— Choose —"], ...expenseCats]} hint="This bill has no category yet; it is saved on the bill before paying." />}
            {acc && accountBalance(acc, data.transactions) < b.amount && <p className="sub" role="status" style={{ marginTop: 4 }}>This account&apos;s balance is lower than the bill amount.</p>}
          </>
        );
      },
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!d.acc) e.acc = "Choose an account.";
        if (!isValidDate(String(d.on))) e.on = "Invalid date.";
        else if (String(d.on) > today) e.on = "The payment date cannot be in the future.";
        if (!b.category && !d.cat) e.cat = "Choose an expense category.";
        if (Object.keys(e).length) return e;
        if (!b.category) await repos.bills.update(b.id, { category: String(d.cat) });
        const r = await repos.bills.pay(b.id, { accountId: String(d.acc), paidOn: String(d.on), opId });
        await refresh();
        const nb = r.nextBillId ? (await repos.bills.list()).find((x) => x.id === r.nextBillId) : undefined;
        toast(`Paid ${b.name} (${rp(b.amount)}) from ${acc(accounts, String(d.acc))}.${nb ? ` Next bill due ${fmt(nb.dueDate)}.` : ""}`);
      },
    });
  }
  const acc = (accounts: { id: string; name: string }[], id: string) => accounts.find((a) => a.id === id)?.name ?? "account";

  function undoPayment(b: Bill) {
    dlg.confirm("Undo payment?", <>The payment transaction for <b>{b.name}</b> will be archived (your balance goes back up) and the bill becomes unpaid again. The auto-created next bill is archived too, unless it was already paid or changed.</>, "Undo payment", async () => {
      const r = await repos.bills.unpay(b.id);
      await refresh();
      toast(r.undone ? `Payment undone: ${b.name}${r.nextBillArchived ? " (next period removed)" : ""}` : `${b.name} was not paid`);
    });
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
              <span style={{ width: 34, height: 34, borderRadius: 11, background: "rgba(255,255,255,.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}><Icon name="receipt" size={17} /></span>
              <div className="grow" style={{ minWidth: 160 }}>
                <div className="t">{b.name}{b.subscription && <> <Badge kind="mu">Subscription</Badge></>}</div>
                <div className="s">Due {fmt(b.dueDate)} · {b.frequency}{b.paid ? ` · paid ${fmt(b.paidOn)}` : ""}</div>
              </div>
              <b>{rp(b.amount)}</b>
              <BillStatusBadge value={billStatus(b, today)} />
              {b.paid
                ? <button type="button" className="btn sm" onClick={() => undoPayment(b)}>Undo payment</button>
                : <button type="button" className="btn sm pri" onClick={() => payBill(b)}>Pay</button>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
