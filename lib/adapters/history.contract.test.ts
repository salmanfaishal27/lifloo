/** Kontrak jendela + riwayat berhalaman: memory, Supabase (fake) dan HTTP -> API -> Supabase harus berperilaku sama. */
import { describe, expect, it } from "vitest";
import { accountBalance, totalBalance } from "../domain/finance";
import type { Account, Transaction } from "../domain/types";
import { makeHttp, makeMemory, makeSupabase, type Harness } from "../testing/harness";
import { FAKE_USER } from "../testing/fake-supabase";

const kinds: [string, () => Harness][] = [["memory", makeMemory], ["supabase(fake)", makeSupabase], ["http", makeHttp]];

async function populate(h: Harness) {
  const a = await h.repos.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 });
  const b = await h.repos.accounts.create({ name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 250_000 });
  await h.repos.categories.create({ name: "Food", kind: "expense", subcategories: ["Groceries"], essential: true, fixed: false, debt: false });
  await h.repos.categories.create({ name: "Rent", kind: "expense", subcategories: [], essential: true, fixed: true, debt: false });
  await h.repos.categories.create({ name: "Salary", kind: "income", subcategories: [], essential: false, fixed: false, debt: false });
  const dates = ["2026-01-10", "2026-03-03", "2026-06-01", "2026-06-02", "2026-09-01", "2026-12-01", "2026-12-05"];
  let i = 0;
  for (const d of dates) {
    await h.repos.transactions.create({ date: d, kind: "expense", amount: 10_000 + i * 1000, accountId: i % 2 ? a.id : b.id, category: i % 3 ? "Food" : "Rent", subcategory: "", note: `e${i}` });
    await h.repos.transactions.create({ date: d, kind: "income", amount: 500_000 + i, accountId: a.id, category: "Salary", subcategory: "", note: `i${i}` });
    await h.repos.transactions.create({ date: d, kind: "transfer", amount: 20_000 + i, accountId: i % 2 ? a.id : b.id, toAccountId: i % 2 ? b.id : a.id, category: "", subcategory: "", note: `t${i}` });
    i++;
  }
  return { a, b, dates };
}

describe.each(kinds)("history window and pages: %s", (_n, make) => {
  it("window(): balances equal full-history balances; older rows are cut; transfers stay whole", async () => {
    const h = make();
    await populate(h);
    const [accs, all] = [await h.repos.accounts.list(), await h.repos.transactions.list()];
    const w = await h.repos.transactions.window("2026-06-02");
    expect(w.transactions.every((t) => t.date >= "2026-06-02")).toBe(true);
    expect(w.transactions.length).toBe(all.filter((t) => t.date >= "2026-06-02").length);
    expect(w.history).toEqual({ windowStart: "2026-06-02", truncated: true, firstTxDate: "2026-01-10" });
    for (const a of accs) {
      const wa = w.accounts.find((x) => x.id === a.id)!;
      expect(accountBalance(wa, w.transactions)).toBe(accountBalance(a, all));
      expect(wa.trueOpeningBalance ?? wa.openingBalance).toBe(a.openingBalance);
    }
    expect(totalBalance(w.accounts, w.transactions)).toBe(totalBalance(accs, all));
    // transfer utuh: punya akun asal DAN tujuan
    const tr = w.transactions.filter((t) => t.kind === "transfer");
    expect(tr.length).toBeGreaterThan(0);
    expect(tr.every((t) => t.toAccountId && t.toAccountId !== t.accountId)).toBe(true);
    // window sama dengan hari transfer (batas inklusif)
    expect(w.transactions.some((t) => t.date === "2026-06-02" && t.kind === "transfer")).toBe(true);
  });

  it("window() from before everything: not truncated and identical to the full list", async () => {
    const h = make();
    await populate(h);
    const w = await h.repos.transactions.window("2000-01-01");
    expect(w.history.truncated).toBe(false);
    expect(w.transactions.length).toBe((await h.repos.transactions.list()).length);
  });

  it("page(): walks the full history newest-first with no duplicates and one item per transfer", async () => {
    const h = make();
    await populate(h);
    const all = await h.repos.transactions.list();
    const seen: Transaction[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const p = await h.repos.transactions.page({ limit: 4, cursor });
      seen.push(...p.items);
      cursor = p.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 50);
    expect(seen.length).toBe(all.length);
    expect(new Set(seen.map((t) => t.id)).size).toBe(all.length);
    expect(seen.map((t) => t.date)).toEqual([...seen.map((t) => t.date)].sort().reverse());
    expect(seen.filter((t) => t.kind === "transfer").every((t) => t.toAccountId)).toBe(true);
    expect(pages).toBe(Math.ceil(all.length / 4));
  });

  it("page(): date range, account (incl. transfer destination), kind and category filters", async () => {
    const h = make();
    const { a, b } = await populate(h);
    const q = (x: object) => h.repos.transactions.page({ limit: 100, ...x });
    const r = await q({ from: "2026-06-01", to: "2026-06-30" });
    expect(r.items.length).toBe(6);
    expect(r.items.every((t) => t.date >= "2026-06-01" && t.date <= "2026-06-30")).toBe(true);
    const byB = await q({ accountId: b.id });
    expect(byB.items.length).toBeGreaterThan(0);
    expect(byB.items.every((t) => t.accountId === b.id || t.toAccountId === b.id)).toBe(true);
    const all = await h.repos.transactions.list();
    expect(byB.items.length).toBe(all.filter((t) => t.accountId === b.id || t.toAccountId === b.id).length);
    expect((await q({ kind: "transfer" })).items.length).toBe(all.filter((t) => t.kind === "transfer").length);
    const food = await q({ category: "Food" });
    expect(food.items.length).toBe(all.filter((t) => t.category === "Food").length);
    expect(food.items.every((t) => t.category === "Food")).toBe(true);
    expect((await q({ category: "Nope" })).items).toEqual([]);
    expect(a.id).not.toBe(b.id);
  });
});

