import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Satu alamat, dua isi: demo tanpa sesi, data nyata dengan sesi pemilik. Klien Supabase dipalsukan di batas paket. */
const h = vi.hoisted(() => ({
  cookies: [] as string[], claims: null as { sub: string } | null, isOwner: true as boolean | null,
  load: vi.fn(), created: vi.fn(),
}));
function client() {
  h.created();
  return { auth: { getClaims: async () => ({ data: h.claims ? { claims: h.claims } : null, error: null }) }, rpc: async () => ({ data: h.isOwner, error: h.isOwner === null ? {} : null }) };
}
vi.mock("@supabase/ssr", () => ({ createServerClient: () => client() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => client() }));
vi.mock("@/lib/repositories", async (orig) => ({ ...(await orig<object>()), loadSnapshot: h.load }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => h.cookies.map((name) => ({ name, value: "x" })) }),
  headers: async () => new Headers({ host: "example.test" }),
}));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: () => null }));
vi.mock("@/components/providers/app-provider", () => ({ AppProvider: () => null }));
vi.mock("@/components/providers/toast", () => ({ ToastProvider: () => null }));
vi.mock("@/components/modal/dialog-provider", () => ({ DialogProvider: () => null }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AboutPage from "@/app/about/page";
import AppLayout, { generateMetadata } from "@/app/(app)/layout";
import { middleware } from "@/middleware";
import { API_ROUTES, handleApi } from "../api/router";
import { isDemoPage, isVisitor, OWNER_DEVICE_COOKIE } from "../auth/visitor";

const PAGES = ["overview", "finance", "activities", "habits", "goals", "journal", "health", "growth", "knowledge", "commitments", "assets", "insights", "settings"].map((p) => `/${p}`);
const SESSION = "sb-ref-auth-token.0";
const go = (path: string, cookies: Record<string, string> = {}, method = "GET") =>
  middleware(new NextRequest(`https://example.test${path}`, { method, headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") } }));
const passes = (r: Response) => r.headers.get("x-middleware-next") === "1";

beforeEach(() => {
  for (const [k, v] of Object.entries({ APP_ENV: "production", AUTH_MODE: "supabase", DATA_MODE: "supabase", NEXT_PUBLIC_SUPABASE_URL: "https://ref.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" })) vi.stubEnv(k, v);
  h.cookies = []; h.claims = null; h.isOwner = true; h.load.mockReset().mockResolvedValue({ real: true }); h.created.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("signed out", () => {
  it("every page opens as the demo and loads nothing from the database", async () => {
    for (const p of PAGES) expect(passes(await go(p)), p).toBe(true);
    const el = await AppLayout({ children: null });
    expect(el.key).toBe("demo");
    expect(el.props).toMatchObject({ mode: "memory", showcase: true, initial: undefined });
    expect(h.created).toHaveBeenCalledTimes(PAGES.length); // hanya middleware; layout tidak membuat klien sama sekali
    expect(h.load).not.toHaveBeenCalled();
  });
  it("no query, header or client flag turns the demo into real data", async () => {
    for (const p of ["/overview?demo=0", "/overview?showcase=false&mode=supabase"]) expect(passes(await go(p))).toBe(true);
    h.cookies = ["lifloo_demo_session", "showcase", "sb-ref-auth-token-code-verifier"];
    expect((await AppLayout({ children: null })).props.initial).toBeUndefined();
    expect(h.load).not.toHaveBeenCalled();
  });
  it("every /api/v1 route rejects, both at the middleware and in the router itself", async () => {
    expect(API_ROUTES.length).toBeGreaterThan(50);
    for (const r of API_ROUTES) {
      const path = "/api/v1/" + r.re.source.replace(/^\^|\$$/g, "").replaceAll("\\/", "/").replaceAll("([^/]+)", "x").replaceAll("(\\d{4}-\\d{2}-\\d{2})", "2026-12-01");
      expect(r.re.test(path.slice(8)), path).toBe(true);
      expect((await go(path, {}, r.method)).status, `${r.method} ${path}`).toBe(401);
      const res = await handleApi(new Request(`https://example.test${path}`, { method: r.method, headers: { origin: "https://example.test", host: "example.test" } }), { getContext: async () => null });
      expect(res.status, `${r.method} ${path}`).toBe(401);
    }
  });
  it("other API, OAuth and unknown routes and non-GET requests stay closed", async () => {
    for (const p of ["/api/v1/nope", "/api/backup", "/api/capture"]) expect((await go(p)).status, p).toBe(401);
    for (const p of ["/oauth/consent?authorization_id=a", "/admin"]) expect((await go(p)).headers.get("location"), p).toContain("/login?next=");
    expect((await go("/overview", {}, "POST")).headers.get("location")).toContain("/login");
    expect(isDemoPage("/overviewx")).toBe(false);
  });
});

describe("about page", () => {
  it("opens for everyone, while nearby paths and the API still need a session", async () => {
    for (const c of [{}, { [OWNER_DEVICE_COOKIE]: "1" }] as Record<string, string>[]) {
      expect(passes(await go("/about", c))).toBe(true);
      for (const p of ["/about/x", "/aboutx"]) expect((await go(p, c)).headers.get("location"), p).toContain("/login?");
      for (const p of ["/api/v1/finance/snapshot", "/api/v1/about"]) expect((await go(p, c)).status, p).toBe(401);
    }
  });
  it("links back to the demo and to the code, and loads no data", () => {
    const html = renderToStaticMarkup(createElement(AboutPage));
    expect(html).toContain('href="/overview"');
    expect(html).toContain('href="https://github.com/salmanfaishal27/lifloo"');
    expect(html).not.toMatch(/@|\bAI\b|Claude|Anthropic/);
    expect(h.created).not.toHaveBeenCalled();
    expect(h.load).not.toHaveBeenCalled();
  });
});

describe("the owner never lands in the demo by accident", () => {
  it("an expired session goes to sign-in and marks the device, so later visits do too", async () => {
    const first = await go("/finance?tab=debts", { [SESSION]: "x" });
    expect(first.headers.get("location")).toBe("https://example.test/login?reason=expired&next=%2Ffinance%3Ftab%3Ddebts");
    expect(first.headers.get("set-cookie")).toMatch(new RegExp(`${OWNER_DEVICE_COOKIE}=1;.*HttpOnly`, "i"));
    const later = await go("/overview", { [OWNER_DEVICE_COOKIE]: "1" }); // cookie sb-* sudah dihapus Supabase
    expect(later.headers.get("location")).toBe("https://example.test/login?reason=expired");
  });
  it("signing out does not set the marker again", async () => {
    expect((await go("/auth/signout", { [SESSION]: "x" }, "POST")).headers.get("set-cookie") ?? "").not.toContain(OWNER_DEVICE_COOKIE);
  });
  it("cookies emptied by sign-out count as gone, so signing out returns to the demo", async () => {
    const r = await go("/overview", { [OWNER_DEVICE_COOKIE]: "", [SESSION]: "" });
    expect(passes(r)).toBe(true);
    expect(r.headers.get("set-cookie") ?? "").not.toContain(OWNER_DEVICE_COOKIE);
  });
  it("a failing database or session check is an error, not the demo", async () => {
    h.cookies = [SESSION];
    await expect(AppLayout({ children: null })).rejects.toThrow("UNAUTHENTICATED");
    h.claims = { sub: "u" };
    h.load.mockRejectedValue(new Error("down"));
    await expect(AppLayout({ children: null })).rejects.toThrow("down");
  });
  it("a forged marker or session cookie gives no access", async () => {
    for (const c of [{ [OWNER_DEVICE_COOKIE]: "1" }, { [SESSION]: "forged" }] as Record<string, string>[]) {
      expect(passes(await go("/overview", c))).toBe(false);
      expect((await go("/api/v1/finance/snapshot", c)).status).toBe(401);
    }
    expect(isVisitor([OWNER_DEVICE_COOKIE])).toBe(false);
  });
});

describe("signed in", () => {
  it("the owner gets the real data", async () => {
    h.claims = { sub: "u" }; h.cookies = [SESSION];
    expect(passes(await go("/overview", { [SESSION]: "x" }))).toBe(true);
    const el = await AppLayout({ children: null });
    expect(el.key).toBe("real");
    expect(el.props).toMatchObject({ mode: "supabase", showcase: false, initial: { real: true } });
    expect(await generateMetadata()).toEqual({});
  });
  it("another Google account is refused; a failing owner check does not lock the owner out (RLS still applies)", async () => {
    h.claims = { sub: "stranger" }; h.cookies = [SESSION]; h.isOwner = false;
    await expect(AppLayout({ children: null })).rejects.toThrow("NOT_OWNER");
    h.isOwner = null;
    expect((await AppLayout({ children: null })).props.initial).toEqual({ real: true });
  });
  it("deep link and PWA start survive login; the consent page still asks to sign in first", async () => {
    expect((await go("/oauth/consent?authorization_id=abc")).headers.get("location")).toBe(`https://example.test/login?next=${encodeURIComponent("/oauth/consent?authorization_id=abc")}`);
    expect(passes(await go("/auth/callback?code=c&next=%2Ffinance"))).toBe(true);
    h.claims = { sub: "u" };
    for (const p of ["/overview", "/oauth/consent?authorization_id=abc"]) expect(passes(await go(p, { [SESSION]: "x" })), p).toBe(true);
  });
});

it("neither version may be stored by a shared cache", async () => {
  for (const [p, c] of [["/overview", {}], ["/overview", { [SESSION]: "x" }], ["/login", {}], ["/api/v1/settings", {}]] as const) {
    const r = await go(p, c);
    expect(r.headers.get("cache-control"), p).toMatch(/no-store/);
    expect(r.headers.get("vary")).toContain("Cookie");
  }
});
