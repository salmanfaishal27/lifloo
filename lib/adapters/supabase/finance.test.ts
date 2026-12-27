import { describe, expect, it } from "vitest";
import { DataIntegrityError, ConflictError, InvalidInputError, UnavailableError } from "../../repositories/errors";
import { makeSupabase } from "../../testing/harness";
import { FAKE_USER } from "../../testing/fake-supabase";
import { createSupabaseSettings } from "./settings";
import { createSupabaseFinance } from "./finance";
import { DEFAULT_THRESHOLDS } from "../../domain";

async function setup(opts?: Parameters<typeof makeSupabase>[0]) {
  const h = makeSupabase(opts);
  const a = await h.repos.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 });
  const b = await h.repos.accounts.create({ name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 0 });
  await h.repos.categories.create({ name: "Food", kind: "expense", subcategories: ["Groceries"], essential: true, fixed: false, debt: false });
  await h.repos.categories.create({ name: "Salary", kind: "income", subcategories: [], essential: false, fixed: false, debt: false });
  return { h, a, b };
}
const OP1 = "bbbbbbbb-0000-4000-8000-000000000001";
const exp = (accountId: string, extra = {}) => ({ date: "2026-12-02", kind: "expense" as const, amount: 100_000, accountId, category: "Food", subcategory: "", note: "n", ...extra });

