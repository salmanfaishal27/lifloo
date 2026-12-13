/** recategorize: kontrak yang sama untuk adapter memory, Supabase (fake) dan HTTP -> API -> Supabase (fake). SQL nyata diuji di supabase/tests (PGlite). */
import { describe, expect, it } from "vitest";
import type { Category } from "../domain/types";
import { apiFetchFor, makeHttp, makeMemory, makeSupabase, type Harness } from "../testing/harness";
import { createFakeSupabase } from "../testing/fake-supabase";
import { createHttpFinance } from "../adapters/http";
import { createSupabaseSlice } from "../adapters/supabase";
import { InvalidInputError, NotConnectedError, RECATEGORIZE_UNAVAILABLE_MESSAGE } from "./errors";
import { RECATEGORIZE_MAX } from "./index";

const cat = (name: string, kind: Category["kind"], subs: string[] = []): Category => ({ name, kind, subcategories: subs, essential: false, fixed: false, debt: false });

async function setup(h: Harness) {
  const a = await h.repos.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 1_000_000 });
  for (const c of [cat("Uncategorized", "expense"), cat("Food", "expense", ["Groceries"]), cat("Salary", "income")]) await h.repos.categories.create(c);
  const mk = (category: string, note: string, kind: "expense" | "income" = "expense") =>
    h.repos.transactions.create({ date: "2026-12-05", kind, amount: 10_000, accountId: a.id, category, subcategory: "", note });
  const u = [await mk("Uncategorized", "u1"), await mk("Uncategorized", "u2"), await mk("Uncategorized", "u3")];
  const food = await mk("Food", "already food");
  const inc = await mk("Salary", "pay", "income");
  const cats = async (ids: string[]) => { const all = await h.repos.transactions.list(); return ids.map((i) => all.find((t) => t.id === i)?.category); };
  return { a, u, food, inc, cats };
}

for (const make of [makeMemory, makeSupabase, makeHttp] as const) {
  describe(`recategorize contract: ${make().name}`, () => {
    it("moves only the Uncategorized expenses that were listed; others untouched; returns the count", async () => {
      const h = make(); const s = await setup(h);
      const r = await h.repos.transactions.recategorize({ category: "Food", ids: [s.u[0].id, s.u[1].id, s.food.id, s.inc.id] });
      expect(r).toEqual({ moved: 2 });
      expect(await s.cats([s.u[0].id, s.u[1].id, s.u[2].id, s.food.id, s.inc.id])).toEqual(["Food", "Food", "Uncategorized", "Food", "Salary"]);
    });
    it("supports a subcategory target", async () => {
      const h = make(); const s = await setup(h);
      expect(await h.repos.transactions.recategorize({ category: "Food", subcategory: "Groceries", ids: [s.u[2].id] })).toEqual({ moved: 1 });
      const t = (await h.repos.transactions.list()).find((x) => x.id === s.u[2].id)!;
      expect([t.category, t.subcategory]).toEqual(["Food", "Groceries"]);
    });
    it("is idempotent: repeating the same call moves nothing more", async () => {
      const h = make(); const s = await setup(h);
      const ids = s.u.map((t) => t.id);
      expect((await h.repos.transactions.recategorize({ category: "Food", ids })).moved).toBe(3);
      expect((await h.repos.transactions.recategorize({ category: "Food", ids })).moved).toBe(0);
    });
    it("rejects Uncategorized as target, income category as target, unknown category", async () => {
      const h = make(); const s = await setup(h);
      for (const category of ["Uncategorized", "Salary", "Nope"]) {
        await expect(h.repos.transactions.recategorize({ category, ids: [s.u[0].id] })).rejects.toBeInstanceOf(InvalidInputError);
      }
      expect(await s.cats([s.u[0].id])).toEqual(["Uncategorized"]);
    });
    it(`rejects more than ${RECATEGORIZE_MAX} ids and changes nothing`, async () => {
      const h = make(); const s = await setup(h);
      const ids = [s.u[0].id, ...Array.from({ length: RECATEGORIZE_MAX }, (_, i) => `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`)];
      await expect(h.repos.transactions.recategorize({ category: "Food", ids })).rejects.toThrow();
      expect(await s.cats([s.u[0].id])).toEqual(["Uncategorized"]);
    });
  });
}

