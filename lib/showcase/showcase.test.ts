import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRepositories } from "../adapters/memory";
import { decideAccess } from "../auth/guard";
import { isShowcase, resolveAuthMode, type AuthEnv } from "../auth/mode";
import { createContainer } from "../container";
import { resolveDataMode } from "../data-mode";
import { accountBalance } from "../domain/finance";
import { buildCheckinSet, streak } from "../domain/habits";
import { addDays, monthOf } from "../domain/time";
import { loadSnapshot } from "../repositories";
import { mcpConfig } from "../server/mcp";
import { getSupabaseConfig } from "../supabase/config";
import { createShowcaseSeed } from "./seed";
import { KEEP_DAYS, SHOWCASE_KEY, loadShowcase, saveShowcase } from "./store";

const show: AuthEnv = { AUTH_MODE: "showcase", APP_ENV: "showcase", DATA_MODE: "memory" };
const vars = (f: string) => JSON.parse(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""));
afterEach(() => vi.unstubAllEnvs());

describe("showcase mode is explicit and fail closed", () => {
  it("needs BOTH AUTH_MODE and APP_ENV", () => {
    expect(resolveAuthMode(show)).toEqual({ ok: true, mode: "showcase" });
    for (const APP_ENV of ["production", "staging", "development", "", undefined]) {
      expect(resolveAuthMode({ AUTH_MODE: "showcase", APP_ENV })).toEqual({ ok: false, reason: "showcase-mismatch" });
    }
    for (const AUTH_MODE of ["supabase", "demo", "", undefined]) {
      expect(resolveAuthMode({ AUTH_MODE, APP_ENV: "showcase" })).toEqual({ ok: false, reason: "showcase-mismatch" });
    }
  });
  it("refuses to serve when any real configuration is present", () => {
    expect(resolveAuthMode({ ...show, liveConfig: true })).toEqual({ ok: false, reason: "showcase-with-live-config" });
    expect(resolveAuthMode({ ...show, DATA_MODE: "supabase" })).toEqual({ ok: false, reason: "showcase-with-live-config" });
    expect(resolveDataMode({ ...show, DATA_MODE: "supabase" }).ok).toBe(false);
    for (const k of ["AUTH_MODE", "APP_ENV"]) vi.stubEnv(k, "showcase");
    vi.stubEnv("DATA_MODE", "memory");
    expect(isShowcase()).toBe(true);
    for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "ANTHROPIC_API_KEY", "NOTION_API_KEY", "GOOGLE_CALENDAR_ICS_URL"]) {
      vi.stubEnv(k, "https://x.test");
      expect(isShowcase(), k).toBe(false);
      vi.stubEnv(k, "");
    }
  });
  it("never builds a Supabase client, even with a URL and key set", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
    expect(getSupabaseConfig()).not.toBeNull();
    vi.stubEnv("APP_ENV", "showcase");
    expect(getSupabaseConfig()).toBeNull();
    expect(mcpConfig()).toBeNull();
  });
  it("serves pages without a session; API, MCP, OAuth, auth routes and every write are off", () => {
    const go = (pathname: string, method = "GET") => decideAccess({ env: show, pathname, method, hasSupabaseSession: false }).type;
    for (const p of ["/", "/overview", "/finance", "/settings", "/login", "/apiary"]) expect(go(p), p).toBe("next");
    for (const p of ["/api/v1/finance/snapshot", "/api/v1/ai/ask", "/api/v1/calendar/events", "/API/mcp", "/api/mcp", "/oauth/consent", "/auth/callback", "/auth/signout", "/.well-known/oauth-protected-resource"]) expect(go(p), p).toBe("off");
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(go("/login", m), m).toBe("off");
    expect(decideAccess({ env: { ...show, liveConfig: true }, pathname: "/overview", hasSupabaseSession: true }).type).toBe("refuse");
  });
  it("Wrangler: production stays on supabase auth; the demo is another Worker with no secrets", () => {
    const prod = vars("wrangler.jsonc"), demo = vars("wrangler.showcase.jsonc");
    expect(resolveAuthMode(prod.vars)).toEqual({ ok: true, mode: "supabase" });
    expect(resolveAuthMode(prod.env.staging.vars)).toEqual({ ok: true, mode: "supabase" });
    expect(resolveAuthMode(demo.vars)).toEqual({ ok: true, mode: "showcase" });
    expect(demo.name).not.toBe(prod.name);
    expect(demo.services[0].service).toBe(demo.name);
    expect(Object.keys(demo.vars).sort()).toEqual(["APP_ENV", "APP_TIMEZONE", "AUTH_MODE", "DATA_MODE"]);
    expect(readFileSync(".github/workflows/deploy.yml", "utf8")).not.toMatch(/showcase/i);
  });
});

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
  it("holds no email, phone number, account number or real brand", () => {
    const text = JSON.stringify(createShowcaseSeed(days[0]));
    expect(text).not.toMatch(/@|\+62|\b\d{10,}\b/);
    expect(text).not.toMatch(/BCA|Mandiri|Jago|BRI\b|GoPay|OVO|PLN|Netflix|Spotify|Honda|\bPT /);
  });
  it("edits survive a reload in the same browser without id clashes, then expire", async () => {
    const today = days[0], mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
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
