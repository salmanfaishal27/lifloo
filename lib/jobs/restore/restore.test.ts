import type { PGlite } from "@electric-sql/pglite";
import { gzipSync, gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { makeBundle } from "../backup/bundle";
import { loadConfig } from "../backup/config";
import { runBackup } from "../backup/run";
import { sha256Hex } from "../canonical";
import { TABLES, pkOf } from "../tables";
import { FakeDrive } from "../testing/fake-drive";
import { makeDb, migrationNames, OWNER, PgSource, PgTarget, seedSample } from "../testing/pglite";
import type { Row } from "../types";
import { batchRows, restore, type RestoreOptions } from "./restore";

const NEW_OWNER = "33333333-3333-4333-8333-333333333333";
const opts = (o: Partial<RestoreOptions> = {}): RestoreOptions => ({ apply: true, allowNonEmpty: false, ownerMap: {}, allowSchemaMismatch: false, repoSchemaVersion: migrationNames().at(-1), ...o });

const snapshot = async (db: PGlite, ignoreUpdated: string[] = []) => {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    out[t] = (await db.query<{ j: Row }>(`select to_jsonb(t) - 'search' j from public.${t} t order by ${pkOf(t)}`)).rows.map((r) => {
      if (ignoreUpdated.includes(t)) delete r.j.updated_at;
      return r.j;
    });
  }
  return out;
};
const wipe = async (db: PGlite) => { for (const t of [...TABLES].reverse()) await db.exec(`delete from public.${t}`); await db.exec("delete from public.backup_runs"); };
const counts = async (db: PGlite) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, Number((await db.query<{ n: string }>(`select count(*)::text n from public.${t}`)).rows[0].n)])));

