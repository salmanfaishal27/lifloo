"use client";

import { useCallback } from "react";
import { Alert } from "@/components/ui/blocks";
import { CheckField, SelectField, TextField, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import {
  ACCOUNT_PURPOSES, accountBalance, defaultPurpose, isValidDate, monthLabel, monthOf, parseAmount, reconcile, rp, spentInCategory,
  type Account, type AccountPurpose, type AccountType, type Transaction,
} from "@/lib/domain";
import { UNCATEGORIZED } from "@/lib/domain/category-rules";

const ACC_TYPES: AccountType[] = ["Bank", "Cash", "E-wallet", "Savings", "Investment"];
export const PURPOSE_LABELS: Record<AccountPurpose, string> = { spendable: "Spendable", emergency: "Emergency fund", other: "Other" };

/** Pilihan kategori opsional: kosong = Uncategorized (dikelompokkan belakangan). */
export const categoryOptions = (cats: { name: string }[]): [string, string][] =>
  [["", "Decide later"], ...cats.filter((c) => c.name !== UNCATEGORIZED).map((c): [string, string] => [c.name, c.name])];

export function useFinanceDialogs() {
  const { data, repos, refresh, today, month } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const accName = useCallback((id?: string) => data.accounts.find((a) => a.id === id)?.name ?? "?", [data.accounts]);
  const accOpts = useCallback((cur?: string): [string, string][] =>
    data.accounts.filter((a) => !a.archived || a.id === cur).map((a) => [a.id, a.name]), [data.accounts]);
  const catsOf = useCallback((k: "income" | "expense") => data.categories.filter((c) => c.kind === k), [data.categories]);

  /** `tx` = transaksi dari riwayat berhalaman (di luar jendela snapshot); tanpa itu dicari di snapshot. */
  function txDialog(id?: string, kind: "income" | "expense" = "expense", tx?: Transaction) {
    // Kunci idempotensi dibuat saat form dibuka: klik ganda / "coba lagi" memakai kunci yang sama.
    const opId = crypto.randomUUID();
    const ex = id ? (data.transactions.find((t) => t.id === id) ?? tx) : undefined;
    const inSnapshot = !ex || data.transactions.some((t) => t.id === ex.id);
    const k0 = (ex?.kind === "income" ? "income" : ex?.kind === "expense" ? "expense" : kind);
    dlg.open({
      title: ex ? "Edit transaction" : kind === "income" ? "Add income" : "Add expense",
      submit: ex ? "Save changes" : "Save transaction",
      initial: ex
        ? { type: k0, date: ex.date, amt: String(ex.amount), acc: ex.accountId, cat: ex.category === UNCATEGORIZED ? "" : ex.category, sub: ex.subcategory, note: ex.note }
        : { type: k0, date: today, amt: "", acc: accOpts()[0]?.[0] ?? "", cat: "", sub: "", note: "" },
      render: (f) => {
        const type = f.str("type") === "income" ? "income" : "expense";
        const cat = data.categories.find((c) => c.name === f.str("cat"));
        return (
          <>
            <SelectField name="type" label="Type" options={[["expense", "Expense"], ["income", "Income"]]}
              onValueChange={(_, ff) => ff.patch({ cat: "", sub: "" })} />
            <div className="row2">
              <TextField name="date" label="Date" type="date" req />
              <TextField name="amt" label="Amount (Rp)" req num placeholder="150000" hint="Numbers only, e.g. 150000 or 150,000" />
            </div>
            <SelectField name="acc" label="Account" req options={accOpts(ex?.accountId)} />
            <div className="row2">
              <SelectField name="cat" label="Category (optional)" options={categoryOptions(catsOf(type))} onValueChange={(_, ff) => ff.patch({ sub: "" })} />
              <SelectField name="sub" label="Subcategory" options={[["", "— None —"], ...(cat?.subcategories ?? [])]} />
            </div>
            <TextField name="note" label="Note" placeholder="Optional" />
          </>
        );
      },
      onSubmit: async (d) => {
        const e: Errors = {};
        const date = String(d.date), type = d.type === "income" ? "income" : "expense";
        if (!isValidDate(date)) e.date = "Invalid date. Use a valid date.";
        const a = parseAmount(d.amt);
        if (isNaN(a)) e.amt = "Amount is required and must be a number, e.g. 150000.";
        else if (a <= 0) e.amt = "Amount must be greater than 0. For money going out, choose the Expense type.";
        if (!d.acc) e.acc = "Select an account.";
        if (Object.keys(e).length) return e;
        const rec = { date, kind: type, amount: Math.round(a), accountId: String(d.acc), category: String(d.cat), subcategory: String(d.sub || ""), note: String(d.note).trim() } as const;
        const projected: Transaction[] = ex
          ? data.transactions.map((t) => (t.id === ex.id ? { ...t, ...rec, toAccountId: undefined } : t))
          : [...data.transactions, { id: "new", ...rec }];
        if (ex) await repos.transactions.update(ex.id, { ...rec, toAccountId: undefined });
        else await repos.transactions.create({ ...rec, opId });
        await refresh();
        const acc = data.accounts.find((x) => x.id === rec.accountId)!;
        // Transaksi lama (di luar jendela) tidak ada di snapshot: saldo pasti tampil di daftar akun setelah refresh, jangan tebak.
        if (!inSnapshot) { toast(`${type === "income" ? "Income" : "Expense"} of ${rp(rec.amount)} saved.`); return; }
        const bud = data.budgets.find((b) => b.category === rec.category && b.month === monthOf(rec.date));
        const extra = type === "expense" && bud ? ` · ${rec.category} budget ${Math.round((spentInCategory(projected, rec.category, monthOf(rec.date)) / bud.amount) * 100)}%` : "";
        toast(`${type === "income" ? "Income" : "Expense"} of ${rp(rec.amount)} saved. ${acc.name} balance: ${rp(accountBalance(acc, projected))}${extra}`);
      },
    });
  }

  function transferDialog() {
    const opId = crypto.randomUUID();
    const open = accOpts();
    dlg.open({
      title: "Transfer between accounts", submit: "Save transfer",
      initial: { date: today, from: open[0]?.[0] ?? "", to: open[1]?.[0] ?? open[0]?.[0] ?? "", amt: "", note: "" },
      render: () => (
        <>
          <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>Transfers are not counted as income or expenses.</Alert>
          <div className="row2">
            <SelectField name="from" label="From account" req options={accOpts()} />
            <SelectField name="to" label="To account" req options={accOpts()} />
          </div>
          <div className="row2">
            <TextField name="date" label="Date" type="date" req />
            <TextField name="amt" label="Amount (Rp)" req num />
          </div>
          <TextField name="note" label="Note" placeholder="Optional" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const from = String(d.from), to = String(d.to);
        if (!isValidDate(String(d.date))) e.date = "Invalid date.";
        const a = parseAmount(d.amt);
        const fromAcc = data.accounts.find((x) => x.id === from);
        if (isNaN(a) || a <= 0) e.amt = "Amount must be a number greater than 0.";
        else if (from !== to && fromAcc && a > accountBalance(fromAcc, data.transactions)) e.amt = `Insufficient balance in the source account (${rp(accountBalance(fromAcc, data.transactions))} available).`;
        if (from === to) e.to = "Destination account must differ from the source account.";
        if (Object.keys(e).length) return e;
        await repos.transactions.create({ date: String(d.date), kind: "transfer", amount: Math.round(a), accountId: from, toAccountId: to, category: "", subcategory: "", note: String(d.note).trim() || "Transfer", opId });
        await refresh();
        toast(`Transfer of ${rp(a)} saved: ${accName(from)} → ${accName(to)}`);
      },
    });
  }

  function accountDialog(id?: string) {
    const a: Account | undefined = id ? data.accounts.find((x) => x.id === id) : undefined;
    dlg.open({
      title: a ? "Edit account" : "Add account", submit: "Save",
      initial: a ? { name: a.name, type: a.type, purpose: a.purpose, open: String(a.trueOpeningBalance ?? a.openingBalance) } : { name: "", type: "Bank", purpose: "spendable", open: "0" },
      render: () => (
        <>
          <TextField name="name" label="Account name" req />
          <SelectField name="type" label="Type" options={ACC_TYPES} onValueChange={(v, ff) => { if (!a) ff.patch({ purpose: defaultPurpose(v as AccountType) }); }} />
          <SelectField name="purpose" label="Purpose" options={ACCOUNT_PURPOSES.map((p): [string, string] => [p, PURPOSE_LABELS[p]])}
            hint="Spendable counts toward paying bills. Emergency fund counts toward emergency coverage. Used by Financial Health." />
          <TextField name="open" label="Opening balance (Rp)" req num hint="Account balance = opening balance + related transactions." />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const name = String(d.name).trim();
        if (!name) e.name = "Account name is required.";
        else if (data.accounts.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) e.name = "Account name is already in use.";
        const o = parseAmount(d.open);
        if (isNaN(o) || o < 0) e.open = "Opening balance must be 0 or more.";
        if (Object.keys(e).length) return e;
        const rec = { name, type: d.type as AccountType, purpose: (ACCOUNT_PURPOSES.includes(d.purpose as AccountPurpose) ? d.purpose : "other") as AccountPurpose, openingBalance: Math.round(o) };
        if (a) await repos.accounts.update(a.id, rec);
        else await repos.accounts.create(rec);
        await refresh();
        toast("Account saved");
      },
    });
  }

  function budgetDialog(category?: string) {
    const existing = category ? data.budgets.find((b) => b.category === category && b.month === month) : undefined;
    const free = data.categories.filter((c) => c.kind === "expense" && !data.budgets.some((b) => b.category === c.name && b.month === month)).map((c) => c.name);
    dlg.open({
      title: category ? "Edit budget" : "Set budget", submit: "Save",
      initial: { cat: category ?? free[0] ?? "", amt: existing ? String(existing.amount) : "" },
      render: () => (
        <>
          {category
            ? <div className="fld"><span className="lbl">Category</span><b>{category}</b></div>
            : <SelectField name="cat" label="Category" req options={free} />}
          <div className="hint" style={{ marginBottom: 10 }}>Period: {monthLabel(month, true)}</div>
          <TextField name="amt" label="Budget (Rp)" req num />
        </>
      ),
      onSubmit: async (d): Promise<Errors | void> => {
        if (!d.cat) return { cat: "Select a category (create expense categories first)." };
        const a = parseAmount(d.amt);
        if (isNaN(a) || a <= 0) return { amt: "Budget must be a number greater than 0." };
        await repos.budgets.upsert({ month, category: String(d.cat), amount: Math.round(a) });
        await refresh();
        toast(`${d.cat} budget updated: ${rp(a)}`);
      },
    });
  }

  function categoryDialog(sub = false) {
    dlg.open({
      title: sub ? "Add subcategory" : "Add category", submit: "Save",
      initial: { t: "expense", name: "", c: data.categories[0]?.name ?? "", essential: "", fixed: "", debt: "" },
      render: () => (
        <>
          {sub
            ? <SelectField name="c" label="Parent category" options={data.categories.map((c): [string, string] => [c.name, `${c.name} (${c.kind === "income" ? "income" : "expense"})`])} />
            : <SelectField name="t" label="Type" options={[["expense", "Expense"], ["income", "Income"]]} />}
          <TextField name="name" label="Name" req />
          {!sub && (
            <fieldset style={{ border: 0, padding: 0, margin: "0 0 8px" }}>
              <legend className="lbl" style={{ marginBottom: 2 }}>Financial health flags (expense categories)</legend>
              <CheckField name="essential" label="Essential (a need, not a want)" />
              <CheckField name="fixed" label="Fixed (bills, rent, installments)" />
              <CheckField name="debt" label="Debt or installment payment" />
            </fieldset>
          )}
        </>
      ),
      onSubmit: async (d) => {
        const n = String(d.name).trim();
        if (!n) return { name: "Name is required." };
        if (sub) {
          const c = data.categories.find((x) => x.name === d.c)!;
          if (c.subcategories.some((x) => x.toLowerCase() === n.toLowerCase())) return { name: "Subcategory already exists." };
          await repos.categories.addSubcategory(c.name, n);
        } else {
          if (data.categories.some((x) => x.name.toLowerCase() === n.toLowerCase())) return { name: "Category already exists." };
          const isExp = d.t !== "income";
          await repos.categories.create({ name: n, kind: isExp ? "expense" : "income", subcategories: [], essential: isExp && d.essential === "1", fixed: isExp && d.fixed === "1", debt: isExp && d.debt === "1" });
        }
        await refresh();
        toast("Saved");
      },
    });
  }

  /**
   * Rekonsiliasi: pemilik mengisi saldo bank, aplikasi menampilkan selisih; penyesuaian (SATU transaksi) hanya dibuat setelah
   * langkah konfirmasi eksplisit. Kunci idempotensi `op` dibuat ulang tiap kali pemilik meninjau ulang; "coba lagi" memakai kunci yang sama.
   */
  function reconcileDialog(accountId: string) {
    const acc = data.accounts.find((a) => a.id === accountId);
    if (!acc || acc.archived) { toast("Archived accounts cannot be reconciled.", "alert"); return; }
    const app = accountBalance(acc, data.transactions);
    const calc = (raw: string) => { const b = parseAmount(raw); return Number.isFinite(b) && b >= 0 && Number.isInteger(b) ? reconcile(acc, data.transactions, b) : null; };
    dlg.open({
      title: `Reconcile ${acc.name}`, submit: "Create adjustment",
      initial: { bank: "", step: "input", op: "" },
      nofoot: (f) => f.str("step") !== "confirm",
      render: (f) => {
        const r = calc(f.str("bank"));
        if (f.str("step") === "confirm" && r?.adjustment) {
          const adj = r.adjustment;
          return (
            <>
              <Alert kind="wn" icon="alert" role="status" style={{ marginBottom: 12 }}>
                This will record <b>one {adj.kind} transaction of {rp(adj.amount)}</b> on <b>{acc.name}</b>, dated <b>{today}</b>, in the category <b>{adj.category}</b>.
                It counts as {adj.kind === "income" ? "income" : "an expense"} in your reports. Nothing is saved until you confirm.
              </Alert>
              <p className="sub" style={{ marginBottom: 8 }}>App balance {rp(r.appBalance)} → bank balance {rp(r.bankBalance)} (difference {r.difference > 0 ? "+" : "−"}{rp(Math.abs(r.difference))}).</p>
              {r.warn && <Alert kind="er" icon="alert" role="alert" style={{ marginBottom: 12 }}>This is a large difference. An adjustment hides the cause. Check for a missing or duplicate transaction before adjusting.</Alert>}
              <button type="button" className="btn sm" onClick={() => f.patch({ step: "input" })}>Back</button>
            </>
          );
        }
        return (
          <>
            <p className="sub" style={{ marginBottom: 10 }}>Enter the balance your bank shows now. The app balance is calculated from transactions: <b>{rp(app)}</b>.</p>
            <TextField name="bank" label="Bank balance (Rp)" req num placeholder="1500000" />
            {r ? (
              r.difference === 0
                ? <Alert kind="ok" icon="check" role="status">The balances match. No adjustment is needed.</Alert>
                : <Alert kind="inf" icon="info" role="status">Difference: bank is <b>{rp(Math.abs(r.difference))} {r.difference > 0 ? "higher" : "lower"}</b> than the app. You can record it as {r.difference > 0 ? "income" : "an expense"} (category {r.adjustment!.category}) on the next step.</Alert>
            ) : f.str("bank") ? <p className="sub">Enter a whole number of rupiah, 0 or more.</p> : null}
            <div className="df" style={{ marginTop: 12 }}>
              <button type="button" className="btn" onClick={f.close}>Close</button>
              <button type="submit" className="btn pri" disabled={!r || r.difference === 0}>Review adjustment</button>
            </div>
          </>
        );
      },
      onSubmit: async (d, f) => {
        const r = calc(String(d.bank));
        if (!r) return { bank: "Enter the bank balance as a whole number of rupiah, 0 or more." };
        if (!r.adjustment) { toast("Balances match. No adjustment needed."); return; }
        if (d.step !== "confirm") { f.patch({ step: "confirm", op: crypto.randomUUID() }); return "keep"; }
        const adj = r.adjustment;
        if (!data.categories.some((c) => c.name === adj.category && c.kind === adj.kind)) {
          await repos.categories.create({ name: adj.category, kind: adj.kind, subcategories: [], essential: false, fixed: false, debt: false });
        }
        await repos.transactions.create({
          date: today, kind: adj.kind, amount: adj.amount, accountId: acc.id, category: adj.category, subcategory: "",
          note: `Reconciliation: bank ${rp(r.bankBalance)} vs app ${rp(r.appBalance)}`, opId: String(d.op),
        });
        await refresh();
        toast(`Adjustment of ${rp(adj.amount)} recorded. ${acc.name} now matches the bank.`);
      },
    });
  }

  return { txDialog, transferDialog, accountDialog, budgetDialog, categoryDialog, reconcileDialog, accName };
}

