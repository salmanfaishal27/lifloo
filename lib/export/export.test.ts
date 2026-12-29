import { crc32 as nodeCrc32, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { accountBalance } from "../domain/finance";
import type { Account, Transaction } from "../domain/types";
import { InvalidInputError, UnavailableError } from "../repositories/errors";
import type { TxPage } from "../repositories";
import { buildExportFile, buildSummary, buildTables } from "./build";
import { collectExport } from "./collect";
import { csvCell, guardText, toCsv } from "./csv";
import { accountTotals, transactionTotals, transactionsTable, type ExportData } from "./datasets";
import { ExportCancelled, ExportError, fetchAllTransactions } from "./paginate";
import { buildXlsx, colRef, sheetNames } from "./xlsx";
import { crc32 } from "./zip";

/** Pembaca ZIP minimal untuk tes (membaca direktori pusat). */
function unzip(b: Uint8Array): Record<string, string> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Record<string, string> = {};
  let eocd = b.length - 22;
  while (dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  for (let i = 0; i < n; i++) {
    expect(dv.getUint32(p, true)).toBe(0x02014b50);
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csz = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
    const raw = b.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csz);
    const data = method === 0 ? raw : inflateRawSync(raw);
    expect(nodeCrc32(data)).toBe(crc);
    out[name] = new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}

const acc = (id: string, name: string, opening: number, trueOpening?: number): Account => ({ id, name, type: "Bank", purpose: "spendable", openingBalance: opening, trueOpeningBalance: trueOpening });
const tx = (id: string, date: string, kind: Transaction["kind"], amount: number, accountId: string, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, date, kind, amount, accountId, category: "Food", subcategory: "", note: "", ...extra });

describe("csv", () => {
  it("escapes per RFC 4180", () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("l1\nl2")).toBe('"l1\nl2"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(true)).toBe("true");
    expect(csvCell(-1250000)).toBe("-1250000");
  });
  it("neutralises formula starts in text but never numbers", () => {
    for (const s of ["=1+1", "+62812", "-cmd", "@SUM(A1)", "\tx", "\rx"]) expect(guardText(s)).toBe("'" + s);
    expect(guardText("Makan siang")).toBe("Makan siang");
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell(-5)).toBe("-5");
  });
  it("writes BOM, CRLF, header, and keeps Indonesian text", () => {
    const s = toCsv(["a", "b"], [["Rumah tangga — Kopi ☕", 1]]);
    expect(s.startsWith("\uFEFF")).toBe(true);
    expect(s).toBe("\uFEFFa,b\r\nRumah tangga — Kopi ☕,1\r\n");
  });
});

