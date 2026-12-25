/** Utang + tabungan in-memory. Total dihitung dari transaksi (sama dengan view database), aturan sama dengan constraint database. */
import { DEBT_LINK_MAX, type DebtInput, type DebtWithProgress, type SavingsInput, type SavingsWithProgress } from "../../domain/debts";
import type { Account, Transaction } from "../../domain/types";
import { TX_PAGE_MAX, type CrudRepository, type DebtRepository, type SavingsRepository } from "../../repositories";
import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { lastId } from "./ids";

interface Rec<T> { id: string; archived?: boolean; v: T }

function checkDebt(i: Partial<DebtInput>, creating: boolean): void {
  if (creating || i.name !== undefined) { const n = (i.name ?? "").trim(); if (n.length < 1 || n.length > 120) throw new InvalidInputError("Name must be 1 to 120 characters."); }
  if (creating || i.principal !== undefined) { if (!Number.isSafeInteger(i.principal) || (i.principal as number) <= 0) throw new InvalidInputError("Amount owed must be a whole number above 0."); }
  for (const [k, v] of [["Monthly payment", i.monthlyPayment], ["Number of installments", i.installmentCount]] as const) {
    if (v !== undefined && (!Number.isSafeInteger(v) || v < 0)) throw new InvalidInputError(`${k} must be a whole number above 0.`);
  }
  if (i.dueDay !== undefined && (!Number.isInteger(i.dueDay) || i.dueDay < 0 || i.dueDay > 31)) throw new InvalidInputError("Due day must be between 1 and 31.");
}
function checkSavings(i: Partial<SavingsInput>, creating: boolean): void {
  if (creating || i.name !== undefined) { const n = (i.name ?? "").trim(); if (n.length < 1 || n.length > 120) throw new InvalidInputError("Name must be 1 to 120 characters."); }
  if (creating || i.targetAmount !== undefined) { if (!Number.isSafeInteger(i.targetAmount) || (i.targetAmount as number) <= 0) throw new InvalidInputError("Target must be a whole number above 0."); }
}

export function createMemoryDebts(initial: DebtWithProgress[], txs: CrudRepository<Transaction>): DebtRepository {
  let items: Rec<DebtWithProgress>[] = initial.map((d) => ({ id: d.id, v: structuredClone(d) }));
  let counter = lastId(items, 5000);
  const live = (id: string) => { const r = items.find((x) => x.id === id && !x.archived); if (!r) throw new NotFoundError("Debt"); return r; };
  const withPaid = async (r: Rec<DebtWithProgress>): Promise<DebtWithProgress> => {
    const all = await txs.list();
    const paid = all.filter((t) => t.kind === "expense" && t.debtId === r.id).reduce((s, t) => s + t.amount, 0);
    return { ...structuredClone(r.v), id: r.id, paid };
  };
  const byNewest = (a: Transaction, b: Transaction) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1);
  const checkIds = (ids: string[]) => {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > DEBT_LINK_MAX) throw new InvalidInputError(`Send between 1 and ${DEBT_LINK_MAX} transactions.`);
  };
  return {
    list: async () => Promise.all(items.filter((x) => !x.archived).map(withPaid)),
    async create(input) {
      checkDebt(input, true);
      const r: Rec<DebtWithProgress> = { id: `d${++counter}`, v: { ...structuredClone(input), name: input.name.trim(), id: "", paid: 0 } };
      for (const k of ["monthlyPayment", "installmentCount", "dueDay"] as const) if (r.v[k] === 0) delete r.v[k];
      items = [...items, r];
      return withPaid(r);
    },
    async update(id, patch) {
      const r = live(id);
      checkDebt(patch, false);
      const { id: _i, ...rest } = patch as Partial<DebtWithProgress>;
      void _i;
      r.v = { ...r.v, ...structuredClone(rest), ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) };
      for (const k of ["monthlyPayment", "installmentCount", "dueDay"] as const) if (r.v[k] === 0) delete r.v[k]; // 0 = kosongkan
      return withPaid(r);
    },
    async remove(id) { const r = items.find((x) => x.id === id); if (r) r.archived = true; },
    async payments(id) { live(id); return (await txs.list()).filter((t) => t.kind === "expense" && t.debtId === id).sort(byNewest); },
    async candidates(q) {
      if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > TX_PAGE_MAX) throw new InvalidInputError(`Limit must be between 1 and ${TX_PAGE_MAX}.`);
      return (await txs.list())
        .filter((t) => t.kind === "expense" && !t.debtId && (!q.category || t.category === q.category) && (!q.from || t.date >= q.from) && (!q.to || t.date <= q.to))
        .sort(byNewest).slice(0, q.limit);
    },
    async link(id, ids) {
      live(id); checkIds(ids);
      const want = new Set(ids);
      let linked = 0;
      for (const t of await txs.list()) if (want.has(t.id) && t.kind === "expense" && !t.debtId) { await txs.update(t.id, { debtId: id }); linked++; }
      return { linked, skipped: want.size - linked };
    },
    async unlink(id, ids) {
      live(id); checkIds(ids);
      const want = new Set(ids);
      let unlinked = 0;
      for (const t of await txs.list()) if (want.has(t.id) && t.debtId === id) { await txs.update(t.id, { debtId: undefined }); unlinked++; }
      return { unlinked, skipped: want.size - unlinked };
    },
  };
}

export function createMemorySavings(initial: SavingsWithProgress[], txs: CrudRepository<Transaction>, accounts: CrudRepository<Account>): SavingsRepository {
  const checkAccount = async (id?: string) => { if (id && !(await accounts.list()).some((a) => a.id === id && !a.archived)) throw new InvalidInputError("The account was not found."); };
  let items: Rec<SavingsWithProgress>[] = initial.map((d) => ({ id: d.id, v: structuredClone(d) }));
  let counter = lastId(items, 6000);
  const live = (id: string) => { const r = items.find((x) => x.id === id && !x.archived); if (!r) throw new NotFoundError("Savings goal"); return r; };
  const withSaved = async (r: Rec<SavingsWithProgress>): Promise<SavingsWithProgress> => {
    const saved = (await txs.list()).filter((t) => t.kind === "transfer" && t.savingsGoalId === r.id).reduce((s, t) => s + t.amount, 0);
    return { ...structuredClone(r.v), id: r.id, saved };
  };
  return {
    list: async () => Promise.all(items.filter((x) => !x.archived).map(withSaved)),
    async create(input) {
      checkSavings(input, true); await checkAccount(input.accountId);
      const r: Rec<SavingsWithProgress> = { id: `sg${++counter}`, v: { ...structuredClone(input), name: input.name.trim(), id: "", saved: 0 } };
      items = [...items, r];
      return withSaved(r);
    },
    async update(id, patch) {
      const r = live(id);
      checkSavings(patch, false); await checkAccount(patch.accountId);
      const { id: _i, ...rest } = patch as Partial<SavingsWithProgress>;
      void _i;
      r.v = { ...r.v, ...structuredClone(rest), ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) };
      return withSaved(r);
    },
    async remove(id) { const r = items.find((x) => x.id === id); if (r) r.archived = true; },
    async contributions(id) {
      live(id);
      return (await txs.list()).filter((t) => t.kind === "transfer" && t.savingsGoalId === id).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
    },
  };
}
