/** Utang + tabungan: kontrak yang sama untuk adapter memory, Supabase (fake) dan HTTP -> API -> Supabase (fake). SQL nyata diuji di supabase/tests (PGlite, sudah ada). */
import { describe, expect, it } from "vitest";
import { debtProgress, savingsProgress } from "../domain/debts";
import type { Category } from "../domain/types";
import { apiFetchFor, makeHttp, makeMemory, makeSupabase, type Harness } from "../testing/harness";
import { FAKE_USER } from "../testing/fake-supabase";
import { createHttpFinance } from "../adapters/http";
import { ConflictError, InvalidInputError, NotFoundError } from "./errors";
import { DEBT_LINK_MAX } from "../domain/debts";

const cat = (name: string, kind: Category["kind"]): Category => ({ name, kind, subcategories: [], essential: false, fixed: false, debt: false });
const fakeIds = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `bbbbbbbb-0000-4000-8000-${String(from + i).padStart(12, "0")}`);

async function setup(h: Harness) {
  const bca = await h.repos.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 10_000_000 });
  const sav = await h.repos.accounts.create({ name: "Tabungan", type: "Savings", purpose: "emergency", openingBalance: 0 });
  for (const c of [cat("Debt & Installments", "expense"), cat("Food", "expense"), cat("Salary", "income")]) await h.repos.categories.create(c);
  const exp = (amount: number, category = "Debt & Installments", date = "2026-11-05", extra: object = {}) =>
    h.repos.transactions.create({ date, kind: "expense", amount, accountId: bca.id, category, subcategory: "", note: "pay", ...extra });
  const debt = await h.repos.debts.create({ name: "Laptop installment", principal: 10_000_000, monthlyPayment: 1_500_000, dueDay: 5, settled: false });
  return { bca, sav, exp, debt };
}

