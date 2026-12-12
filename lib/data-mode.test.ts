import { describe, expect, it } from "vitest";
import { DATA_MODE_MESSAGES, REQUIRE_EXPLICIT_DATA_MODE, resolveDataMode } from "./data-mode";

const ok = (mode: string, implicit = false) => ({ ok: true, mode, implicit });
const bad = (reason: string) => ({ ok: false, reason });

describe("resolveDataMode (fail closed)", () => {
  it("development/test: empty defaults to memory; memory and supabase are accepted", () => {
    expect(resolveDataMode({ APP_ENV: "development", AUTH_MODE: "demo" })).toEqual(ok("memory"));
    expect(resolveDataMode({})).toEqual(ok("memory"));
    expect(resolveDataMode({ DATA_MODE: "memory", APP_ENV: "development", AUTH_MODE: "demo" })).toEqual(ok("memory"));
    expect(resolveDataMode({ DATA_MODE: " Supabase ", APP_ENV: "development", AUTH_MODE: "supabase" })).toEqual(ok("supabase"));
  });
  it("rejects unknown values everywhere", () => {
    for (const env of ["development", "staging", "production", ""]) {
      expect(resolveDataMode({ DATA_MODE: "sheets", APP_ENV: env })).toEqual(bad("invalid-mode"));
      expect(resolveDataMode({ DATA_MODE: "true", APP_ENV: env })).toEqual(bad("invalid-mode"));
    }
  });
  it("staging/production with real sign-in: explicit memory is refused", () => {
    for (const env of ["staging", "production", "PRODUCTION"]) {
      expect(resolveDataMode({ DATA_MODE: "memory", APP_ENV: env, AUTH_MODE: "supabase" })).toEqual(bad("memory-in-deployed-env"));
      expect(resolveDataMode({ DATA_MODE: "memory", APP_ENV: env })).toEqual(bad("memory-in-deployed-env")); // AUTH_MODE default = supabase
    }
  });
  it("staging/production: supabase is accepted and not implicit", () => {
    expect(resolveDataMode({ DATA_MODE: "supabase", APP_ENV: "production", AUTH_MODE: "supabase" })).toEqual(ok("supabase"));
    expect(resolveDataMode({ DATA_MODE: "supabase", APP_ENV: "staging" })).toEqual(ok("supabase"));
  });
  it("supabase data requires supabase auth", () => {
    expect(resolveDataMode({ DATA_MODE: "supabase", APP_ENV: "development", AUTH_MODE: "demo" })).toEqual(bad("supabase-needs-supabase-auth"));
  });
  it("transition: empty DATA_MODE on staging/production runs as IMPLICIT memory (UI warns), unless strict", () => {
    expect(resolveDataMode({ APP_ENV: "production", AUTH_MODE: "supabase" }, { requireExplicit: false })).toEqual(ok("memory", true));
    expect(resolveDataMode({ APP_ENV: "staging" }, { requireExplicit: false })).toEqual(ok("memory", true));
  });
  it("strict (REQUIRE_EXPLICIT_DATA_MODE): empty DATA_MODE on staging/production is refused", () => {
    expect(resolveDataMode({ APP_ENV: "production", AUTH_MODE: "supabase" }, { requireExplicit: true })).toEqual(bad("missing-in-deployed-env"));
    expect(resolveDataMode({ APP_ENV: "staging", DATA_MODE: "  " }, { requireExplicit: true })).toEqual(bad("missing-in-deployed-env"));
    // development is never forced
    expect(resolveDataMode({ APP_ENV: "development", AUTH_MODE: "demo" }, { requireExplicit: true })).toEqual(ok("memory"));
  });
  it("every refusal reason has a message", () => {
    for (const r of ["invalid-mode", "memory-in-deployed-env", "missing-in-deployed-env", "supabase-needs-supabase-auth"] as const) {
      expect(DATA_MODE_MESSAGES[r]).toMatch(/DATA_MODE/);
    }
  });
  it("the shipped default is the documented transition value", () => {
    expect(REQUIRE_EXPLICIT_DATA_MODE).toBe(false);
  });
});
