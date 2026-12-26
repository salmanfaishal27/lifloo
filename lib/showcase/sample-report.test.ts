import { describe, expect, it } from "vitest";
import { missingSections } from "../ai/analysis-cache";
import { monthOf, monthRange, rp, sumByKind, totalBalance } from "../domain";
import { createEmptySeed } from "../adapters/memory/seed";
import { sampleReport } from "./sample-report";
import { createShowcaseSeed } from "./seed";

describe("sample report", () => {
  it("has every section and the figures shown on Finance > Summary, on any date", () => {
    for (const today of ["2027-01-01", "2027-02-28", "2026-12-26", "2027-03-31"]) {
      const d = createShowcaseSeed(today), text = sampleReport(d, today), r = monthRange(monthOf(today));
      expect(missingSections(text), today).toEqual([]);
      for (const n of [totalBalance(d.accounts, d.transactions), sumByKind(d.transactions, "income", r), sumByKind(d.transactions, "expense", r)]) expect(text, today).toContain(rp(n));
      expect(text).not.toMatch(/NaN|undefined|Infinity|\bAI\b|Claude|Anthropic/);
    }
  });
  it("survives a demo the visitor has emptied", () => {
    expect(missingSections(sampleReport(createEmptySeed(), "2026-12-26"))).toEqual([]);
  });
});
