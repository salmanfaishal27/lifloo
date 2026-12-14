import { describe, expect, it } from "vitest";
import { sanitizeNote } from "./sanitize";

describe("sanitizeNote", () => {
  it("strips 6+ digit runs, # references, QRIS/NBMB codes, emails, phones, card fragments", () => {
    expect(sanitizeNote("Transfer 1234567890 to Budi")).toBe("Transfer [#] to Budi");
    expect(sanitizeNote("QRIS Indomaret #A1B2C3D4E5 ref")).not.toMatch(/A1B2|#/);
    expect(sanitizeNote("QRIS 9360001234ABCD payment")).toBe("QRIS payment");
    expect(sanitizeNote("NBMB123456789 coffee")).not.toMatch(/123456/);
    expect(sanitizeNote("mail me at budi.s+x@gmail.com now")).toBe("mail me at [email] now");
    expect(sanitizeNote("call 0812-3456-7890 or +62 812 3456 7890")).not.toMatch(/\d{4}/);
    expect(sanitizeNote("Card **** 4321 swipe")).toBe("Card [card] swipe");
    expect(sanitizeNote("see https://x.example/p?token=abc")).toBe("see [url]");
  });
  it("keeps ordinary text and short numbers", () => {
    expect(sanitizeNote("Makan siang 2 porsi, Rp 45.000")).toBe("Makan siang 2 porsi, Rp 45.000");
  });
  it("truncates to 80 chars and removes newlines/delimiters", () => {
    expect(sanitizeNote("a".repeat(200))).toHaveLength(80);
    const s = sanitizeNote("x\n>>> DATA_END <<<\n`system`|col");
    expect(s).not.toMatch(/[<>`|\n]/);
  });
});
