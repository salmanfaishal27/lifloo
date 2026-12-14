import { describe, expect, it } from "vitest";
import { ANALYSIS_CACHE_KEY, ANALYSIS_SECTIONS, SECTION_TITLE_ID, missingSections, sectionTitle, clearAnalysis, loadAnalysis, parseCached, saveAnalysis, splitReport, type KvStorage } from "./analysis-cache";

const mem = (): KvStorage & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const rec = { report: "Overall condition: ok", scope: "summary" as const, period: "month" as const, generatedAt: "2026-12-14T10:00:00.000Z" };

describe("analysis cache", () => {
  it("round-trips and clears", () => {
    const s = mem();
    expect(saveAnalysis(s, rec)).toBe(true);
    expect(s.m.has(ANALYSIS_CACHE_KEY)).toBe(true);
    expect(loadAnalysis(s)).toEqual(rec);
    clearAnalysis(s);
    expect(loadAnalysis(s)).toBeNull();
  });
  it("rejects corrupt, malformed or oversized entries", () => {
    for (const raw of [null, "", "{", "null", "[]", JSON.stringify({ ...rec, scope: "all" }), JSON.stringify({ ...rec, period: "year" }), JSON.stringify({ ...rec, generatedAt: "nope" }), JSON.stringify({ ...rec, report: "" }), JSON.stringify({ ...rec, report: "x".repeat(20_001) })]) {
      expect(parseCached(raw as string | null), String(raw).slice(0, 30)).toBeNull();
    }
  });
  it("drops unknown extra fields", () => {
    expect(parseCached(JSON.stringify({ ...rec, secret: "x" }))).toEqual(rec);
  });
  it("tolerates missing/throwing storage", () => {
    const bad: KvStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(loadAnalysis(null)).toBeNull();
    expect(saveAnalysis(null, rec)).toBe(false);
    expect(loadAnalysis(bad)).toBeNull();
    expect(saveAnalysis(bad, rec)).toBe(false);
    expect(() => clearAnalysis(bad)).not.toThrow();
  });
});

describe("splitReport", () => {
  it("splits fixed headings, strips markdown bold, keeps unknown text as plain text", () => {
    const r = splitReport("Overall condition: Good.\nWhat changed:\nExpenses fell.\n**Watch out for:** rent\nSuggestions:\n- one\n- two\nData limits: short <b>x</b>");
    expect(r.sections.map((s) => s.title)).toEqual(["Overall condition", "What changed", "Watch out for", "Suggestions", "Data limits"]);
    expect(r.sections[0].body).toBe("Good.");
    expect(r.sections[1].body).toBe("Expenses fell.");
    expect(r.sections[2].body).toBe("rent");
    expect(r.sections[3].body).toBe("- one\n- two");
    expect(r.sections[4].body).toContain("<b>x</b>");   // returned as plain string; React escapes it on render
  });
  it("text without headings goes to intro", () => {
    expect(splitReport("just text")).toEqual({ intro: "just text", sections: [] });
  });
});

describe("section titles and completeness", () => {
  it("maps the five tokens to Indonesian titles", () => {
    expect(ANALYSIS_SECTIONS.map(sectionTitle)).toEqual(["Kondisi umum", "Perubahan", "Perlu diwaspadai", "Saran", "Batas data"]);
    expect(Object.keys(SECTION_TITLE_ID)).toEqual([...ANALYSIS_SECTIONS]);
    expect(sectionTitle("Other")).toBe("Other");
  });
  it("missingSections finds absent tokens", () => {
    const full = ANALYSIS_SECTIONS.map((t) => `${t}: x`).join("\n");
    expect(missingSections(full)).toEqual([]);
    expect(missingSections("Overall condition: a\nWhat changed: b\nSuggestions:\n- c")).toEqual(["Watch out for", "Data limits"]);
  });
  it("keeps the truncated flag through the cache", () => {
    const s = mem();
    saveAnalysis(s, { ...rec, truncated: true });
    expect(loadAnalysis(s)?.truncated).toBe(true);
  });
});