describe("restore ke PGlite (migrasi nyata)", () => {
  let src: PGlite;
  let bundle: Buffer;
  let sidecar: Buffer;
  let before: Record<string, unknown[]>;
  let balancesBefore: Record<string, number>;
  let runRow: Row;
  const sourceCounts: Record<string, number> = {};

  beforeAll(async () => {
    src = await makeDb();
    await seedSample(src);
    before = await snapshot(src);
    for (const t of TABLES) sourceCounts[t] = before[t].length;
    balancesBefore = await new PgTarget(src).accountBalances();
    const pg = new PgSource(src);
    const drive = new FakeDrive();
    const cfg = loadConfig({}, migrationNames().at(-1)!, "manual");
    const res = await runBackup({ source: pg, runs: pg, drive, now: () => new Date("2026-12-13T20:00:00Z") }, cfg, { dryRun: false });
    const files = [...drive.files.values()];
    bundle = files.find((f) => f.name.endsWith(".json.gz"))!.bytes;
    sidecar = files.find((f) => f.name.endsWith(".manifest.json"))!.bytes;
    expect(res.manifest.total_rows).toBeGreaterThan(100);
    runRow = (await src.query<{ j: Row }>("select to_jsonb(b) j from public.backup_runs b")).rows[0].j;
  }, 60_000);

  it("service_role dapat membaca semua tabel dan menulis SATU baris backup_runs (hak sesuai migrasi)", () => {
    expect(runRow).toMatchObject({ status: "ok", owner_id: OWNER, schema_version: migrationNames().at(-1), kind: "monthly" });
    expect((runRow.row_counts as Record<string, number>).transactions).toBe(sourceCounts.transactions);
    expect(sourceCounts.accounts).toBeGreaterThanOrEqual(6);
  });

  it("jalur utama: kosongkan -> restore -> semua tabel identik, saldo dihitung ulang sama", async () => {
    await wipe(src);
    expect(Object.values(await counts(src)).every((n) => n === 0)).toBe(true);
    const logs: string[] = [];
    const rep = await restore(new PgTarget(src), bundle, opts({ sidecar, log: (m) => logs.push(m) }));
    expect(rep.checks.filter((c) => !c.ok)).toEqual([]);
    expect(rep.ok).toBe(true);
    // Hanya updated_at akun/kategori yang dikembalikan ke terarsip boleh berbeda (pemicu updated_at).
    expect(await snapshot(src, ["accounts", "categories"])).toEqual(await (async () => { const b = structuredClone(before); for (const t of ["accounts", "categories"]) for (const r of b[t] as Row[]) delete r.updated_at; return b; })());
    expect(await new PgTarget(src).accountBalances()).toEqual(balancesBefore);
    expect(logs.join("\n")).toMatch(/saldo setiap akun dihitung ulang/);
    // Akun terarsip bernama sama dengan akun aktif ("Main Bank") kembali dengan nama + status aslinya.
    const dup = (await src.query<{ n: string; a: string | null }>("select name n, archived_at::text a from public.accounts where id = '00000000-0000-4000-8000-0000000000a9'")).rows[0];
    expect(dup.n).toBe("Main Bank");
    expect(dup.a).not.toBeNull();
    const cat = (await src.query<{ a: string | null; n: string }>("select archived_at::text a, name n from public.categories where id = '00000000-0000-4000-8000-0000000000c1'")).rows[0];
    expect(cat.a).not.toBeNull();
    expect(cat.n).toBe("Hobi lama");
  }, 60_000);

  it("tautan habit -> goal ikut pulih (goals dipulihkan sebelum habits; goal terarsip juga)", async () => {
    // Sumber punya tautan (seedSample) dan urutan TABLES menaruh goals sebelum habits.
    expect(TABLES.indexOf("goals")).toBeLessThan(TABLES.indexOf("habits"));
    const links = (await src.query<{ goal_id: string }>("select goal_id from public.habits where goal_id is not null order by id")).rows;
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links.map((l) => l.goal_id)).toContain("00000000-0000-4000-8000-0000000000e1");
    // wipe -> restore -> tautan identik (snapshot penuh juga dicek di tes jalur utama).
    await wipe(src);
    const rep = await restore(new PgTarget(src), bundle, opts({ sidecar }));
    expect(rep.checks.filter((c) => !c.ok)).toEqual([]);
    expect((await src.query<{ goal_id: string }>("select goal_id from public.habits where goal_id is not null order by id")).rows).toEqual(links);
  }, 60_000);

  it("MENOLAK database tujuan yang tidak kosong dan tidak menulis apa pun", async () => {
    const c0 = await counts(src);
    const rep = await restore(new PgTarget(src), bundle, opts());
    expect(rep.ok).toBe(false);
    expect(rep.checks.find((c) => c.name.includes("KOSONG"))?.ok).toBe(false);
    expect(await counts(src)).toEqual(c0);
  });

  it("--allow-non-empty tidak menimpa/menghapus: bentrok id -> galat, data lama utuh", async () => {
    const c0 = await counts(src);
    await expect(restore(new PgTarget(src), bundle, opts({ allowNonEmpty: true }))).rejects.toThrow();
    expect(await counts(src)).toEqual(c0);
  });

  it("dry-run (default) tidak menulis apa pun ke database kosong", async () => {
    const db = await makeDb();
    await db.exec(`insert into auth.users(id,email) values ('${OWNER}','owner@example.test')`);
    const rep = await restore(new PgTarget(db), bundle, opts({ apply: false }));
    expect(rep.mode).toBe("dry-run");
    expect(rep.ok).toBe(true);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  }, 60_000);

  it("pemetaan owner eksplisit: tanpa peta ditolak; dengan peta semua baris memakai owner baru", async () => {
    const db = await makeDb();
    await db.exec(`insert into auth.users(id,email) values ('${NEW_OWNER}','baru@example.test')`);
    const noMap = await restore(new PgTarget(db), bundle, opts());
    expect(noMap.ok).toBe(false);
    expect(noMap.checks.find((c) => c.name.startsWith("owner tujuan"))?.detail).toMatch(/--map-owner/);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
    const bad = await restore(new PgTarget(db), bundle, opts({ ownerMap: { "99999999-9999-4999-8999-999999999999": NEW_OWNER } }));
    expect(bad.ok).toBe(false);
    const rep = await restore(new PgTarget(db), bundle, opts({ ownerMap: { [OWNER]: NEW_OWNER } }));
    expect(rep.checks.filter((c) => !c.ok)).toEqual([]);
    const owners = (await db.query<{ o: string }>("select distinct owner_id::text o from public.accounts union select distinct owner_id::text from public.transactions")).rows;
    expect(owners).toEqual([{ o: NEW_OWNER }]);
    expect(Object.values(await new PgTarget(db).accountBalances()).reduce((a, b) => a + b, 0)).toBe(Object.values(balancesBefore).reduce((a, b) => a + b, 0));
  }, 60_000);

  it("berkas rusak ditolak sebelum menyentuh database: checksum, manifest pendamping, gzip, versi skema", async () => {
    const db = await makeDb();
    await db.exec(`insert into auth.users(id,email) values ('${OWNER}','owner@example.test')`);
    const t = new PgTarget(db);
    // Ubah satu nilai di dalam bundel tanpa memperbarui checksum.
    const json = JSON.parse(gunzipSync(bundle).toString());
    json.tables.accounts[0].opening_balance += 1;
    const tampered = gzipSync(Buffer.from(JSON.stringify(json)));
    const r1 = await restore(t, tampered, opts());
    expect(r1.ok).toBe(false);
    expect(r1.checks[0].detail).toMatch(/checksum SHA-256 tidak cocok/);
    // Baris dibuang.
    json.tables.accounts.pop();
    expect((await restore(t, gzipSync(Buffer.from(JSON.stringify(json))), opts())).checks[0].detail).toMatch(/manifest/);
    // Pendamping tidak cocok dengan bundel.
    const wrongSide = Buffer.from(JSON.stringify({ bundle: { name: "x", bytes: bundle.length, sha256: sha256Hex("lain") } }));
    expect((await restore(t, bundle, opts({ sidecar: wrongSide }))).checks[0].detail).toMatch(/TIDAK cocok dengan manifest pendamping/);
    expect((await restore(t, Buffer.from("bukan gzip"), opts())).ok).toBe(false);
    // Backup lebih baru dari kode.
    json.manifest.schema_version = "99999999999999_masa_depan";
    const fixed = makeBundle(json.manifest, Object.fromEntries(TABLES.map((x) => [x, JSON.parse(gunzipSync(bundle).toString()).tables[x]])));
    const r = await restore(t, fixed.bytes, opts());
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.name === "versi skema cocok")?.detail).toMatch(/LEBIH BARU/);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  }, 60_000);

  it("verifikasi pasca-pulih menangkap saldo yang tidak sama dengan manifest", async () => {
    const db = await makeDb();
    await db.exec(`insert into auth.users(id,email) values ('${OWNER}','owner@example.test')`);
    const t = new PgTarget(db);
    const skewed = Object.create(t) as PgTarget;
    skewed.accountBalances = async () => { const b = await t.accountBalances(); const k = Object.keys(b)[0]; b[k] += 1; return b; };
    const rep = await restore(skewed, bundle, opts());
    expect(rep.ok).toBe(false);
    expect(rep.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["saldo setiap akun dihitung ulang = manifest"]);
  }, 60_000);
});

describe("batchRows", () => {
  it("dua sisi transfer tidak pernah terpisah antar batch", () => {
    const rows: Row[] = [];
    for (let i = 0; i < 7; i++) {
      rows.push({ id: `s${i}`, transfer_group_id: null });
      rows.push({ id: `o${i}`, transfer_group_id: `g${i}` }, { id: `i${i}`, transfer_group_id: `g${i}` });
    }
    const batches = batchRows("transactions", rows, 4);
    expect(batches.flat()).toHaveLength(rows.length);
    for (const b of batches) {
      const g = b.filter((r) => r.transfer_group_id).map((r) => r.transfer_group_id);
      for (const x of new Set(g)) expect(g.filter((y) => y === x)).toHaveLength(2);
      expect(b.length).toBeLessThanOrEqual(4);
    }
  });
});
