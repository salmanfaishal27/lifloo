/**
 * Tes kontrak: operasi repository slice 1 (Finance + Settings) harus berperilaku sama pada
 * adapter memory, adapter Supabase (klien palsu), dan jalur HTTP -> route handler -> Supabase (palsu).
 * Fake TIDAK membuktikan RLS/RPC/PostgREST nyata (lihat docs/SMOKE-TEST-FINANCE.md).
 */
import { describe, expect, it } from "vitest";
import { accountBalance, DEFAULT_THRESHOLDS, spentInCategory, totalBalance } from "../domain";
import type { Account, Category } from "../domain/types";
import { makeHttp, makeMemory, makeSupabase, type Harness } from "../testing/harness";
import { NotFoundError } from "./errors";

const acct = (name: string, extra: Partial<Omit<Account, "id">> = {}): Omit<Account, "id"> =>
  ({ name, type: "Bank", purpose: "spendable", openingBalance: 1_000_000, ...extra });
const cat = (name: string, kind: Category["kind"], subs: string[] = [], f: Partial<Category> = {}): Category =>
  ({ name, kind, subcategories: subs, essential: false, fixed: false, debt: false, ...f });

async function withBasics(h: Harness) {
  const a = await h.repos.accounts.create(acct("BCA"));
  const b = await h.repos.accounts.create(acct("Cash", { type: "Cash", openingBalance: 0 }));
  await h.repos.categories.create(cat("Food", "expense", ["Groceries"], { essential: true }));
  await h.repos.categories.create(cat("Salary", "income"));
  return { a, b };
}