describe("Supabase adapter: idempotency", () => {
  it("income/expense with the same opId is created once (replay returns the same record)", async () => {
    const { h, a } = await setup();
    const t1 = await h.repos.transactions.create(exp(a.id, { opId: OP1 }));
    const t2 = await h.repos.transactions.create(exp(a.id, { opId: OP1 }));
    expect(t2.id).toBe(t1.id);
    expect(t1.id).toBe(OP1);
    expect(await h.repos.transactions.list()).toHaveLength(1);
  });
  it("the same opId with different content is a conflict, not a silent second write", async () => {
    const { h, a } = await setup();
    await h.repos.transactions.create(exp(a.id, { opId: OP1 }));
    await expect(h.repos.transactions.create(exp(a.id, { opId: OP1, amount: 5 }))).rejects.toBeInstanceOf(ConflictError);
    expect(await h.repos.transactions.list()).toHaveLength(1);
  });
  it("concurrent identical creates with one key end with a single transaction", async () => {
    const { h, a } = await setup();
    const r = await Promise.allSettled([1, 2, 3].map(() => h.repos.transactions.create(exp(a.id, { opId: OP1 }))));
    expect(r.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await h.repos.transactions.list()).toHaveLength(1);
  });
  it("transfer with the same key twice does not double (two rows only)", async () => {
    const { h, a, b } = await setup();
    const input = { date: "2026-12-05", kind: "transfer" as const, amount: 300_000, accountId: a.id, toAccountId: b.id, category: "", subcategory: "", note: "t", opId: OP1 };
    const t1 = await h.repos.transactions.create(input);
    const t2 = await h.repos.transactions.create(input);
    expect(t1.id).toBe(OP1);
    expect(t2.id).toBe(OP1);
    expect(h.fake!.tbl("transactions").filter((r) => r.type === "transfer")).toHaveLength(2);
    expect(await h.repos.transactions.list()).toHaveLength(1);
  });
  it("the transfer key reused for a different transfer is rejected; after cancel it cannot be revived", async () => {
    const { h, a, b } = await setup();
    const input = { date: "2026-12-05", kind: "transfer" as const, amount: 300_000, accountId: a.id, toAccountId: b.id, category: "", subcategory: "", note: "t", opId: OP1 };
    await h.repos.transactions.create(input);
    await expect(h.repos.transactions.create({ ...input, amount: 1 })).rejects.toBeInstanceOf(ConflictError);
    await h.repos.transactions.remove(OP1);
    await expect(h.repos.transactions.create(input)).rejects.toBeInstanceOf(ConflictError);
    expect(await h.repos.transactions.list()).toEqual([]);
  });
  it("rejects a malformed key and same-account transfers", async () => {
    const { h, a } = await setup();
    await expect(h.repos.transactions.create(exp(a.id, { opId: "not-a-uuid" }))).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.transactions.create({ date: "2026-12-05", kind: "transfer", amount: 5, accountId: a.id, toAccountId: a.id, category: "", subcategory: "", note: "" })).rejects.toBeInstanceOf(InvalidInputError);
  });
  it("a transfer cannot be edited", async () => {
    const { h, a, b } = await setup();
    const t = await h.repos.transactions.create({ date: "2026-12-05", kind: "transfer", amount: 5, accountId: a.id, toAccountId: b.id, category: "", subcategory: "", note: "" });
    await expect(h.repos.transactions.update(t.id, { amount: 9 })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("Supabase adapter: rules and safety", () => {
  it("never sends owner_id (the database sets it from auth.uid())", async () => {
    const { h, a } = await setup();
    await h.repos.transactions.create(exp(a.id));
    await h.repos.budgets.upsert({ month: "2026-12", category: "Food", amount: 1 });
    expect(h.fake!.writes.length).toBeGreaterThan(5);
    for (const w of h.fake!.writes) expect(JSON.stringify(w.payload)).not.toContain("owner_id");
    for (const t of Object.values(h.fake!.tables)) for (const r of t) expect(r.owner_id).toBe(FAKE_USER);
  });
  it("maps database errors to safe messages without SQL details", async () => {
    const h = makeSupabase({ failOn: { "accounts.insert": { code: "XX000", message: 'relation "public.secret_table" does not exist at character 42' } } });
    const e = await h.repos.accounts.create({ name: "x", type: "Bank", purpose: "other", openingBalance: 0 }).catch((x) => x);
    expect(e).toBeInstanceOf(UnavailableError);
    expect(String(e.message)).not.toMatch(/relation|secret_table|character/);
  });
  it("duplicate account/category names are conflicts", async () => {
    const { h } = await setup();
    await expect(h.repos.accounts.create({ name: "bca", type: "Bank", purpose: "other", openingBalance: 0 })).rejects.toBeInstanceOf(ConflictError);
    await expect(h.repos.categories.create({ name: "Food", kind: "expense", subcategories: [], essential: false, fixed: false, debt: false })).rejects.toBeInstanceOf(ConflictError);
  });
  it("unknown or wrong-kind category, and archived account, are rejected", async () => {
    const { h, a } = await setup();
    await expect(h.repos.transactions.create(exp(a.id, { category: "Nope" }))).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.transactions.create(exp(a.id, { category: "Salary" }))).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.transactions.create(exp(a.id, { subcategory: "Nope" }))).rejects.toBeInstanceOf(InvalidInputError);
    await h.repos.accounts.update(a.id, { archived: true });
    await expect(h.repos.transactions.create(exp(a.id))).rejects.toBeInstanceOf(InvalidInputError);
  });
  it("amount guards: zero, negative, fractional and above the limit are rejected before writing", async () => {
    const { h, a } = await setup();
    for (const amount of [0, -5, 1.5, 1_000_000_000_001]) {
      await expect(h.repos.transactions.create(exp(a.id, { amount }))).rejects.toBeInstanceOf(InvalidInputError);
    }
  });
  it("refuses to load amounts above 2^53 instead of rounding them", async () => {
    const { h, a } = await setup();
    await h.repos.transactions.create(exp(a.id));
    h.fake!.tbl("transactions")[0].amount = 2 ** 60;
    await expect(h.repos.transactions.list()).rejects.toBeInstanceOf(DataIntegrityError);
  });
  it("accepts bigint amounts delivered as strings when they are safe", async () => {
    const { h, a } = await setup();
    await h.repos.transactions.create(exp(a.id));
    h.fake!.tbl("transactions")[0].amount = "250000";
    expect((await h.repos.transactions.list())[0].amount).toBe(250_000);
  });
  it("reads every page (PostgREST truncates at 1000 rows)", async () => {
    const { h, a } = await setup();
    const food = h.fake!.tbl("categories").find((c) => c.name === "Food")!;
    const rows = h.fake!.tbl("transactions");
    for (let i = 0; i < 2500; i++) {
      rows.push({ id: `cccccccc-0000-4000-8000-${String(i).padStart(12, "0")}`, owner_id: FAKE_USER, tx_date: "2026-12-01", type: "expense", account_id: a.id, category_id: food.id, amount: 1000, note: "", archived_at: null, created_at: new Date(2026, 11, 1, 0, 0, i).toISOString(), transfer_group_id: null, transfer_direction: null });
    }
    expect(await h.repos.transactions.list()).toHaveLength(2500);
  });
  it("a category in use cannot be deleted; an unused one is archived together with its budget", async () => {
    const { h, a } = await setup();
    await h.repos.transactions.create(exp(a.id, { subcategory: "Groceries" }));
    await expect(h.repos.categories.remove("Food")).rejects.toBeInstanceOf(ConflictError);
    await h.repos.categories.create({ name: "Gifts", kind: "expense", subcategories: [], essential: false, fixed: false, debt: false });
    await h.repos.budgets.upsert({ month: "2026-12", category: "Gifts", amount: 100 });
    await h.repos.categories.remove("Gifts");
    expect((await h.repos.budgets.list()).map((b) => b.category)).not.toContain("Gifts");
    expect((await h.repos.categories.list()).map((c) => c.name)).not.toContain("Gifts");
  });
  it("same category name under income and expense is reported as ambiguous", async () => {
    const { h } = await setup();
    await h.repos.categories.create({ name: "Other", kind: "expense", subcategories: [], essential: false, fixed: false, debt: false });
    await h.repos.categories.create({ name: "Other", kind: "income", subcategories: [], essential: false, fixed: false, debt: false });
    await expect(h.repos.categories.update("Other", { debt: true })).rejects.toBeInstanceOf(ConflictError);
  });
  it("budget month format and expense-only category are enforced", async () => {
    const { h } = await setup();
    await expect(h.repos.budgets.upsert({ month: "2026-13", category: "Food", amount: 1 })).rejects.toBeInstanceOf(InvalidInputError);
    await expect(h.repos.budgets.upsert({ month: "2026-12", category: "Salary", amount: 1 })).rejects.toBeInstanceOf(InvalidInputError);
  });
  it("budgets: a lost insert race falls back to updating the row", async () => {
    const { h } = await setup();
    const real = h.fake!.client.from.bind(h.fake!.client);
    let first = true;
    // Simulasikan penulis lain yang menyisipkan baris persis sebelum insert kita.
    (h.fake!.client as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      const q = real(t) as { insert: (p: unknown) => unknown };
      if (t === "budgets" && first) {
        const orig = q.insert.bind(q);
        q.insert = (p: unknown) => {
          if (first) { first = false; (real("budgets") as { insert: (x: unknown) => PromiseLike<unknown> }).insert({ ...(p as object) }).then(() => undefined); }
          return orig(p);
        };
      }
      return q;
    };
    const r = await h.repos.budgets.upsert({ month: "2026-12", category: "Food", amount: 777 });
    expect(r.amount).toBe(777);
    const rows = h.fake!.tbl("budgets").filter((x) => !x.archived_at);
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(777);
  });
  it("supabase finance factory is usable standalone (no extra settings dependency)", () => {
    const h = makeSupabase();
    expect(Object.keys(createSupabaseFinance(h.fake!.client)).sort()).toEqual(["accounts", "bills", "budgets", "categories", "debts", "savings", "transactions"]);
  });
});

describe("Supabase settings store", () => {
  it("creates then updates the same row; invalid stored thresholds fall back to defaults", async () => {
    const h = makeSupabase();
    const s = createSupabaseSettings(h.fake!.client);
    expect(await s.get()).toEqual({});
    await s.update({ financeHealth: { ...DEFAULT_THRESHOLDS, saveGood: 30 } });
    await s.update({ financeHealth: { ...DEFAULT_THRESHOLDS, saveGood: 35 } });
    expect(h.fake!.tbl("app_settings")).toHaveLength(1);
    expect((await s.get()).financeHealth?.saveGood).toBe(35);
    h.fake!.tbl("app_settings")[0].value = { saveGood: -5, junk: true };
    expect((await s.get()).financeHealth).toEqual(DEFAULT_THRESHOLDS);
  });
  it("a row saved without the total balance limits loads with defaults and saves again", async () => {
    const h = makeSupabase();
    const s = createSupabaseSettings(h.fake!.client);
    await s.update({ financeHealth: { ...DEFAULT_THRESHOLDS, saveGood: 30 } });
    const row = h.fake!.tbl("app_settings")[0];
    row.value = Object.fromEntries(Object.entries(row.value as object).filter(([k]) => k !== "balGood" && k !== "balRisk"));
    const loaded = (await s.get()).financeHealth!;
    expect(loaded).toEqual({ ...DEFAULT_THRESHOLDS, saveGood: 30 });
    await s.update({ financeHealth: { ...loaded, balGood: 4 } });
    expect((await s.get()).financeHealth).toEqual({ ...DEFAULT_THRESHOLDS, saveGood: 30, balGood: 4 });
  });
  it("a failing save is an error (never silently ignored)", async () => {
    const h = makeSupabase({ failOn: { "app_settings.update": { code: "42501", message: "permission denied for table app_settings" } } });
    const s = createSupabaseSettings(h.fake!.client);
    await expect(s.update({ financeHealth: DEFAULT_THRESHOLDS })).rejects.toBeInstanceOf(UnavailableError);
  });
});
