import { describe, expect, it } from "vitest";
import { decideAccess } from "./guard";

const prod = { AUTH_MODE: "supabase", APP_ENV: "production" };
const dev = { AUTH_MODE: "demo", APP_ENV: "development" };

describe("decideAccess", () => {
  it("tanpa sesi → /login", () => {
    expect(decideAccess({ env: prod, pathname: "/overview", hasSupabaseSession: false })).toEqual({ type: "redirect", to: "/login" });
  });
  it("menyimpan tujuan (next) yang aman", () => {
    expect(decideAccess({ env: prod, pathname: "/finance", search: "?tab=a", hasSupabaseSession: false }))
      .toEqual({ type: "redirect", to: "/login?next=%2Ffinance%3Ftab%3Da" });
  });
  it("cookie sb- yang tak valid → reason=expired", () => {
    expect(decideAccess({ env: prod, pathname: "/overview", hasSupabaseSession: false, hadSupabaseCookie: true }))
      .toEqual({ type: "redirect", to: "/login?reason=expired" });
  });
  it("sesi valid lolos; /login dialihkan ke /overview", () => {
    expect(decideAccess({ env: prod, pathname: "/habits", hasSupabaseSession: true })).toEqual({ type: "next" });
    expect(decideAccess({ env: prod, pathname: "/login", hasSupabaseSession: true })).toEqual({ type: "redirect", to: "/overview" });
  });
  it("rute publik tanpa sesi", () => {
    expect(decideAccess({ env: prod, pathname: "/login", hasSupabaseSession: false })).toEqual({ type: "next" });
    expect(decideAccess({ env: prod, pathname: "/auth/callback", hasSupabaseSession: false })).toEqual({ type: "next" });
  });
  it("cookie demo DITOLAK di mode supabase", () => {
    expect(decideAccess({ env: prod, pathname: "/overview", demoCookie: "1", hasSupabaseSession: false })).toEqual({ type: "redirect", to: "/login" });
    expect(decideAccess({ env: { APP_ENV: "development" }, pathname: "/overview", demoCookie: "1", hasSupabaseSession: false })).toEqual({ type: "redirect", to: "/login" });
  });
  it("cookie demo diterima hanya di mode demo (development)", () => {
    expect(decideAccess({ env: dev, pathname: "/overview", demoCookie: "1", hasSupabaseSession: false })).toEqual({ type: "next" });
    expect(decideAccess({ env: dev, pathname: "/overview", hasSupabaseSession: true })).toEqual({ type: "redirect", to: "/login" });
  });
  it("AUTH_MODE=demo di luar development → menolak melayani, termasuk dengan cookie demo", () => {
    for (const APP_ENV of ["staging", "production", undefined]) {
      expect(decideAccess({ env: { AUTH_MODE: "demo", APP_ENV }, pathname: "/overview", demoCookie: "1", hasSupabaseSession: true }))
        .toEqual({ type: "refuse", reason: "demo-outside-development" });
      expect(decideAccess({ env: { AUTH_MODE: "demo", APP_ENV }, pathname: "/login", hasSupabaseSession: false }).type).toBe("refuse");
    }
  });
});
