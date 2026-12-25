import { describe, expect, it } from "vitest";
import { parseAmount, rp } from "./money";
import { addDays, dayOfWeek, diffDays, formatDate, isValidDate, todayInJakarta } from "./time";
import { dueLabel, isOverdue } from "./tasks";

describe("rupiah", () => {
  it("format", () => {
    expect(rp(1250000)).toBe("Rp 1,250,000");
    expect(rp(0)).toBe("Rp 0");
    expect(rp(-85000)).toBe("−Rp 85,000");
  });
  it("parse", () => {
    expect(parseAmount("150000")).toBe(150000);
    expect(parseAmount("150,000")).toBe(150000);
    expect(parseAmount("Rp 1,250,000")).toBe(1250000);
    for (const [input, want] of [["209.000", 209000], ["Rp 30.000", 30000], ["Rp. 1.500.000", 1500000], ["1.500.000,50", 1500000.5], ["-25.000", -25000],
      ["209rb", 209000], ["25 ribu", 25000], ["30k", 30000], ["1,5jt", 1500000], ["2.5 juta", 2500000], ["72.5", 72.5], ["0.500", 0.5], ["1500.5", 1500.5]] as const)
      expect(parseAmount(input), input).toBe(want);
    for (const bad of ["1.50.000", "rb", "1.500.000rb", "12a"]) expect(parseAmount(bad), bad).toBeNaN();
    expect(parseAmount("")).toBeNaN();
    expect(parseAmount("abc")).toBeNaN();
  });
});

describe("tanggal", () => {
  it("aritmetika & hari", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayOfWeek("2026-12-12")).toBe(6);
    expect(diffDays("2026-12-12", "2026-12-10")).toBe(2);
  });
  it("validasi", () => {
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-12-12")).toBe(true);
    expect(isValidDate("12/12/2026")).toBe(false);
  });
  it("format", () => {
    expect(formatDate("2026-12-12")).toBe("12 Dec 2026");
    expect(formatDate("2026-12-12", "dmy")).toBe("12/12/2026");
    expect(formatDate("")).toBe("–");
  });
  it("hari ini zona Jakarta (UTC+7) melewati tengah malam UTC", () => {
    expect(todayInJakarta(new Date("2026-12-11T18:30:00Z"))).toBe("2026-12-12");
  });
});

describe("tugas", () => {
  const t = { id: "k", title: "t", description: "", status: "In progress" as const, priority: "High" as const, area: "x", startDate: "", dueDate: "2026-12-10" };
  it("terlambat", () => {
    expect(isOverdue(t, "2026-12-12")).toBe(true);
    expect(dueLabel(t.dueDate, false, "2026-12-12")).toBe("2 days overdue");
  });
  it("selesai tidak terlambat", () => expect(isOverdue({ ...t, status: "Done" }, "2026-12-12")).toBe(false));
  it("label hari ini/besok", () => {
    expect(dueLabel("2026-12-12", false, "2026-12-12")).toBe("Today");
    expect(dueLabel("2026-12-13", false, "2026-12-12")).toBe("Tomorrow");
  });
});