describe("supabase adapter: page() safety", () => {
  it("rejects bad limit/cursor/date; never returns another owner's rows; archived transfers are excluded", async () => {
    const h = makeSupabase();
    const { a, b } = await populate(h);
    await expect(h.repos.transactions.page({ limit: 0 })).rejects.toThrow();
    await expect(h.repos.transactions.page({ limit: 501 })).rejects.toThrow();
    await expect(h.repos.transactions.page({ limit: 10, cursor: "abc" })).rejects.toThrow();
    await expect(h.repos.transactions.page({ limit: 10, from: "2026-13-40" })).rejects.toThrow();
    h.fake!.tbl("transactions").push({ id: "x1", owner_id: "22222222-2222-4222-8222-222222222222", tx_date: "2026-12-05", type: "expense", account_id: a.id, amount: 999, note: "other", archived_at: null, created_at: "2026-12-05T00:00:00Z" });
    expect((await h.repos.transactions.page({ limit: 500 })).items.some((t) => t.note === "other")).toBe(false);
    const before = (await h.repos.transactions.page({ limit: 500 })).items.length;
    const tr = (await h.repos.transactions.page({ limit: 500 })).items.find((t) => t.kind === "transfer")!;
    h.fake!.tbl("transactions").filter((r) => r.transfer_group_id === tr.id).forEach((r) => (r.archived_at = "2026-12-06"));
    expect((await h.repos.transactions.page({ limit: 500 })).items.length).toBe(before - 1);
    expect(b.id).toBeTruthy();
    expect(FAKE_USER).toBeTruthy();
  });

  it("window() reads only the windowed rows from transactions (no full-history fetch)", async () => {
    const h = makeSupabase();
    await populate(h);
    h.fake!.calls.length = 0;
    await h.repos.transactions.window("2026-12-01");
    // satu pembacaan baris jendela + satu "tanggal tertua"; tidak ada `list` penuh
    expect(h.fake!.calls.filter((c) => c === "transactions.select").length).toBe(2);
    expect(h.fake!.calls).toContain("v_account_balances.select");
  });
});

it("account type stays assignable (compile-time check of trueOpeningBalance)", () => {
  const a: Account = { id: "1", name: "x", type: "Bank", purpose: "other", openingBalance: 1, trueOpeningBalance: 2 };
  expect(a.trueOpeningBalance).toBe(2);
});
