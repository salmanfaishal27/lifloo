import { generateKeyPairSync, createVerify } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { sha256Hex, stableStringify, tableChecksum } from "../canonical";
import { TABLES, type TableName } from "../tables";
import type { DataSource, Row } from "../types";
import { FakeDrive } from "../testing/fake-drive";
import { makeBundle, parseBundle } from "./bundle";
import { loadConfig } from "./config";
import { cell, makeCsvZip, tableToCsv } from "./csv";
import { parseServiceAccount, signJwt } from "./drive";
import { checkIntegrity, readAllTables, readTable } from "./export";
import { buildManifest, verifyAgainstManifest } from "./manifest";
import { jakartaMonth, parseName, stemFor } from "./naming";
import { planRetention } from "./retention";
import { redact, runBackup } from "./run";
import { crc32 } from "./zip";

const OWNER = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function memSource(data: Partial<Record<TableName, Row[]>>): DataSource & { calls: { table: string; afterId: string | null; limit: number }[] } {
  const calls: { table: string; afterId: string | null; limit: number }[] = [];
  return {
    calls,
    async fetchPage(table, afterId, limit) {
      calls.push({ table, afterId, limit });
      const rows = [...((data as Record<string, Row[]>)[table] ?? [])].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
      return rows.filter((r) => afterId === null || String(r.id) > afterId).slice(0, limit);
    },
  };
}
const acc = (n: number, extra: Row = {}): Row => ({ id: id(n), owner_id: OWNER, name: `A${n}`, opening_balance: 1000, archived_at: null, ...extra });
const small = (): Partial<Record<TableName, Row[]>> => ({
  accounts: [acc(1), acc(2)],
  categories: [{ id: id(10), owner_id: OWNER, name: "Makan", kind: "expense", parent_id: null }],
  transactions: [
    { id: id(20), owner_id: OWNER, tx_date: "2026-12-02", type: "expense", account_id: id(1), category_id: id(10), amount: 300, archived_at: null, transfer_group_id: null },
    { id: id(21), owner_id: OWNER, tx_date: "2026-12-03", type: "transfer", account_id: id(1), amount: 100, archived_at: null, transfer_group_id: id(30), transfer_direction: "out", category_id: null },
    { id: id(22), owner_id: OWNER, tx_date: "2026-12-03", type: "transfer", account_id: id(2), amount: 100, archived_at: null, transfer_group_id: id(30), transfer_direction: "in", category_id: null },
  ],
});
const cfg = loadConfig({}, "20261212030300_x", "weekly");

