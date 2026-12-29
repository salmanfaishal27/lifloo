"use client";

import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { formatNumber, moneyRole, rp, type MoneyRole, type Transaction } from "@/lib/domain";
import { useFinanceDialogs } from "./dialogs";

const ROLE_TEXT: Record<MoneyRole, string> = {
  transfer: "Transfer · not income/expense", income: "Income", expense: "Expense",
  lent: "Loan given", repaid: "Loan repaid", shared: "Cost repaid",
};

export function TxRow({ t }: { t: Transaction }) {
  const { fmt } = useApp();
  const { txDialog, accName } = useFinanceDialogs();
  const dlg = useDialog();
  const toast = useToast();
  const { repos, refresh } = useApp();
  const tr = t.kind === "transfer";
  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "−" : "⇄";
  return (
    <div className="li">
      <span style={{ width: 34, height: 34, borderRadius: 11, background: "rgba(255,255,255,.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}>
        <Icon name={tr ? "swap" : t.kind === "income" ? "trend" : "wallet"} size={17} />
      </span>
      <div className="grow">
        <div className="t">{t.note || "(no note)"}</div>
        <div className="s">{fmt(t.date)} · {tr ? `${accName(t.accountId)} → ${accName(t.toAccountId)}` : `${accName(t.accountId)} · ${t.category}${t.subcategory ? ` › ${t.subcategory}` : ""}`}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <b style={{ fontSize: 14 }}>{sign} {formatNumber(t.amount)}</b>
        <div className="s">{ROLE_TEXT[moneyRole(t)]}</div>
      </div>
      <button type="button" className="ibtn" onClick={() => txDialog(t.id, undefined, t)} aria-label={`Edit transaction ${t.note}`}><Icon name="edit" size={16} /></button>
      <button type="button" className="ibtn" aria-label={`Delete transaction ${t.note}`}
        onClick={() => dlg.confirm("Delete transaction?", <><b>{t.note || "Transaction"}</b> ({rp(t.amount)}, {fmt(t.date)}) will be deleted and the account balance recalculated. This cannot be undone.</>, "Delete", async () => {
          await repos.transactions.remove(t.id); await refresh(); toast("Transaction deleted", "trash");
        })}><Icon name="trash" size={16} /></button>
    </div>
  );
}
