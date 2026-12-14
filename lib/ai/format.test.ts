import { describe, expect, it } from "vitest";
import { percent1, rupiah, rupiahShort } from "./format";

describe("AI number format", () => {
  it("rupiah uses dot thousands and handles negatives/rounding", () => {
    expect(rupiah(55667520)).toBe("Rp 55.667.520");
    expect(rupiah(0)).toBe("Rp 0");
    expect(rupiah(999)).toBe("Rp 999");
    expect(rupiah(-2211142)).toBe("-Rp 2.211.142");
    expect(rupiah(1000.6)).toBe("Rp 1.001");
  });
  it("rupiahShort", () => {
    expect(rupiahShort(55667520)).toBe("Rp 55,7 juta");
    expect(rupiahShort(1389343)).toBe("Rp 1,4 juta");
    expect(rupiahShort(2_500_000_000)).toBe("Rp 2,5 miliar");
    expect(rupiahShort(-11285909)).toBe("-Rp 11,3 juta");
    expect(rupiahShort(950000)).toBe("Rp 950.000");
  });
  it("percent1 uses a comma", () => {
    expect(percent1(37.26)).toBe("37,3%");
    expect(percent1(-33.333)).toBe("-33,3%");
    expect(percent1(0)).toBe("0,0%");
  });
});
