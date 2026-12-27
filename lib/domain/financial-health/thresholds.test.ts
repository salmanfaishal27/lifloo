import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, resolveThresholds, THRESHOLD_GROUPS, THRESHOLD_KEYS, validateThresholds, type ThresholdKey } from "./thresholds";

const ok = (patch: Partial<Record<ThresholdKey, unknown>> = {}) => validateThresholds({ ...DEFAULT_THRESHOLDS, ...patch });
const err = (patch: Partial<Record<ThresholdKey, unknown>>) => {
  const r = ok(patch);
  if (r.ok) throw new Error("expected validation to fail");
  return r.errors;
};

describe("default thresholds (owner-approved)", () => {
  it("match the approved values", () => {
    expect(DEFAULT_THRESHOLDS).toMatchObject({
      saveGood: 20, saveRisk: 5, emTarget: 6, emRisk: 1, balGood: 3, balRisk: 1, budNear: 80, budPace: 110, projWatch: 100, projRisk: 125,
      cashGood: 1.5, cashRisk: 1, debtWatch: 15, debtRisk: 35, essWatch: 60, essRisk: 75, trendPct: 25, trendMin: 100_000,
      minDays: 14, billDays: 14,
    });
  });
  it("are frozen and valid", () => {
    expect(Object.isFrozen(DEFAULT_THRESHOLDS)).toBe(true);
    expect(ok()).toEqual({ ok: true, value: { ...DEFAULT_THRESHOLDS } });
  });
  it("every key appears exactly once in the settings form groups", () => {
    const keys = THRESHOLD_GROUPS.flatMap((g) => g.fields.map((f) => f.key)).sort();
    expect(keys).toEqual([...THRESHOLD_KEYS].sort());
  });
});

describe("validateThresholds", () => {
  it("accepts numeric strings, including thousands separators", () => {
    const r = ok({ trendMin: "250,000", saveGood: "25" });
    expect(r.ok && r.value.trendMin).toBe(250_000);
    expect(r.ok && r.value.saveGood).toBe(25);
  });
  it("rejects empty, NaN, negative and non-numeric input", () => {
    for (const bad of ["", "   ", "abc", -1, "-5", NaN, null, undefined, Infinity]) {
      expect(err({ saveGood: bad }).saveGood).toBe("Enter a number of 0 or more.");
    }
  });
  it("reports every missing key", () => {
    const r = validateThresholds({});
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual([...THRESHOLD_KEYS].sort());
  });
  it("risk level must be strictly below the good level", () => {
    expect(err({ saveRisk: 20 }).saveRisk).toMatch(/lower than the on-track rate \(20%\)/);
    expect(err({ saveRisk: 25 }).saveRisk).toBeDefined();
    expect(err({ emRisk: 6 }).emRisk).toMatch(/lower than the target \(6 months\)/);
    expect(err({ balRisk: 3 }).balRisk).toMatch(/on-track level \(3 months\)/);
    expect(err({ debtWatch: 35 }).debtWatch).toMatch(/at-risk level \(35%\)/);
    expect(err({ essWatch: 75 }).essWatch).toMatch(/at-risk level \(75%\)/);
    expect(err({ cashRisk: 1.5 }).cashRisk).toMatch(/on-track level \(1.5×\)/);
    expect(err({ projWatch: 125 }).projWatch).toMatch(/at-risk level \(125%\)/);
    expect(ok({ saveRisk: 19.9 }).ok).toBe(true);
  });
  it("cash at-risk level cannot exceed 1×", () => {
    expect(err({ cashRisk: 1.2 }).cashRisk).toMatch(/Cannot be above 1×/);
    expect(ok({ cashRisk: 1 }).ok).toBe(true);
  });
  it("range checks: near-limit 1–100, days of records 1–90, bill look-ahead 1–60", () => {
    expect(err({ budNear: 0 }).budNear).toBe("Use a value from 1 to 100.");
    expect(err({ budNear: 101 }).budNear).toBeDefined();
    expect(ok({ budNear: 100 }).ok && ok({ budNear: 1 }).ok).toBe(true);
    expect(err({ minDays: 0 }).minDays).toBe("Use 1 to 90 days.");
    expect(err({ minDays: 91 }).minDays).toBeDefined();
    expect(err({ billDays: 0 }).billDays).toBe("Use 1 to 60 days.");
    expect(err({ billDays: 61 }).billDays).toBeDefined();
  });
  it("rupiah and day counts are rounded to whole numbers", () => {
    const r = ok({ trendMin: 100_000.6, minDays: 14.4, billDays: 7.6 });
    expect(r.ok && [r.value.trendMin, r.value.minDays, r.value.billDays]).toEqual([100_001, 14, 8]);
  });
  it("an ordering error does not hide on a field that already has a format error", () => {
    const e = err({ saveGood: "x", saveRisk: 50 });
    expect(e.saveGood).toBe("Enter a number of 0 or more.");
    expect(e.saveRisk).toBeUndefined();
  });
});

describe("resolveThresholds", () => {
  it("fills missing keys with defaults", () => {
    expect(resolveThresholds({ saveGood: 30 })).toEqual({ ...DEFAULT_THRESHOLDS, saveGood: 30 });
    expect(resolveThresholds(null)).toEqual({ ...DEFAULT_THRESHOLDS });
  });
  it("settings saved before the total balance limits existed keep the owner's values and can be saved again", () => {
    const old: Partial<typeof DEFAULT_THRESHOLDS> = { ...DEFAULT_THRESHOLDS, saveGood: 30, emTarget: 9 };
    delete (old as Record<string, unknown>).balGood; delete (old as Record<string, unknown>).balRisk;
    const loaded = resolveThresholds(old);
    expect(loaded).toEqual({ ...DEFAULT_THRESHOLDS, saveGood: 30, emTarget: 9 });
    expect(validateThresholds(Object.fromEntries(THRESHOLD_KEYS.map((k) => [k, String(loaded[k])])))).toEqual({ ok: true, value: loaded });
  });
  it("falls back to full defaults when the stored value is invalid", () => {
    expect(resolveThresholds({ saveGood: 3, saveRisk: 9 })).toEqual({ ...DEFAULT_THRESHOLDS });
  });
});
