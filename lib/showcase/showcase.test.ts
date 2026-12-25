import { describe, expect, it, vi } from "vitest";
import { createMemoryRepositories } from "../adapters/memory";
import { createContainer } from "../container";
import { accountBalance } from "../domain/finance";
import { buildCheckinSet, streak } from "../domain/habits";
import { addDays, monthOf } from "../domain/time";
import { loadSnapshot } from "../repositories";
import { createShowcaseSeed } from "./seed";
import { KEEP_DAYS, SHOWCASE_KEY, browserStorage, clearDemo, demoStorage, loadShowcase, saveShowcase } from "./store";

describe("showcase data", () => {
  const days = ["2027-01-01", "2027-02-28", "2028-02-29", "2026-12-31", "2027-06-15"];
  it("follows today: nothing recorded in the future, budgets this month, balances never negative", async () => {
    for (const today of days) {
      const s = createShowcaseSeed(today);
      expect(s, today).toEqual(createShowcaseSeed(today));
      for (const l of [s.transactions, s.journal, s.checkins, s.notes]) for (const x of l) expect(x.date <= today, `${today} ${JSON.stringify(x)}`).toBe(true);
      expect(s.applications.every((a) => a.updatedOn <= today)).toBe(true);
      expect(new Set(s.transactions.map((t) => monthOf(t.date))).size).toBe(4);
      expect(s.budgets.every((b) => b.month === monthOf(today))).toBe(true);
      expect(s.tasks.some((t) => t.dueDate > today)).toBe(true);
      for (const a of s.accounts) expect(accountBalance(a, s.transactions), a.name).toBeGreaterThanOrEqual(0);
      const read = s.habits.find((h) => h.id === "h2")!;
      expect(streak(read, buildCheckinSet(s.checkins), today)).toBeGreaterThanOrEqual(12);
      expect(JSON.stringify(s.transactions)).not.toContain("NaN");
    }
  });
  it("uses only categories, subcategories and accounts that exist", () => {
    const s = createShowcaseSeed(days[0]);
    for (const t of s.transactions.filter((x) => x.kind !== "transfer")) {
      const c = s.categories.find((x) => x.name === t.category && x.kind === t.kind);
      expect(c, t.category).toBeDefined();
      if (t.subcategory) expect(c!.subcategories).toContain(t.subcategory);
      expect(s.accounts.some((a) => a.id === t.accountId)).toBe(true);
    }
  });
  it("fills every list, and debt and savings totals match the linked transactions", async () => {
    for (const today of days) {
      const c = createContainer({ showcaseToday: today });
      for (const [k, v] of Object.entries(c.initial)) if (Array.isArray(v)) expect(v.length, k).toBeGreaterThan(0);
      expect(await c.repositories.debts.list()).toEqual(c.initial.debts);
      expect(await c.repositories.savings.list()).toEqual(c.initial.savings);
    }
  });
  it("holds no email, phone number, account number or real brand", () => {
    const text = JSON.stringify(createShowcaseSeed(days[0]));
    expect(text).not.toMatch(/@|\+62|\b\d{10,}\b/);
    expect(text).not.toMatch(/BCA|Mandiri|Jago|BRI\b|GoPay|OVO|PLN|Netflix|Spotify|Honda|\bPT /);
  });
  it("edits survive a reload in the same browser without id clashes, then expire", async () => {
    const today = days[0], mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
    const c = createContainer({ showcaseToday: today });
    const add = (r: typeof c.repositories, title: string) => r.journal.create({ title, date: today, text: "", mood: 3, tags: [] });
    const first = await add(c.repositories, "one");
    saveShowcase(await loadSnapshot(c.repositories), today, st);
    const back = loadShowcase(today, c.initial, st)!;
    const r2 = createMemoryRepositories(back, { today: () => today });
    const second = await add(r2, "two");
    expect(second.id).not.toBe(first.id);
    expect((await r2.journal.list()).slice(-2).map((j) => j.title)).toEqual(["one", "two"]);
    saveShowcase(await loadSnapshot(r2), addDays(today, KEEP_DAYS), st); // simpan ulang tidak memperpanjang umur
    expect(loadShowcase(addDays(today, KEEP_DAYS), c.initial, st)).not.toBeNull();
    expect(loadShowcase(addDays(today, KEEP_DAYS + 1), c.initial, st)).toBeNull();
    for (const bad of ["{", "null", JSON.stringify({ since: today, data: { accounts: {} } })]) { mem.set(SHOWCASE_KEY, bad); expect(loadShowcase(today, c.initial, st)).toBeNull(); }
  });
});

describe("demo and real app share one browser storage", () => {
  const fake = () => {
    const m = new Map<string, string>();
    return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), m };
  };
  it("the demo neither reads nor overwrites the real layout, dismissals or AI report, and Reset leaves them alone", () => {
    const s = fake(), real = { lifloo_layout: "REAL", lifloo_fh_dismissals: "REAL", "lifloo.ai.analysis.v1": "REAL", lifloo_last_export: "REAL" };
    for (const [k, v] of Object.entries(real)) s.setItem(k, v);
    const demo = demoStorage(s);
    for (const k of Object.keys(real)) { expect(demo.getItem(k)).toBeNull(); demo.setItem(k, "DEMO"); expect(s.getItem(k)).toBe("REAL"); }
    demo.setItem(SHOWCASE_KEY, "{}");
    clearDemo(s);
    expect(Object.fromEntries(s.m)).toEqual(real);
  });
  it("browserStorage picks the prefixed store only for the demo", () => {
    const s = fake();
    vi.stubGlobal("window", { localStorage: s });
    try {
      browserStorage(true)!.setItem("a", "1"); browserStorage(false)!.setItem("a", "2");
      expect(Object.fromEntries(s.m)).toEqual({ "demo:a": "1", a: "2" });
    } finally { vi.unstubAllGlobals(); }
  });
});
