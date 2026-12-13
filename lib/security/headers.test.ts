import { describe, expect, it } from "vitest";
import { buildCsp, securityHeaders, supabaseOrigin } from "./headers";

const SB = "https://abcdefgh.supabase.co";
const map = (h = securityHeaders({ supabaseUrl: SB })) => Object.fromEntries(h.map((x) => [x.key, x.value]));

describe("securityHeaders", () => {
  it("memuat semua header wajib", () => {
    const m = map();
    expect(m["Strict-Transport-Security"]).toBe("max-age=31536000; includeSubDomains");
    expect(m["Strict-Transport-Security"]).not.toContain("preload");
    expect(m["X-Content-Type-Options"]).toBe("nosniff");
    expect(m["X-Frame-Options"]).toBe("DENY");
    expect(m["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(m["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    for (const f of ["camera", "microphone", "geolocation", "payment", "usb"]) expect(m["Permissions-Policy"]).toContain(`${f}=()`);
    expect(m["Content-Security-Policy-Report-Only"]).toContain("frame-ancestors 'none'");
  });
  it("CSP tanpa unsafe-eval di produksi, dengan Supabase dari env", () => {
    const csp = buildCsp(`${SB}/rest/v1/`);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain(`connect-src 'self' ${SB} wss://abcdefgh.supabase.co`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).not.toMatch(/\*/);
  });
  it("unsafe-eval hanya saat dev", () => {
    expect(buildCsp(SB, { dev: true })).toContain("'unsafe-eval'");
  });
  it("tanpa env Supabase: tidak ada origin hardcoded", () => {
    const csp = buildCsp(undefined);
    expect(csp).not.toContain("supabase");
    expect(csp).toContain("connect-src 'self';");
  });
  it("supabaseOrigin menolak URL tidak valid / http non-lokal", () => {
    expect(supabaseOrigin("http://evil.example.com")).toBeNull();
    expect(supabaseOrigin("bukan url")).toBeNull();
    expect(supabaseOrigin("")).toBeNull();
    expect(supabaseOrigin("http://localhost:54321")).toBe("http://localhost:54321");
  });
});
