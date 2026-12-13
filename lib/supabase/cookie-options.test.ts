import { describe, expect, it } from "vitest";
import { hardenCookieOptions } from "./cookie-options";

describe("hardenCookieOptions", () => {
  it("HttpOnly + Secure di produksi, SameSite Lax, mempertahankan maxAge/path", () => {
    expect(hardenCookieOptions({ path: "/", maxAge: 100, httpOnly: false }, true)).toEqual({ path: "/", maxAge: 100, httpOnly: true, secure: true, sameSite: "lax" });
  });
  it("tidak Secure di non-produksi (http lokal), tetap HttpOnly", () => {
    const o = hardenCookieOptions(undefined, false);
    expect(o.secure).toBe(false);
    expect(o.httpOnly).toBe(true);
  });
  it("tidak menurunkan SameSite=strict", () => {
    expect(hardenCookieOptions({ sameSite: "strict" as const }, true).sameSite).toBe("strict");
  });
});
