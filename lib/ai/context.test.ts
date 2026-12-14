import { describe, expect, it } from "vitest";
import type { Account, Transaction } from "../domain/types";
import { AI_MAX_CHARS, AI_MAX_ROWS, buildContext, keywords, monthsBack } from "./context";

const acc = (id: string, name: string, opening: number): Account => ({ id, name, type: "Bank", purpose: "spendable", openingBalance: opening });
const A = acc("11111111-1111-4111-8111-111111111111", "BCA", 1_000_000);
const B = acc("22222222-2222-4222-8222-222222222222", "Cash", 0);
let n = 0;
const tx = (date: string, kind: Transaction["kind"], amount: number, category: string, note = "", accountId = A.id): Transaction =>
  ({ id: `99999999-9999-4999-8999-${String(++n).padStart(12, "0")}`, date, kind, amount, accountId, category, subcategory: "", note });
const base = { today: "2026-12-14", timezone: "Asia/Jakarta", accounts: [A, B], balanceTxs: [] as Transaction[], readTruncated: false, question: "" };

describe("monthsBack", () => { it("12 calendar months including the current one", () => { expect(monthsBack("2026-12-14")).toBe("2026-01-01"); expect(monthsBack("2026-03-02")).toBe("2025-04-01"); }); });
describe("keywords", () => { it("drops stop words and short tokens", () => { expect(keywords("How much did I spend on Kopi at Starbucks?")).toEqual(["kopi", "starbucks"]); }); });

describe("buildContext", () => {
  it("aggregates income/expense per month and category, ignoring transfers, and reports balances by name only", () => {
    const txs = [
      tx("2026-12-10", "expense", 50_000, "Food", "lunch"), tx("2026-12-02", "expense", 30_000, "Food"), tx("2026-12-01", "income", 5_000_000, "Salary"),
      tx("2026-11-20", "expense", 100_000, "Transport"), tx("2026-12-03", "transfer", 999_999, ""),
    ];
    const r = buildContext({ ...base, txs, balanceTxs: [tx("2026-12-14", "expense", 20_000, "Food")], scope: "summary" });
    expect(r.text).toContain("2026-12 | 5000000 | 80000 | 4920000");
    expect(r.text).toContain("2026-11 | 0 | 100000 | -100000");
    expect(r.text).toContain("2026-12 | expense | Food | 80000");
    expect(r.text).toContain("BCA | Bank | 980000");
    expect(r.text).not.toContain("999999");
    expect(r.text).not.toContain("11111111");
    expect(r.text).not.toContain("[TRANSACTIONS]");
    expect(r.rows).toBe(0);
  });
  it("with_notes: lists sanitized rows, prefers keyword matches, caps rows", () => {
    const txs: Transaction[] = [];
    for (let i = 0; i < 700; i++) txs.push(tx("2026-12-01", "expense", 1000 + i, "Misc", `note ${i} 1234567890`));
    txs.push(tx("2026-02-01", "expense", 77_000, "Coffee", "Kopi Kenangan 99887766"));
    const r = buildContext({ ...base, txs, scope: "with_notes", question: "berapa pengeluaran kopi" });
    expect(r.rows).toBe(AI_MAX_ROWS);
    expect(r.truncated).toBe(true);
    expect(r.text).toContain("2026-02-01 | 77000 | expense | Coffee | BCA | Kopi Kenangan [#]");
    expect(r.text).not.toContain("1234567890");
    expect(r.chars).toBeLessThanOrEqual(AI_MAX_CHARS);
  });
  it("hard-caps total characters", () => {
    const txs = Array.from({ length: 300 }, (_, i) => tx("2026-12-01", "expense", 1, "C" + "x".repeat(50), "n".repeat(80) + i));
    const r = buildContext({ ...base, txs, scope: "with_notes" });
    expect(r.text.length).toBeLessThanOrEqual(AI_MAX_CHARS);
  });
});