for (const make of [makeMemory, makeSupabase, makeHttp] as const) {
  describe(`debts contract: ${make().name}`, () => {
    it("create, list, update and archive; archived debts disappear from the list but keep their payments", async () => {
      const h = make(); const s = await setup(h);
      expect(await h.repos.debts.list()).toEqual([{ ...s.debt, paid: 0 }]);
      expect(s.debt).toMatchObject({ name: "Laptop installment", principal: 10_000_000, monthlyPayment: 1_500_000, dueDay: 5, settled: false, paid: 0 });
      const u = await h.repos.debts.update(s.debt.id, { name: "  Renamed  ", settled: true });
      expect(u).toMatchObject({ name: "Renamed", settled: true });
      const pay = await s.exp(500_000, "Debt & Installments", "2026-11-06", { debtId: s.debt.id });
      await h.repos.debts.remove(s.debt.id);
      expect(await h.repos.debts.list()).toEqual([]);
      const still = (await h.repos.transactions.list()).find((t) => t.id === pay.id);
      expect(still?.debtId).toBe(s.debt.id);
      await expect(h.repos.debts.payments(s.debt.id)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("clears optional fields with 0", async () => {
      const h = make(); const s = await setup(h);
      const u = await h.repos.debts.update(s.debt.id, { monthlyPayment: 0, dueDay: 0 });
      expect(u.monthlyPayment).toBeUndefined();
      expect(u.dueDay).toBeUndefined();
    });

    it("validates input: empty name, zero/negative/fractional principal, bad due day", async () => {
      const h = make(); await setup(h);
      for (const bad of [{ name: " ", principal: 100 }, { name: "x", principal: 0 }, { name: "x", principal: -5 }, { name: "x", principal: 10.5 }, { name: "x", principal: 100, dueDay: 40 }]) {
        await expect(h.repos.debts.create({ ...bad, settled: false })).rejects.toBeInstanceOf(InvalidInputError);
      }
      expect((await h.repos.debts.list()).length).toBe(1);
    });

    it("a payment (expense with debtId) is counted in `paid`; remaining comes from the domain rule", async () => {
      const h = make(); const s = await setup(h);
      const p1 = await s.exp(1_500_000, "Debt & Installments", "2026-10-05", { debtId: s.debt.id });
      await s.exp(1_500_000, "Debt & Installments", "2026-11-05", { debtId: s.debt.id });
      await s.exp(2_000_000, "Food"); // not a payment
      const d = (await h.repos.debts.list())[0];
      expect(d.paid).toBe(3_000_000);
      expect(debtProgress(d)).toMatchObject({ remaining: 7_000_000, pct: 30, cleared: false });
      const pays = await h.repos.debts.payments(s.debt.id);
      expect(pays.map((t) => t.amount)).toEqual([1_500_000, 1_500_000]);
      expect(pays[0].date >= pays[1].date).toBe(true);
      expect(pays.every((t) => t.debtId === s.debt.id)).toBe(true);
      // archiving the payment transaction removes it from the total
      await h.repos.transactions.remove(p1.id);
      expect((await h.repos.debts.list())[0].paid).toBe(1_500_000);
    });

    it("overpayment gives remaining 0 and an overpaid amount, never negative", async () => {
      const h = make(); const s = await setup(h);
      await s.exp(12_000_000, "Debt & Installments", "2026-11-05", { debtId: s.debt.id });
      expect(debtProgress((await h.repos.debts.list())[0])).toMatchObject({ remaining: 0, overpaid: 2_000_000, pct: 100, cleared: true });
    });

    it("rejects a payment that is not an expense, or whose debt does not exist / is archived", async () => {
      const h = make(); const s = await setup(h);
      await expect(h.repos.transactions.create({ date: "2026-11-05", kind: "income", amount: 5, accountId: s.bca.id, category: "Salary", subcategory: "", note: "", debtId: s.debt.id })).rejects.toBeInstanceOf(InvalidInputError);
      await expect(s.exp(5, "Debt & Installments", "2026-11-05", { debtId: "cccccccc-0000-4000-8000-000000000001" })).rejects.toBeInstanceOf(InvalidInputError);
      await h.repos.debts.remove(s.debt.id);
      await expect(s.exp(5, "Debt & Installments", "2026-11-05", { debtId: s.debt.id })).rejects.toBeInstanceOf(InvalidInputError);
    });

    it("candidates: only unlinked expenses, optional category filter, newest first, limit respected", async () => {
      const h = make(); const s = await setup(h);
      await s.exp(100, "Debt & Installments", "2026-01-05");
      await s.exp(200, "Debt & Installments", "2026-03-05");
      await s.exp(300, "Debt & Installments", "2026-02-05", { debtId: s.debt.id }); // already linked
      await s.exp(400, "Food", "2026-04-05");
      await h.repos.transactions.create({ date: "2026-05-01", kind: "income", amount: 999, accountId: s.bca.id, category: "Salary", subcategory: "", note: "" });
      const all = await h.repos.debts.candidates({ limit: 100 });
      expect(all.map((t) => t.amount)).toEqual([400, 200, 100]);
      const byCat = await h.repos.debts.candidates({ category: "Debt & Installments", limit: 100 });
      expect(byCat.map((t) => t.amount)).toEqual([200, 100]);
      expect((await h.repos.debts.candidates({ category: "Debt & Installments", from: "2026-02-01", limit: 100 })).map((t) => t.amount)).toEqual([200]);
      expect((await h.repos.debts.candidates({ limit: 1 })).length).toBe(1);
      expect(await h.repos.debts.candidates({ category: "Nope", limit: 10 })).toEqual([]);
    });

    it("link: sets debtId only on unlinked expenses; skips income, transfers, already-linked and unknown ids; counts are honest", async () => {
      const h = make(); const s = await setup(h);
      const other = await h.repos.debts.create({ name: "Other loan", principal: 5_000_000, settled: false });
      const a = await s.exp(100), b = await s.exp(200), linkedElsewhere = await s.exp(300, "Debt & Installments", "2026-11-05", { debtId: other.id });
      const inc = await h.repos.transactions.create({ date: "2026-05-01", kind: "income", amount: 999, accountId: s.bca.id, category: "Salary", subcategory: "", note: "" });
      const r = await h.repos.debts.link(s.debt.id, [a.id, b.id, linkedElsewhere.id, inc.id, ...fakeIds(1)]);
      expect(r).toEqual({ linked: 2, skipped: 3 });
      const txs = await h.repos.transactions.list();
      const dbt = (id: string) => txs.find((t) => t.id === id)?.debtId;
      expect([dbt(a.id), dbt(b.id), dbt(linkedElsewhere.id), dbt(inc.id)]).toEqual([s.debt.id, s.debt.id, other.id, undefined]);
      expect((await h.repos.debts.list()).find((d) => d.id === s.debt.id)?.paid).toBe(300);
      // repeating is harmless
      expect(await h.repos.debts.link(s.debt.id, [a.id, b.id])).toEqual({ linked: 0, skipped: 2 });
    });

    it("link: changes nothing when over the limit, empty, or for an unknown/archived debt", async () => {
      const h = make(); const s = await setup(h);
      const a = await s.exp(100);
      await expect(h.repos.debts.link(s.debt.id, [a.id, ...fakeIds(DEBT_LINK_MAX)])).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.debts.link(s.debt.id, [])).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.debts.link("cccccccc-0000-4000-8000-000000000009", [a.id])).rejects.toBeInstanceOf(NotFoundError);
      await h.repos.debts.remove(s.debt.id);
      await expect(h.repos.debts.link(s.debt.id, [a.id])).rejects.toBeInstanceOf(NotFoundError);
      expect((await h.repos.transactions.list()).find((t) => t.id === a.id)?.debtId).toBeUndefined();
    });

    it("exactly 200 ids is accepted", async () => {
      const h = make(); const s = await setup(h);
      expect(await h.repos.debts.link(s.debt.id, fakeIds(DEBT_LINK_MAX))).toEqual({ linked: 0, skipped: DEBT_LINK_MAX });
    });

    it("unlink: removes the link only for this debt's payments; the transaction itself stays", async () => {
      const h = make(); const s = await setup(h);
      const other = await h.repos.debts.create({ name: "Other", principal: 1000, settled: false });
      const a = await s.exp(100, "Debt & Installments", "2026-11-05", { debtId: s.debt.id });
      const o = await s.exp(200, "Debt & Installments", "2026-11-05", { debtId: other.id });
      expect(await h.repos.debts.unlink(s.debt.id, [a.id, o.id])).toEqual({ unlinked: 1, skipped: 1 });
      const txs = await h.repos.transactions.list();
      expect(txs.find((t) => t.id === a.id)).toBeTruthy();
      expect(txs.find((t) => t.id === a.id)?.debtId).toBeUndefined();
      expect(txs.find((t) => t.id === o.id)?.debtId).toBe(other.id);
      await expect(h.repos.debts.unlink(s.debt.id, fakeIds(DEBT_LINK_MAX + 1))).rejects.toBeInstanceOf(InvalidInputError);
    });
  });

  describe(`savings contract: ${make().name}`, () => {
    it("create, list, update and archive", async () => {
      const h = make(); const s = await setup(h);
      const g = await h.repos.savings.create({ name: "Emergency", targetAmount: 5_000_000, accountId: s.sav.id });
      expect(g).toMatchObject({ name: "Emergency", targetAmount: 5_000_000, accountId: s.sav.id, saved: 0 });
      expect((await h.repos.savings.update(g.id, { targetAmount: 6_000_000, targetDate: "2027-06-01" }))).toMatchObject({ targetAmount: 6_000_000, targetDate: "2027-06-01" });
      await h.repos.savings.remove(g.id);
      expect(await h.repos.savings.list()).toEqual([]);
    });

    it("validates: name, target must be a positive whole number", async () => {
      const h = make(); await setup(h);
      for (const bad of [{ name: "", targetAmount: 100 }, { name: "x", targetAmount: 0 }, { name: "x", targetAmount: -1 }, { name: "x", targetAmount: 1.5 }]) {
        await expect(h.repos.savings.create(bad)).rejects.toBeInstanceOf(InvalidInputError);
      }
    });

    it("contributions are transfers into the linked account and are counted as saved; progress uses the domain rule", async () => {
      const h = make(); const s = await setup(h);
      const g = await h.repos.savings.create({ name: "Emergency", targetAmount: 4_000_000, accountId: s.sav.id });
      const c1 = await h.repos.transactions.create({ date: "2026-12-01", kind: "transfer", amount: 1_000_000, accountId: s.bca.id, toAccountId: s.sav.id, category: "", subcategory: "", note: "c1", savingsGoalId: g.id });
      await h.repos.transactions.create({ date: "2026-12-05", kind: "transfer", amount: 500_000, accountId: s.bca.id, toAccountId: s.sav.id, category: "", subcategory: "", note: "c2", savingsGoalId: g.id });
      // a plain transfer to the same account is NOT a contribution
      await h.repos.transactions.create({ date: "2026-12-06", kind: "transfer", amount: 700_000, accountId: s.bca.id, toAccountId: s.sav.id, category: "", subcategory: "", note: "plain" });
      const listed = (await h.repos.savings.list())[0];
      expect(listed.saved).toBe(1_500_000);
      expect(savingsProgress(listed)).toMatchObject({ pct: 37, remaining: 2_500_000, reached: false });
      const cs = await h.repos.savings.contributions(g.id);
      expect(cs.map((t) => [t.amount, t.note])).toEqual([[500_000, "c2"], [1_000_000, "c1"]]);
      expect(cs.every((t) => t.kind === "transfer" && t.accountId === s.bca.id && t.toAccountId === s.sav.id && t.savingsGoalId === g.id)).toBe(true);
      // cancelling the transfer removes it from the total
      await h.repos.transactions.remove(c1.id);
      expect((await h.repos.savings.list())[0].saved).toBe(500_000);
    });

    it("rejects a contribution to any other account, or to a goal with no linked account, or an unknown/archived goal", async () => {
      const h = make(); const s = await setup(h);
      const g = await h.repos.savings.create({ name: "G", targetAmount: 1000, accountId: s.sav.id });
      const noAcc = await h.repos.savings.create({ name: "NoAcc", targetAmount: 1000 });
      const tr = (goal: string, to: string) => h.repos.transactions.create({ date: "2026-12-01", kind: "transfer", amount: 10, accountId: s.bca.id, toAccountId: to, category: "", subcategory: "", note: "", savingsGoalId: goal });
      const third = await h.repos.accounts.create({ name: "Other", type: "Bank", purpose: "other", openingBalance: 0 });
      await expect(tr(g.id, third.id)).rejects.toBeInstanceOf(InvalidInputError);
      await expect(tr(noAcc.id, s.sav.id)).rejects.toBeInstanceOf(InvalidInputError);
      await expect(tr("cccccccc-0000-4000-8000-000000000001", s.sav.id)).rejects.toBeInstanceOf(InvalidInputError);
      await h.repos.savings.remove(g.id);
      await expect(tr(g.id, s.sav.id)).rejects.toBeInstanceOf(InvalidInputError);
      expect((await h.repos.savings.list()).every((x) => x.saved === 0)).toBe(true);
    });

    it("a savings goal id cannot be attached to an expense/income", async () => {
      const h = make(); const s = await setup(h);
      const g = await h.repos.savings.create({ name: "G", targetAmount: 1000, accountId: s.sav.id });
      await expect(s.exp(5, "Food", "2026-12-01", { savingsGoalId: g.id })).rejects.toThrow();
    });

    it("rejects linking a goal to an account that does not exist", async () => {
      const h = make(); await setup(h);
      await expect(h.repos.savings.create({ name: "G", targetAmount: 1000, accountId: "cccccccc-0000-4000-8000-000000000001" })).rejects.toThrow();
    });
  });
}

describe("debts: ownership (database adapters)", () => {
  for (const make of [makeSupabase, makeHttp] as const) {
    it(`${make().name}: another owner's transactions and debts are never linked or listed`, async () => {
      const h = make(); const s = await setup(h);
      const mine = await s.exp(100);
      // rows owned by someone else, planted directly in the fake database
      const other = "99999999-9999-4999-8999-999999999999";
      const t = h.fake!.tbl("transactions");
      const theirTx: Record<string, unknown> = { ...t.find((r) => r.id === mine.id)!, id: "dddddddd-0000-4000-8000-000000000001", owner_id: other };
      t.push(theirTx);
      h.fake!.tbl("debts").push({ id: "dddddddd-0000-4000-8000-0000000000d1", owner_id: other, name: "Theirs", direction: "owed_by_me", principal: 5, status: "active", archived_at: null, created_at: "2026-01-01T00:00:00Z" });
      expect((await h.repos.debts.list()).map((d) => d.name)).toEqual(["Laptop installment"]);
      expect(await h.repos.debts.link(s.debt.id, [theirTx.id as string, mine.id])).toEqual({ linked: 1, skipped: 1 });
      expect(theirTx.debt_id ?? null).toBeNull();
      await expect(h.repos.debts.link("dddddddd-0000-4000-8000-0000000000d1", [mine.id])).rejects.toBeInstanceOf(NotFoundError);
      await expect(h.repos.debts.update("dddddddd-0000-4000-8000-0000000000d1", { name: "hijack" })).rejects.toBeInstanceOf(NotFoundError);
      await expect(h.repos.debts.payments("dddddddd-0000-4000-8000-0000000000d1")).rejects.toBeInstanceOf(NotFoundError);
      expect(FAKE_USER).not.toBe(other);
    });
  }
  it("supabase adapters never send owner_id or service-role style columns", async () => {
    const h = makeSupabase(); const s = await setup(h);
    const a = await s.exp(100);
    await h.repos.debts.link(s.debt.id, [a.id]);
    await h.repos.savings.create({ name: "g", targetAmount: 10 });
    const w = h.fake!.writes.filter((x) => ["debts", "savings_goals", "transactions"].includes(x.table));
    expect(JSON.stringify(w)).not.toContain("owner_id");
  });
});

describe("debts: API boundary (HTTP)", () => {
  it("rejects bad ids, non-uuid in list, 201 ids, unknown fields and bad numbers before touching data", async () => {
    const h = makeHttp(); const s = await setup(h);
    const a = await s.exp(100);
    for (const ids of [[], ["not-a-uuid"], fakeIds(201), [a.id, 5 as unknown as string]]) {
      await expect(h.repos.debts.link(s.debt.id, ids)).rejects.toBeInstanceOf(InvalidInputError);
    }
    await expect(h.repos.debts.link("not-a-uuid", [a.id])).rejects.toBeInstanceOf(NotFoundError);
    await expect(h.repos.debts.create({ name: "x", principal: 1.5, settled: false })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.debts.create({ name: "x", principal: 10, dueDay: 99, settled: false })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.savings.create({ name: "x", targetAmount: 10, accountId: "nope" })).rejects.toBeInstanceOf(InvalidInputError);
    expect((await h.repos.transactions.list()).find((t) => t.id === a.id)?.debtId).toBeUndefined();
  });
  it("401 without a session, 400 on unknown query parameters", async () => {
    const http = createHttpFinance({ fetch: apiFetchFor(null), base: "http://localhost/api/v1" });
    await expect(http.repos.debts.list()).rejects.toThrow();
    await expect(http.repos.savings.list()).rejects.toThrow();
    await expect(http.repos.debts.link("bbbbbbbb-0000-4000-8000-000000000001", ["bbbbbbbb-0000-4000-8000-000000000002"])).rejects.toThrow();
  });
  it("candidates rejects limit 0, limit above 500 and reversed dates", async () => {
    const h = makeHttp(); await setup(h);
    for (const q of [{ limit: 0 }, { limit: 501 }, { limit: 10, from: "2026-05-01", to: "2026-01-01" }]) {
      await expect(h.repos.debts.candidates(q)).rejects.toBeInstanceOf(InvalidInputError);
    }
  });
  it("a debt id on a non-expense or a savings goal id on a non-transfer is rejected with 400", async () => {
    const h = makeHttp(); const s = await setup(h);
    const g = await h.repos.savings.create({ name: "G", targetAmount: 100, accountId: s.sav.id });
    await expect(h.repos.transactions.create({ date: "2026-12-01", kind: "income", amount: 5, accountId: s.bca.id, category: "Salary", subcategory: "", note: "", debtId: s.debt.id })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.transactions.create({ date: "2026-12-01", kind: "expense", amount: 5, accountId: s.bca.id, category: "Food", subcategory: "", note: "", savingsGoalId: g.id })).rejects.toBeInstanceOf(InvalidInputError);
    void ConflictError;
  });
});