describe("recategorize: validation at the API boundary", () => {
  it("HTTP rejects an empty list, a bad id and 201 ids before touching data", async () => {
    const h = makeHttp(); const s = await setup(h);
    for (const ids of [[], ["not-a-uuid"], Array.from({ length: 201 }, (_, i) => `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`)]) {
      await expect(h.repos.transactions.recategorize({ category: "Food", ids })).rejects.toBeInstanceOf(InvalidInputError);
    }
    expect(await s.cats([s.u[0].id])).toEqual(["Uncategorized"]);
  });
  it("401 without a session", async () => {
    const http = createHttpFinance({ fetch: apiFetchFor(null), base: "http://localhost/api/v1" });
    await expect(http.repos.transactions.recategorize({ category: "Food", ids: ["bbbbbbbb-0000-4000-8000-000000000001"] })).rejects.toThrow();
  });
});

describe("recategorize: function missing in the database (migration not applied)", () => {
  it("Supabase adapter: NotConnectedError with the clear message, nothing changed", async () => {
    const h = makeSupabase({ missingTables: ["__recategorize_rpc"] }); const s = await setup(h);
    const err = await h.repos.transactions.recategorize({ category: "Food", ids: [s.u[0].id] }).catch((e) => e);
    expect(err).toBeInstanceOf(NotConnectedError);
    expect(err.message).toBe(RECATEGORIZE_UNAVAILABLE_MESSAGE);
    expect(await s.cats([s.u[0].id])).toEqual(["Uncategorized"]);
  });
  it("through HTTP: 501 is surfaced as NotConnectedError with the same message", async () => {
    const fake = createFakeSupabase({ missingTables: ["__recategorize_rpc"] });
    const slice = createSupabaseSlice(fake.client, { today: () => "2026-12-13" });
    const { settings, ...finance } = slice;
    const fetchImpl = apiFetchFor({ userId: "u", finance, settings, life: undefined as never, activities: undefined as never });
    const http = createHttpFinance({ fetch: fetchImpl, base: "http://localhost/api/v1" });
    const a = await http.repos.accounts.create({ name: "X", type: "Bank", purpose: "spendable", openingBalance: 0 });
    await http.repos.categories.create(cat("Uncategorized", "expense")); await http.repos.categories.create(cat("Food", "expense"));
    const t = await http.repos.transactions.create({ date: "2026-12-05", kind: "expense", amount: 5, accountId: a.id, category: "Uncategorized", subcategory: "", note: "n" });
    const err = await http.repos.transactions.recategorize({ category: "Food", ids: [t.id] }).catch((e) => e);
    expect(err).toBeInstanceOf(NotConnectedError);
    expect(err.message).toBe(RECATEGORIZE_UNAVAILABLE_MESSAGE);
  });
});

describe("categoryRules setting", () => {
  it("round-trips through the workspace for memory, Supabase(fake) and HTTP, and rejects invalid rules", async () => {
    for (const make of [makeMemory, makeSupabase, makeHttp] as const) {
      const h = make();
      expect((await h.workspace.get()).categoryRules).toEqual([]);
      await h.workspace.update({ categoryRules: [{ id: "r1", text: "grab", category: "Transport" }] });
      expect((await h.workspace.get()).categoryRules).toEqual([{ id: "r1", text: "grab", category: "Transport" }]);
      if (make !== makeMemory) await expect(h.workspace.update({ categoryRules: [{ id: "r1", text: "x", category: "Uncategorized" }] })).rejects.toThrow();
    }
  });
});
