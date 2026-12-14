import { describe, expect, it } from "vitest";
import { AI_LIMIT_DAY, AI_LIMIT_HOUR, createMemoryUsageStore, takeQuestion } from "./usage";

describe("takeQuestion", () => {
  it("allows up to the hourly limit then blocks with retry-after; next hour resets", async () => {
    const s = createMemoryUsageStore();
    const t = new Date("2026-12-14T10:05:00Z");
    for (let i = 0; i < AI_LIMIT_HOUR; i++) expect((await takeQuestion(s, t)).ok).toBe(true);
    const g = await takeQuestion(s, t);
    expect(g).toMatchObject({ ok: false, scope: "hour" });
    expect(g.ok === false && g.retryAfterSec).toBeGreaterThan(60);
    expect((await takeQuestion(s, new Date("2026-12-14T11:00:01Z"))).ok).toBe(true);
  });
  it("enforces the daily limit across hours and resets next day", async () => {
    const s = createMemoryUsageStore({ h: "2026-12-14T09", hn: 0, d: "2026-12-14", dn: AI_LIMIT_DAY });
    expect(await takeQuestion(s, new Date("2026-12-14T10:00:00Z"))).toMatchObject({ ok: false, scope: "day" });
    expect((await takeQuestion(s, new Date("2026-12-15T00:00:01Z"))).ok).toBe(true);
  });
  it("blocked questions do not write", async () => {
    const s = createMemoryUsageStore({ h: "2026-12-14T10", hn: AI_LIMIT_HOUR, d: "2026-12-14", dn: 5 });
    const before = JSON.stringify(s.value);
    await takeQuestion(s, new Date("2026-12-14T10:30:00Z"));
    expect(JSON.stringify(s.value)).toBe(before);
  });
});