describe("checksum & manifest", () => {
  it("stableStringify tidak bergantung urutan kunci; checksum berubah bila data berubah", () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(stableStringify({ a: [2, { c: 2, d: 1 }], b: 1 }));
    expect(tableChecksum([{ a: 1 }])).not.toBe(tableChecksum([{ a: 2 }]));
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("manifest: baris, SHA-256 per tabel, saldo, bulanan, owner, versi, titik ekstensi Notion", async () => {
    const { data } = await readAllTables(memSource(small()));
    const m = buildManifest({ data, createdAt: new Date("2026-12-13T01:00:00Z"), kind: "weekly", schemaVersion: "v1" });
    expect(Object.keys(m.tables)).toEqual([...TABLES]);
    expect(m.tables.accounts).toEqual({ rows: 2, sha256: tableChecksum(data.accounts) });
    expect(m.total_rows).toBe(6);
    expect(m.owner_ids).toEqual([OWNER]);
    expect(m.balances).toEqual({ [id(1)]: 1000 - 300 - 100, [id(2)]: 1000 + 100 });
    expect(m.monthly).toEqual([{ period: "2026-12", income: 0, expense: 300 }]);
    expect(m.notion.included).toBe(false);
    expect(verifyAgainstManifest(m, data)).toEqual([]);
  });
  it("verifikasi mendeteksi baris hilang dan data diubah", async () => {
    const { data } = await readAllTables(memSource(small()));
    const m = buildManifest({ data, createdAt: new Date(), kind: "weekly", schemaVersion: "v1" });
    const tampered = structuredClone(data) as Record<string, Row[]>;
    tampered.accounts[0].name = "diubah";
    expect(verifyAgainstManifest(m, tampered).join()).toMatch(/accounts: checksum/);
    tampered.accounts.pop();
    expect(verifyAgainstManifest(m, tampered).join()).toMatch(/1 baris, manifest 2/);
  });
  it("bundel gzip bolak-balik identik", async () => {
    const { data } = await readAllTables(memSource(small()));
    const m = buildManifest({ data, createdAt: new Date(), kind: "weekly", schemaVersion: "v1" });
    const b = makeBundle(m, data as unknown as Record<string, Row[]>);
    expect(parseBundle(b.bytes).tables.accounts).toEqual(data.accounts);
    expect(b.sha256).toBe(sha256Hex(b.bytes));
  });
});

describe("paging", () => {
  it("2500 baris dibaca dalam 3 halaman 1000 baris, keyset, tanpa duplikat", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => acc(i + 1));
    const src = memSource({ accounts: rows });
    const r = await readTable(src, "accounts");
    expect(r.rows).toHaveLength(2500);
    expect(r.pages).toBe(3);
    expect(src.calls.map((c) => [c.limit, c.afterId === null ? null : "cursor"])).toEqual([[1000, null], [1000, "cursor"], [1000, "cursor"]]);
    expect(new Set(r.rows.map((x) => x.id)).size).toBe(2500);
  });
  it("tepat 1000 baris -> satu halaman penuh lalu satu halaman kosong", async () => {
    const r = await readTable(memSource({ accounts: Array.from({ length: 1000 }, (_, i) => acc(i + 1)) }), "accounts");
    expect(r.rows).toHaveLength(1000);
    expect(r.pages).toBe(2);
  });
  it("urutan id tidak naik -> galat (bukan loop tak berujung)", async () => {
    const bad: DataSource = { fetchPage: async () => [acc(5), acc(3)] };
    await expect(readTable(bad, "accounts", 2)).rejects.toThrow(/urutan id/);
  });
  it("kolom turunan journal_entries.search dibuang", async () => {
    const r = await readTable(memSource({ journal_entries: [{ id: id(1), owner_id: OWNER, body: "x", search: "'x':1" }] }), "journal_entries");
    expect(r.rows[0]).not.toHaveProperty("search");
  });
});

describe("integritas hasil baca", () => {
  it("FK yatim dan transfer setengah terdeteksi; baca ulang sampai konsisten", async () => {
    const d = small();
    const broken = { ...d, transactions: [d.transactions![0], d.transactions![1]] };
    expect(checkIntegrity({ ...broken } as Record<string, Row[]>).join()).toMatch(/transfer tidak utuh/);
    expect(checkIntegrity({ ...d, accounts: [acc(2)] } as Record<string, Row[]>).join()).toMatch(/transactions\.account_id/);
    // Sumber yang "memperbaiki diri" pada percobaan ke-2 (simulasi penulisan yang selesai di tengah baca).
    let attempt = 0;
    const flaky: DataSource = { fetchPage: async (t, a, l) => { if (t === "accounts" && a === null && attempt === 0) { attempt++; return [acc(2)]; } return memSource(d).fetchPage(t, a, l); } };
    const r = await readAllTables(flaky);
    expect(r.data.accounts).toHaveLength(2);
    const always: DataSource = { fetchPage: async (t, a, l) => (t === "accounts" ? [] : memSource(d).fetchPage(t, a, l)) };
    await expect(readAllTables(always)).rejects.toThrow(/tidak konsisten/);
  });
});

