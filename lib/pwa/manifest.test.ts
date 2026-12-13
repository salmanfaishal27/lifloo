import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const pub = (p: string) => join(process.cwd(), "public", p);
const pngSize = (p: string) => {
  const b = readFileSync(pub(p));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), sig: b.subarray(0, 8).toString("hex") };
};

describe("PWA manifest", () => {
  const m = manifest();

  it("dapat dipasang: nama, layar penuh, start_url di dalam scope", () => {
    expect(m.name).toContain("LIFLOO");
    expect(m.short_name).toBe("LIFLOO");
    expect(m.display).toBe("standalone");
    expect(m.scope).toBe("/");
    expect(m.start_url?.startsWith("/")).toBe(true);
  });

  it("start_url bukan halaman login dan tidak membuka data tanpa sesi (middleware tetap berlaku)", () => {
    expect(m.start_url).not.toBe("/login");
  });

  it("ikon: ada 192, 512, dan maskable 512; berkasnya benar-benar ada dengan ukuran yang diklaim", () => {
    const icons = m.icons ?? [];
    const want = [
      ["/icons/icon-192.png", 192, "any"],
      ["/icons/icon-512.png", 512, "any"],
      ["/icons/maskable-512.png", 512, "maskable"],
    ] as const;
    for (const [src, size, purpose] of want) {
      const icon = icons.find((i) => i.src === src);
      expect(icon, src).toBeTruthy();
      expect(icon?.purpose).toBe(purpose);
      expect(existsSync(pub(src.slice(1))), `${src} ada`).toBe(true);
      const s = pngSize(src.slice(1));
      expect(s.sig).toBe("89504e470d0a1a0a");
      expect([s.w, s.h]).toEqual([size, size]);
    }
  });

  it("apple-touch-icon 180x180 dan favicon ada", () => {
    const s = pngSize("icons/apple-touch-icon.png");
    expect([s.w, s.h]).toEqual([180, 180]);
    expect(existsSync(pub("favicon.ico"))).toBe(true);
    expect(existsSync(pub("icons/icon-32.png"))).toBe(true);
  });

  it("warna latar dan tema sama dengan tema gelap aplikasi", () => {
    expect(m.background_color).toBe("#100d18");
    expect(m.theme_color).toBe("#100d18");
  });
});
