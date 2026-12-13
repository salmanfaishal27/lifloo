import { describe, expect, it } from "vitest";
import { LAST_EXPORT_KEY, lastExportStatus, readLastExport, recordExport } from "./last-export";

const now = new Date("2026-12-14T10:00:00Z");
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("last export", () => {
  it("never when nothing stored or value corrupt", () => {
    expect(lastExportStatus(readLastExport(mem()), now).state).toBe("never");
    const s = mem(); s.setItem(LAST_EXPORT_KEY, "bukan-tanggal");
    expect(readLastExport(s)).toBeNull();
    expect(readLastExport(null)).toBeNull();
  });
  it("round trips and is fresh within 7 days", () => {
    const s = mem(); recordExport(s, new Date("2026-12-08T10:00:00Z"));
    const st = lastExportStatus(readLastExport(s), now);
    expect(st).toMatchObject({ state: "fresh", days: 6 });
  });
  it("exactly 7 days is still fresh, beyond is stale", () => {
    expect(lastExportStatus(new Date("2026-12-07T10:00:00Z"), now).state).toBe("fresh");
    expect(lastExportStatus(new Date("2026-12-07T09:59:59Z"), now).state).toBe("stale");
  });
  it("future timestamps do not go negative", () => {
    expect(lastExportStatus(new Date("2026-12-20T00:00:00Z"), now)).toMatchObject({ state: "fresh", days: 0 });
  });
  it("blocked storage does not throw", () => {
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(() => recordExport(bad, now)).not.toThrow();
    expect(readLastExport(bad)).toBeNull();
  });
});