describe("retensi", () => {
  const f = (name: string, i: number) => ({ id: String(i), name });
  const mk = (d: string, kind = "weekly") => stemFor(new Date(d), kind as "weekly");
  it("menyimpan N terbaru + tertua per bulan; menghapus selebihnya; berkas lain tak disentuh", () => {
    const dates = ["2026-08-31T20:00:00Z", "2026-09-06T20:00:00Z", "2026-09-13T20:00:00Z", "2026-09-20T20:00:00Z", "2026-09-27T20:00:00Z", "2026-10-04T20:00:00Z", "2026-10-11T20:00:00Z"];
    const files: { id: string; name: string }[] = [];
    dates.forEach((d, i) => { const s = mk(d); files.push(f(s + ".json.gz", i * 10), f(s + ".manifest.json", i * 10 + 1), f(s + ".csv.zip", i * 10 + 2)); });
    files.push(f("foto-liburan.jpg", 900), f("lifloo-backup-notes.txt", 901), f("lifloo-backup-20260101-000000-weekly.json.gz.bak", 902), f("Salinan Baca 2026", 903));
    const plan = planRetention(files, { keepWeekly: 2, keepMonthly: 2, maxDeletes: 99 });
    const names = plan.deleteFiles.map((x) => x.name);
    expect(plan.ignored).toBe(4);
    // 2 terbaru (11 Okt, 4 Okt) + tertua bulan Okt (4 Okt, sudah) + tertua bulan Sep Jakarta (6 Sep 20:00Z = 7 Sep WIB)
    // Catatan: 31 Agu 20:00Z = 1 Sep 03:00 WIB -> backup tertua bulan September (WIB).
    expect(plan.keepStems.sort()).toEqual([mk("2026-08-31T20:00:00Z"), mk("2026-10-04T20:00:00Z"), mk("2026-10-11T20:00:00Z")].sort());
    expect(plan.deleteStems).toHaveLength(4);
    for (const n of names) expect(parseName(n)).not.toBeNull();
    expect(names.some((n) => !n.startsWith("lifloo-backup-2026"))).toBe(false);
    for (const keepOther of ["foto-liburan.jpg", "lifloo-backup-notes.txt", "Salinan Baca 2026"]) expect(names).not.toContain(keepOther);
    expect(names).not.toContain("lifloo-backup-20260101-000000-weekly.json.gz.bak");
  });
  it("bulan dihitung menurut Asia/Jakarta", () => {
    expect(jakartaMonth(new Date("2026-08-31T20:00:00Z"))).toBe("2026-09");
    expect(jakartaMonth(new Date("2026-08-31T16:59:00Z"))).toBe("2026-08");
  });
  it("satu backup = satu kesatuan (bundel+manifest+csv dihapus bersama)", () => {
    const old = mk("2025-01-05T20:00:00Z"); const cur = mk("2026-12-13T20:00:00Z");
    const plan = planRetention([f(old + ".json.gz", 1), f(old + ".manifest.json", 2), f(cur + ".json.gz", 3)], { keepWeekly: 1, keepMonthly: 0, maxDeletes: 5 });
    expect(plan.deleteFiles.map((x) => x.id)).toEqual(["1", "2"]);
  });
});

describe("CSV & ZIP", () => {
  it("kutip RFC 4180, null kosong, array/objek JSON, rumus dinetralkan, angka negatif utuh", () => {
    expect(cell(null)).toBe("");
    expect(cell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(cell(["x", "y"])).toBe('"[""x"",""y""]"');
    expect(cell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(cell("-cmd")).toBe("'-cmd");
    expect(cell(-5000)).toBe("-5000");
    const csv = tableToCsv([{ b: 1, a: "x" }, { b: 2, a: null }]);
    expect(csv).toBe("﻿a,b\r\nx,1\r\n,2\r\n");
  });
  it("ZIP berisi satu CSV per tabel yang dapat dibuka kembali (CRC valid)", async () => {
    const { data } = await readAllTables(memSource(small()));
    const zip = makeCsvZip(data, new Date("2026-12-13T00:00:00Z"));
    const eocd = zip.length - 22;
    expect(zip.readUInt32LE(eocd)).toBe(0x06054b50);
    const n = zip.readUInt16LE(eocd + 10);
    expect(n).toBe(TABLES.length);
    let p = zip.readUInt32LE(eocd + 16);
    const seen: string[] = [];
    for (let i = 0; i < n; i++) {
      const crc = zip.readUInt32LE(p + 16), csize = zip.readUInt32LE(p + 20), usize = zip.readUInt32LE(p + 24);
      const nl = zip.readUInt16LE(p + 28), off = zip.readUInt32LE(p + 42);
      seen.push(zip.subarray(p + 46, p + 46 + nl).toString());
      const lh = 30 + zip.readUInt16LE(off + 26) + zip.readUInt16LE(off + 28);
      const raw = inflateRawSync(zip.subarray(off + lh, off + lh + csize));
      expect(raw.length).toBe(usize);
      expect(crc32(raw)).toBe(crc);
      if (seen[i] === "accounts.csv") expect(raw.toString("utf8")).toContain("A1");
      p += 46 + nl;
    }
    expect(seen).toEqual(TABLES.map((t) => `${t}.csv`));
  });
});

describe("kredensial Drive", () => {
  it("JWT RS256 dari service account valid dan dapat diverifikasi; JSON salah ditolak tanpa membocorkan isi", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const key = parseServiceAccount(JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: pem }));
    const jwt = signJwt(key, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toMatchObject({ iss: "sa@x.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/drive.file", exp: 1_800_003_600 });
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
    expect(() => parseServiceAccount("rahasia-bukan-json")).toThrow(/bukan JSON/);
    try { parseServiceAccount("rahasia-bukan-json"); } catch (e) { expect(String(e)).not.toContain("rahasia-bukan-json"); }
    expect(() => parseServiceAccount("{}")).toThrow(/client_email/);
  });
});

