import { describe, expect, it } from "vitest";
import { resolveAuthMode } from "./mode";

describe("resolveAuthMode (fail closed)", () => {
  it("default supabase bila AUTH_MODE kosong", () => {
    expect(resolveAuthMode({ APP_ENV: "production" })).toEqual({ ok: true, mode: "supabase" });
    expect(resolveAuthMode({})).toEqual({ ok: true, mode: "supabase" });
  });
  it("demo hanya saat APP_ENV=development", () => {
    expect(resolveAuthMode({ AUTH_MODE: "demo", APP_ENV: "development" })).toEqual({ ok: true, mode: "demo" });
    for (const env of ["production", "staging", "", undefined, "dev", "Production"]) {
      expect(resolveAuthMode({ AUTH_MODE: "demo", APP_ENV: env })).toEqual({ ok: false, reason: "demo-outside-development" });
    }
  });
  it("nilai AUTH_MODE tidak dikenal ditolak", () => {
    expect(resolveAuthMode({ AUTH_MODE: "none", APP_ENV: "development" })).toEqual({ ok: false, reason: "invalid-mode" });
  });
});
