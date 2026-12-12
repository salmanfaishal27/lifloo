import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-redirect";

describe("safeNextPath", () => {
  it("menerima path internal", () => {
    expect(safeNextPath("/finance")).toBe("/finance");
    expect(safeNextPath("/finance?tab=budget#x")).toBe("/finance?tab=budget#x");
  });
  it("menolak open redirect", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "evil.com", "/a\nb", "http:/evil.com", "///evil.com"]) {
      expect(safeNextPath(bad)).toBe("/overview");
    }
  });
  it("menolak loop ke login/auth dan input kosong", () => {
    expect(safeNextPath("/login")).toBe("/overview");
    expect(safeNextPath("/auth/callback?code=1")).toBe("/overview");
    expect(safeNextPath(null)).toBe("/overview");
    expect(safeNextPath("", "/x")).toBe("/x");
    expect(safeNextPath("/" + "a".repeat(600))).toBe("/overview");
  });
});