describe("zip + xlsx", () => {
  it("crc32 matches node", () => { const d = new TextEncoder().encode("LIFLOO export"); expect(crc32(d)).toBe(nodeCrc32(d)); });
  it("column letters and sheet names", () => {
    expect([0, 25, 26, 27, 701, 702].map(colRef)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
    expect(sheetNames(["Summary", "summary", "a/b:c?", "x".repeat(40)])).toEqual(["Summary", "summary (2)", "a b c", "x".repeat(31)]);
  });
  it("builds a workbook with numbers as numbers, text guarded, XML-safe", () => {
    const bytes = buildXlsx([{ name: "T", columns: ["n", "txt", "ok"], rows: [[1250000, "=1+1 <&>\u0001", true], [72.5, "multi\nline", null]] }, { name: "Empty", columns: ["x"], rows: [] }]);
    const f = unzip(bytes);
    expect(Object.keys(f)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/styles.xml"]));
    const s1 = f["xl/worksheets/sheet1.xml"];
    expect(s1).toContain('<c r="A2" s="2"><v>1250000</v></c>');
    expect(s1).toContain('<c r="A3"><v>72.5</v></c>');
    expect(s1).toContain("'=1+1 &lt;&amp;&gt;");
    expect(s1).not.toContain("\u0001");
    expect(s1).toContain('t="b"><v>1</v>');
    expect(f["xl/workbook.xml"]).toContain('name="T"');
    expect(f["xl/workbook.xml"]).toContain('name="Empty"');
  });
});

const accounts = [acc("a1", "BCA", 400, 1_000_000), acc("a2", "Cash", 0, 50_000)];
const txs: Transaction[] = [
  tx("t1", "2022-03-01", "income", 5_000_000, "a1", { category: "Salary" }),
  tx("t2", "2022-03-02", "expense", 150_000, "a1", { note: "=cmd|calc" }),
  tx("t3", "2022-03-03", "transfer", 300_000, "a1", { toAccountId: "a2", category: "" }),
  tx("t4", "2026-12-01", "expense", 20_000, "a2", { note: "Kopi, \"susu\"" }),
];
const data: ExportData = {
  accounts, transactions: txs,
  categories: [{ name: "Food", kind: "expense", subcategories: ["Kopi", "Makan"], essential: true, fixed: false, debt: false }],
  budgets: [{ month: "2026-12", category: "Food", amount: 1_000_000 }],
  bills: [{ id: "b1", name: "Listrik", amount: 300_000, dueDate: "2026-12-20", frequency: "Monthly", paid: false }],
  tasks: [{ id: "k1", title: "Pay tax", description: "", status: "Not started", priority: "High", area: "Money", startDate: "", dueDate: "2026-12-31", subtasks: [{ id: "s1", title: "Gather docs", done: false }] }],
  inbox: [{ id: "i1", title: "Idea", done: false }],
  activitiesAvailable: true,
  habits: [{ id: "h1", name: "Walk", days: [1, 3], target: "30 min", kind: "bangun" }],
  checkins: [{ habitId: "h1", date: "2026-12-02", note: "", time: "07:00" }],
  goals: [{ id: "g1", name: "Emergency fund", description: "", category: "Money", status: "Active", dueDate: "", method: "nilai", target: 1, current: 0, milestones: [{ id: "m1", title: "Half", dueDate: "", done: false }], log: [["2026-12-01", "start"]] }],
  journal: [{ id: "j1", date: "2026-12-01", title: "Day", text: "Hari ini baik", mood: 4, tags: ["a", "b"] }],
  assets: [{ id: "as1", name: "Laptop", boughtOn: "2025-01-01", price: 15_000_000, warrantyUntil: "", nextServiceDate: "", nextServiceTitle: "", estimatedValue: 9_000_000 }],
  health: { weight: [["2026-12-01", 70.5]], sleep: [7.5], water: 4, exercise: [["2026-12-01", "Run", 5, "km"]] },
};

describe("mapping and totals", () => {
  it("maps transactions with names, numbers and a stable order", () => {
    const t = transactionsTable([...txs].reverse(), accounts);
    expect(t.rows.map((r) => r[0])).toEqual(["t1", "t2", "t3", "t4"]);
    expect(t.rows[2].slice(2, 6)).toEqual(["transfer", 300_000, "BCA", "Cash"]);
    expect(typeof t.rows[0][3]).toBe("number");
  });
  it("account totals reconcile with accountBalance using the TRUE opening balance", () => {
    for (const a of accountTotals(accounts, txs)) {
      const src = accounts.find((x) => x.id === a.accountId)!;
      expect(a.closing).toBe(accountBalance({ ...src, openingBalance: src.trueOpeningBalance! }, txs));
    }
    expect(accountTotals(accounts, txs).map((a) => a.closing)).toEqual([1_000_000 + 5_000_000 - 150_000 - 300_000, 50_000 - 20_000 + 300_000]);
  });
  it("accounts sheet current balance equals the same computation", () => {
    const t = buildTables(data, { kind: "finance" }).find((x) => x.key === "accounts")!;
    expect(t.columns).toContain("current_balance_idr");
    expect(t.rows.map((r) => r[6])).toEqual([5_550_000, 330_000]);
  });
  it("transaction totals", () => {
    expect(transactionTotals(txs)).toEqual({ income: 5_000_000, expense: 170_000, loans: { given: 0, repaid: 0, shared: 0 }, transferCount: 1, count: 4, firstDate: "2022-03-01", lastDate: "2026-12-01" });
  });
  it("scopes pick the right datasets; unconnected modules are named, not exported", () => {
    expect(buildTables(data, { kind: "range", from: "2022-03-01" }).map((t) => t.key)).toEqual(["transactions"]);
    expect(buildTables(data, { kind: "finance" }).map((t) => t.key)).toEqual(["transactions", "accounts", "categories", "budgets", "bills"]);
    const all = buildTables(data, { kind: "all" }).map((t) => t.key);
    expect(all).toEqual(expect.arrayContaining(["tasks", "subtasks", "inbox", "habits", "habit_checkins", "goals", "journal", "assets", "health"]));
    expect(all).not.toContain("agenda");           // collected data has no agenda -> no sheet
    expect(buildTables({ ...data, agenda: [{ id: "a1", date: "2026-12-15", time: "", title: "Dentist", done: false }] }, { kind: "all" }).map((t) => t.key)).toContain("agenda");
    expect(buildTables({ ...data, agenda: [], agendaAvailable: false }, { kind: "all" }).map((t) => t.key)).not.toContain("agenda");
    const sum = buildSummary(data, { kind: "all" }, buildTables(data, { kind: "all" }), new Date("2026-12-13T00:00:00Z"));
    expect(sum.rows.map((r) => r[0])).toEqual(expect.arrayContaining(["Not exported: Knowledge", "Not exported: Growth", "Account: BCA"]));
    const noAct = buildTables({ ...data, activitiesAvailable: false }, { kind: "all" }).map((t) => t.key);
    expect(noAct).not.toContain("tasks");
  });
  it("range summary shows movement but no balances", () => {
    const sum = buildSummary(data, { kind: "range", from: "2022-03-01" }, buildTables(data, { kind: "range" }), new Date());
    const row = sum.rows.find((r) => r[0] === "Account: BCA")!;
    expect(row[1]).toBe(""); expect(row[3]).toBe(5_000_000);
  });
  it("xlsx and csv zip files have the expected names and content", () => {
    const now = new Date("2026-12-13T03:00:00Z");
    const x = buildExportFile(data, { kind: "all" }, "xlsx", now);
    expect(x.filename).toBe("lifloo-export-2026-12-13.xlsx");
    const f = unzip(x.bytes);
    expect(f["xl/workbook.xml"]).toContain('name="Summary"');
    expect(f["xl/workbook.xml"]).toContain('name="Transactions"');
    expect(f["xl/worksheets/sheet2.xml"]).toContain(">'=cmd|calc<");
    const c = buildExportFile(data, { kind: "finance" }, "csv", now);
    expect(c.filename).toBe("lifloo-export-2026-12-13-finance-csv.zip");
    const z = unzip(c.bytes);
    expect(Object.keys(z)).toEqual(["summary.csv", "transactions.csv", "accounts.csv", "categories.csv", "budgets.csv", "bills.csv"]);
    expect(z["transactions.csv"].startsWith("\uFEFFid,date")).toBe(true);
    expect(z["transactions.csv"]).toContain("'=cmd|calc");
    expect(z["transactions.csv"]).toContain('"Kopi, ""susu"""');
    const r = buildExportFile(data, { kind: "range", from: "2026-01-01" }, "csv", now);
    expect(r.filename).toBe("lifloo-export-2026-12-13-transactions.csv");
  });
});

const mkTx = (i: number): Transaction => tx(`id${i}`, "2026-01-01", "expense", i + 1, "a1");
/** Server palsu: n transaksi, halaman berukuran `size`, kursor = offset. */
function fakeServer(n: number, size: number, failures: Record<number, number> = {}, err: () => Error = () => new UnavailableError("boom")) {
  const calls: (string | undefined)[] = [];
  const left = { ...failures };
  const fetchPage = async (cursor: string | undefined): Promise<TxPage> => {
    calls.push(cursor);
    const off = cursor ? Number(cursor) : 0;
    if (left[off]) { left[off]--; throw err(); }
    const items = Array.from({ length: Math.min(size, n - off) }, (_, k) => mkTx(off + k));
    return { items, nextCursor: off + size < n ? String(off + size) : null };
  };
  return { fetchPage, calls };
}
const fast = { delayMs: 0, sleep: async () => {} };

describe("fetchAllTransactions", () => {
  it("pages sequentially, stops at the end, no duplicates, reports progress", async () => {
    const s = fakeServer(1203, 500);
    const seen: number[] = [];
    const all = await fetchAllTransactions(s.fetchPage, { ...fast, onPage: (p) => seen.push(p.rows) });
    expect(all).toHaveLength(1203);
    expect(new Set(all.map((t) => t.id)).size).toBe(1203);
    expect(s.calls).toEqual([undefined, "500", "1000"]);
    expect(seen).toEqual([500, 1000, 1203]);
  });
  it("handles an empty history", async () => {
    expect(await fetchAllTransactions(fakeServer(0, 500).fetchPage, fast)).toEqual([]);
  });
  it("drops duplicates when pages overlap", async () => {
    let n = 0;
    const pages: TxPage[] = [{ items: [mkTx(1), mkTx(2)], nextCursor: "2" }, { items: [mkTx(2), mkTx(3)], nextCursor: null }];
    expect((await fetchAllTransactions(async () => pages[n++], fast)).map((t) => t.id)).toEqual(["id1", "id2", "id3"]);
  });
  it("throttles ~300ms between pages by default and not after the last", async () => {
    const waits: number[] = [];
    await fetchAllTransactions(fakeServer(1000, 500).fetchPage, { sleep: async (ms) => { waits.push(ms); } });
    expect(waits).toEqual([300]);
  });
  it("retries a failed page and then succeeds", async () => {
    const s = fakeServer(1000, 500, { 500: 2 });
    const waits: number[] = [];
    const all = await fetchAllTransactions(s.fetchPage, { delayMs: 0, sleep: async (ms) => { waits.push(ms); } });
    expect(all).toHaveLength(1000);
    expect(s.calls.filter((c) => c === "500")).toHaveLength(3);
    expect(waits.filter((w) => w > 0)).toEqual([800, 1600]);
  });
  it("gives a clear error (no partial result) when a page keeps failing", async () => {
    const s = fakeServer(1000, 500, { 500: 99 });
    const e = await fetchAllTransactions(s.fetchPage, fast).catch((x) => x);
    expect(e).toBeInstanceOf(ExportError);
    expect(e.message).toMatch(/page 2 .*after 500 transactions.*boom.*Nothing was exported/);
    expect(s.calls.filter((c) => c === "500")).toHaveLength(3);
  });
  it("does not retry input errors", async () => {
    const s = fakeServer(10, 5, { 0: 99 }, () => new InvalidInputError("bad"));
    await expect(fetchAllTransactions(s.fetchPage, fast)).rejects.toBeInstanceOf(ExportError);
    expect(s.calls).toHaveLength(1);
  });
  it("stops on a repeating cursor and on the page limit", async () => {
    await expect(fetchAllTransactions(async () => ({ items: [mkTx(1)], nextCursor: "7" }), fast)).rejects.toThrow(/repeating page cursor/);
    let i = 0;
    await expect(fetchAllTransactions(async () => ({ items: [mkTx(i)], nextCursor: String(++i) }), { ...fast, maxPages: 3 })).rejects.toThrow(/safety limit/);
  });
  it("can be cancelled", async () => {
    const ctl = new AbortController();
    const s = fakeServer(1500, 500);
    await expect(fetchAllTransactions(s.fetchPage, { ...fast, signal: ctl.signal, onPage: () => ctl.abort() })).rejects.toBeInstanceOf(ExportCancelled);
    expect(s.calls).toHaveLength(1);
  });
});

describe("collectExport", () => {
  function fakeGet(opts: { activities?: boolean } = {}) {
    const paths: string[] = [];
    const get = async <T,>(path: string): Promise<T> => {
      paths.push(path);
      if (path.startsWith("/finance/snapshot")) return { accounts, categories: data.categories, budgets: data.budgets, bills: data.bills, transactions: [] } as T;
      if (path.startsWith("/transactions")) return { items: txs, nextCursor: null } as T;
      if (path === "/activities/snapshot") return { tasks: data.tasks, inbox: data.inbox, available: opts.activities ?? true } as T;
      if (path.startsWith("/agenda?")) return { items: [], available: true } as T;
      if (path === "/life/snapshot") return { habits: data.habits, checkins: data.checkins, goals: data.goals, journal: data.journal, assets: data.assets, health: data.health } as T;
      throw new Error("unexpected " + path);
    };
    return { get, paths };
  }
  it("all: uses paged transactions (limit 500) and every connected snapshot", async () => {
    const f = fakeGet(); const steps: string[] = [];
    const d = await collectExport({ kind: "all" }, f.get, { ...fast, onProgress: (p) => steps.push(p.step) });
    expect(f.paths.filter((x) => !x.startsWith("/agenda?"))).toEqual(["/finance/snapshot", "/transactions?limit=500", "/activities/snapshot", "/life/snapshot"]);
    expect(f.paths.filter((x) => x.startsWith("/agenda?"))).toHaveLength(3);          // three 400-day windows, none longer
    expect(d.agendaAvailable).toBe(true);
    expect(d.transactions).toHaveLength(4);
    expect(d.habits).toHaveLength(1);
    expect(steps).toContain("Loading transactions");
  });
  it("finance: no life/activities calls; range: passes from/to", async () => {
    const f = fakeGet();
    await collectExport({ kind: "finance" }, f.get, fast);
    expect(f.paths).toEqual(["/finance/snapshot", "/transactions?limit=500"]);
    const g = fakeGet();
    await collectExport({ kind: "range", from: "2026-01-01", to: "2026-06-30" }, g.get, fast);
    expect(g.paths[1]).toBe("/transactions?limit=500&from=2026-01-01&to=2026-06-30");
  });
  it("marks activities unavailable instead of pretending", async () => {
    const d = await collectExport({ kind: "all" }, fakeGet({ activities: false }).get, fast);
    expect(d.activitiesAvailable).toBe(false);
    expect(buildTables(d, { kind: "all" }).map((t) => t.key)).not.toContain("tasks");
  });
});