describe("config", () => {
  it("default 12+12; dapat diubah; nilai tak valid ditolak", () => {
    expect(loadConfig({}, "v", "weekly")).toMatchObject({ keepWeekly: 12, keepMonthly: 12, includeCsv: true });
    expect(loadConfig({ BACKUP_KEEP_WEEKLY: "4", BACKUP_KEEP_MONTHLY: "0", BACKUP_INCLUDE_CSV: "false" }, "v", "weekly")).toMatchObject({ keepWeekly: 4, keepMonthly: 0, includeCsv: false });
    expect(() => loadConfig({ BACKUP_KEEP_WEEKLY: "0" }, "v", "weekly")).toThrow();
    expect(() => loadConfig({ BACKUP_KEEP_WEEKLY: "abc" }, "v", "weekly")).toThrow();
  });
});

describe("runBackup", () => {
  const runs = () => { const rows: unknown[] = []; return { rows, insertRun: async (r: unknown) => { rows.push(r); } }; };
  const at = (iso: string) => () => new Date(iso);

  it("dry-run: membaca dan membangun, TIDAK mengunggah dan TIDAK menulis backup_runs", async () => {
    const drive = new FakeDrive(); const r = runs();
    const res = await runBackup({ source: memSource(small()), now: at("2026-12-13T20:00:00Z") }, cfg, { dryRun: true });
    expect(res.dryRun).toBe(true);
    expect(res.manifest.total_rows).toBe(6);
    expect(drive.log).toEqual([]);
    expect(r.rows).toEqual([]);
  });

  it("sukses: unggah 3 berkas, verifikasi, catat SATU baris ok tanpa data pribadi", async () => {
    const drive = new FakeDrive(["catatan-pribadi.docx"]); const r = runs();
    const res = await runBackup({ source: memSource(small()), drive, runs: r, now: at("2026-12-13T20:00:00Z") }, cfg, { dryRun: false });
    expect(drive.names()).toEqual([`${res.stem}.csv.zip`, `${res.stem}.json.gz`, `${res.stem}.manifest.json`, "catatan-pribadi.docx"].sort());
    expect(res.kind).toBe("monthly"); // backup pertama bulan ini
    expect(r.rows).toHaveLength(1);
    const row = r.rows[0] as Record<string, unknown>;
    expect(row).toMatchObject({ owner_id: OWNER, kind: "monthly", status: "ok", schema_version: cfg.schemaVersion, checksum: res.bundleSha256 });
    expect((row.row_counts as Record<string, number>).accounts).toBe(2);
    expect((row.row_counts as Record<string, number>)._bytes).toBe(res.bundleBytes);
    const dump = JSON.stringify(row);
    for (const secret of ["A1", "Makan", "owner@example.test"]) expect(dump).not.toContain(secret);
    // unduh ulang dari "Drive" = bundel yang valid
    expect(parseBundle(await drive.download(res.driveFileId!)).manifest.total_rows).toBe(6);
  });

  it("backup kedua di bulan yang sama = weekly; retensi hanya membuang berkas LIFLOO tua", async () => {
    const drive = new FakeDrive(["catatan-pribadi.docx", "lifloo-backup-notes.txt"]); const r = runs();
    const small2 = { ...cfg, keepWeekly: 2, keepMonthly: 0 };
    for (const d of ["2026-12-01T20:00:00Z", "2026-12-06T20:00:00Z", "2026-12-13T20:00:00Z"]) {
      await runBackup({ source: memSource(small()), drive, runs: r, now: at(d) }, small2, { dryRun: false });
    }
    const names = drive.names();
    expect(names).toContain("catatan-pribadi.docx");
    expect(names).toContain("lifloo-backup-notes.txt");
    const stems = new Set(names.map(parseName).filter(Boolean).map((p) => p!.stem));
    expect([...stems].sort()).toEqual([stemFor(new Date("2026-12-06T20:00:00Z"), "weekly"), stemFor(new Date("2026-12-13T20:00:00Z"), "weekly")].sort());
    expect(drive.log.filter((l) => l.startsWith("trash")).every((l) => l.includes("lifloo-backup-20261201"))).toBe(true);
    expect((r.rows as { kind: string }[]).map((x) => x.kind)).toEqual(["monthly", "weekly", "weekly"]);
  });

  it("retensi menolak menghapus melebihi batas aman (salah konfigurasi)", async () => {
    const drive = new FakeDrive(); const r = runs();
    for (let i = 1; i <= 4; i++) await runBackup({ source: memSource(small()), drive, runs: r, now: at(`2026-12-0${i}T20:00:00Z`) }, { ...cfg, keepWeekly: 10 }, { dryRun: false });
    const res = await runBackup({ source: memSource(small()), drive, runs: r, now: at("2026-12-08T20:00:00Z") }, { ...cfg, keepWeekly: 1, keepMonthly: 0, maxDeletes: 2 }, { dryRun: false });
    expect(res.retention?.skipped).toMatch(/melebihi batas aman/);
    expect(drive.names().filter((n) => n.endsWith(".json.gz"))).toHaveLength(5);
  });

  it("verifikasi unggahan gagal -> berkas parsial dibuang, backup_runs failed, galat dilempar", async () => {
    const drive = new FakeDrive(); drive.corruptDownload = true; const r = runs();
    await expect(runBackup({ source: memSource(small()), drive, runs: r, now: at("2026-12-13T20:00:00Z") }, cfg, { dryRun: false })).rejects.toThrow(/Verifikasi unggahan GAGAL/);
    expect(drive.names()).toEqual([]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ status: "failed", checksum: null, drive_file_id: null });
  });

  it("kegagalan baca database dicatat failed dan pesan galat tidak membocorkan rahasia", async () => {
    const secret = "sb_secret_SANGAT_RAHASIA_123";
    const drive = new FakeDrive(); const r = runs();
    const src = memSource(small());
    const bad: DataSource = { fetchPage: async (t, a, l) => { if (t === "transactions") throw new Error(`HTTP 500 dengan ${secret}`); return src.fetchPage(t, a, l); } };
    // Pemilik diketahui dari fallback karena pembacaan gagal sebelum data lengkap.
    const err = await runBackup({ source: bad, drive, runs: r, secrets: [secret], now: at("2026-12-13T20:00:00Z") }, { ...cfg, ownerIdFallback: OWNER }, { dryRun: false }).catch((e: Error) => e);
    expect((err as Error).message).not.toContain(secret);
    expect(JSON.stringify(r.rows)).not.toContain(secret);
    expect(r.rows[0]).toMatchObject({ status: "failed" });
    expect(drive.names()).toEqual([]);
  });

  it("menolak data lebih dari satu owner (single-user)", async () => {
    const d = small(); d.accounts = [acc(1), acc(2, { owner_id: "22222222-2222-4222-8222-222222222222" })];
    await expect(runBackup({ source: memSource(d), now: at("2026-12-13T20:00:00Z") }, cfg, { dryRun: true })).rejects.toThrow(/lebih dari satu owner_id/);
  });

  it("redact menutup rahasia", () => {
    expect(redact("x sb_secret_abcdef y", ["sb_secret_abcdef"])).toBe("x *** y");
  });
});