for (const make of [makeMemory, makeSupabase, makeHttp] as const) {
  describe(`Finance repository contract: ${make().name}`, () => {
    it("accounts: create, list, update, archive and reactivate", async () => {
      const h = make();
      const a = await h.repos.accounts.create(acct("BCA", { openingBalance: 5_000_000 }));
      expect(a).toMatchObject({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 5_000_000 });
      expect(a.id).toBeTruthy();
      expect((await h.repos.accounts.list()).map((x) => x.id)).toEqual([a.id]);
      const u = await h.repos.accounts.update(a.id, { name: "BCA Utama", purpose: "emergency", type: "Savings" });
      expect(u).toMatchObject({ name: "BCA Utama", purpose: "emergency", type: "Savings", openingBalance: 5_000_000 });
      const arch = await h.repos.accounts.update(a.id, { archived: true });
      expect(arch.archived).toBe(true);
      const back = await h.repos.accounts.update(a.id, { archived: false });
      expect(back.archived).toBeFalsy();
      await expect(h.repos.accounts.update("00000000-0000-4000-8000-0000000fffff", { name: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("accounts: remove takes the account out of the active list", async () => {
      const h = make();
      const a = await h.repos.accounts.create(acct("Temp"));
      await h.repos.accounts.remove(a.id);
      expect((await h.repos.accounts.list()).filter((x) => x.id === a.id && !x.archived)).toEqual([]);
    });

    it("categories: create with subcategories, add subcategory, update flags, remove unused", async () => {
      const h = make();
      const c = await h.repos.categories.create(cat("Transport", "expense", ["Fuel", "Parking"]));
      expect(c).toMatchObject({ name: "Transport", kind: "expense", subcategories: ["Fuel", "Parking"], essential: false });
      await h.repos.categories.addSubcategory("Transport", "Ride-hailing");
      const u = await h.repos.categories.update("Transport", { essential: true, fixed: true });
      expect(u).toMatchObject({ essential: true, fixed: true, debt: false });
      const list = await h.repos.categories.list();
      expect(list).toHaveLength(1);
      expect(list[0].subcategories).toEqual(["Fuel", "Parking", "Ride-hailing"]);
      await h.repos.categories.remove("Transport");
      expect(await h.repos.categories.list()).toEqual([]);
      await h.repos.categories.remove("Does not exist"); // no-op
      await expect(h.repos.categories.update("Does not exist", { debt: true })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("transactions: income and expense change balances and category spending", async () => {
      const h = make();
      const { a } = await withBasics(h);
      const inc = await h.repos.transactions.create({ date: "2026-12-01", kind: "income", amount: 3_000_000, accountId: a.id, category: "Salary", subcategory: "", note: "Pay" });
      const exp = await h.repos.transactions.create({ date: "2026-12-02", kind: "expense", amount: 250_000, accountId: a.id, category: "Food", subcategory: "Groceries", note: "Market" });
      expect(inc).toMatchObject({ kind: "income", amount: 3_000_000, category: "Salary", subcategory: "" });
      expect(exp).toMatchObject({ kind: "expense", category: "Food", subcategory: "Groceries", note: "Market" });
      const txs = await h.repos.transactions.list();
      expect(txs.map((t) => t.id).sort()).toEqual([inc.id, exp.id].sort());
      expect(accountBalance(a, txs)).toBe(1_000_000 + 3_000_000 - 250_000);
      expect(spentInCategory(txs, "Food", "2026-12")).toBe(250_000);
    });

    it("transactions: update fields and re-categorise; remove", async () => {
      const h = make();
      const { a, b } = await withBasics(h);
      const t = await h.repos.transactions.create({ date: "2026-12-02", kind: "expense", amount: 100_000, accountId: a.id, category: "Food", subcategory: "", note: "x" });
      const u = await h.repos.transactions.update(t.id, { amount: 120_000, accountId: b.id, subcategory: "Groceries", note: "y", date: "2026-12-03" });
      expect(u).toMatchObject({ id: t.id, amount: 120_000, accountId: b.id, subcategory: "Groceries", note: "y", date: "2026-12-03", kind: "expense" });
      await h.repos.transactions.remove(t.id);
      expect(await h.repos.transactions.list()).toEqual([]);
      await expect(h.repos.transactions.update("00000000-0000-4000-8000-0000000fffff", { amount: 5 })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("transfer: one transaction, balances move, not counted as spending; cancel restores", async () => {
      const h = make();
      const { a, b } = await withBasics(h);
      const tr = await h.repos.transactions.create({ date: "2026-12-05", kind: "transfer", amount: 400_000, accountId: a.id, toAccountId: b.id, category: "", subcategory: "", note: "Top up" });
      expect(tr).toMatchObject({ kind: "transfer", amount: 400_000, accountId: a.id, toAccountId: b.id });
      const txs = await h.repos.transactions.list();
      expect(txs).toHaveLength(1);
      expect(accountBalance(a, txs)).toBe(600_000);
      expect(accountBalance(b, txs)).toBe(400_000);
      expect(totalBalance([a, b], txs)).toBe(1_000_000);
      await h.repos.transactions.remove(tr.id);
      const after = await h.repos.transactions.list();
      expect(after).toEqual([]);
      expect(accountBalance(a, after)).toBe(1_000_000);
      expect(accountBalance(b, after)).toBe(0);
      await h.repos.transactions.remove(tr.id); // second cancel is a no-op
    });

    it("budgets: upsert inserts then updates the same month+category", async () => {
      const h = make();
      await withBasics(h);
      await h.repos.budgets.upsert({ month: "2026-12", category: "Food", amount: 2_000_000 });
      await h.repos.budgets.upsert({ month: "2026-12", category: "Food", amount: 2_500_000 });
      await h.repos.budgets.upsert({ month: "2027-01", category: "Food", amount: 1_000_000 });
      const list = await h.repos.budgets.list();
      expect(list).toHaveLength(2);
      expect(list.find((x) => x.month === "2026-12")).toEqual({ month: "2026-12", category: "Food", amount: 2_500_000 });
    });

    it("bills: create, mark paid, remove", async () => {
      const h = make();
      await withBasics(h);
      const b = await h.repos.bills.create({ name: "Internet", amount: 385_000, dueDate: "2026-12-20", frequency: "Monthly", paid: false, subscription: false, category: "Food" });
      expect(b).toMatchObject({ name: "Internet", amount: 385_000, frequency: "Monthly", paid: false, category: "Food" });
      const p = await h.repos.bills.update(b.id, { paid: true, paidOn: "2026-12-13" });
      expect(p).toMatchObject({ paid: true, paidOn: "2026-12-13", name: "Internet" });
      await h.repos.bills.remove(b.id);
      expect(await h.repos.bills.list()).toEqual([]);
    });

    it("workspace: preferences and Financial Health thresholds persist; other parts stay local", async () => {
      const h = make();
      const w0 = await h.workspace.get();
      expect(w0.financeHealth).toEqual(DEFAULT_THRESHOLDS);
      const prefs = { ...w0.prefs, dateFormat: "iso" as const, density: "padat" as const, aiEnabled: true };
      const ft = { ...DEFAULT_THRESHOLDS, saveGood: 25, trendMin: 200_000 };
      await h.workspace.update({ prefs, financeHealth: ft });
      await h.workspace.update({ focusRefs: ["x1"] });
      const w1 = await h.workspace.get();
      expect(w1.prefs).toEqual(prefs);
      expect(w1.financeHealth).toEqual(ft);
      expect(w1.focusRefs).toEqual(["x1"]);
      expect(w1.widgets).toEqual(w0.widgets);
    });
  });
}
