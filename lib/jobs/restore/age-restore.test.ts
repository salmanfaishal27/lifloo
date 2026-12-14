import type { PGlite } from "@electric-sql/pglite";
import { generateIdentity, identityToRecipient } from "age-encryption";
import { beforeAll, describe, expect, it } from "vitest";
import { encryptForRecipient } from "../backup/encrypt";
import { loadConfig } from "../backup/config";
import { runBackup } from "../backup/run";
import { TABLES } from "../tables";
import { FakeDrive } from "../testing/fake-drive";
import { makeDb, migrationNames, OWNER, PgSource, PgTarget, seedSample } from "../testing/pglite";
import { assertSafeTarget, parseAgeArgs, restoreFromAge, KNOWN_PROD_REFS } from "./age-restore";
import type { RestoreOptions } from "./restore";

describe("parseAgeArgs", () => {
  it("default dry-run; --apply eksplisit; kunci/berkas wajib", () => {
    expect(parseAgeArgs(["b.age", "--identity", "k"]).apply).toBe(false);
    expect(parseAgeArgs(["b.age", "--identity", "k", "--apply"]).apply).toBe(true);
    expect(() => parseAgeArgs(["--identity", "k"])).toThrow(/\.age/);
    expect(() => parseAgeArgs(["b.age"])).toThrow(/--identity/);
    expect(() => parseAgeArgs(["b.age", "--identity", "k", "--x"])).toThrow(/tidak dikenal/);
    expect(parseAgeArgs(["b.age", "--identity", "k", "--map-owner", "a=b"]).ownerMap).toEqual({ a: "b" });
  });
});

describe("assertSafeTarget", () => {
  const dry = { apply: false, confirmProject: "" };
  it("menolak bila SUPABASE_URL tidak diset / tidak valid", () => {
    expect(() => assertSafeTarget({}, dry)).toThrow(/belum diset/);
    expect(() => assertSafeTarget({ SUPABASE_URL: "bukan url" }, dry)).toThrow(/belum diset/);
  });
  it("menolak ref produksi yang dikenal, dari PROD_REF, dan host sama dengan NEXT_PUBLIC_SUPABASE_URL (juga untuk dry-run)", () => {
    expect(() => assertSafeTarget({ SUPABASE_URL: `https://${KNOWN_PROD_REFS[0]}.supabase.co` }, dry)).toThrow(/PRODUKSI/);
    expect(() => assertSafeTarget({ SUPABASE_URL: "https://abcdrill.supabase.co", PROD_REF: "x, abcdrill" }, dry)).toThrow(/PRODUKSI/);
    expect(() => assertSafeTarget({ SUPABASE_URL: "https://abcdrill.supabase.co/", NEXT_PUBLIC_SUPABASE_URL: "https://ABCDRILL.supabase.co" }, dry)).toThrow(/PRODUKSI/);
    expect(() => assertSafeTarget({ SUPABASE_URL: "https://db.example.test", PROD_SUPABASE_URL: "https://db.example.test" }, dry)).toThrow(/PRODUKSI/);
  });
  it("--apply butuh --confirm-project = ref target", () => {
    const env = { SUPABASE_URL: "https://drillref.supabase.co", NEXT_PUBLIC_SUPABASE_URL: "https://prodref.supabase.co" };
    expect(() => assertSafeTarget(env, { apply: true, confirmProject: "" })).toThrow(/--confirm-project drillref/);
    expect(() => assertSafeTarget(env, { apply: true, confirmProject: "prodref" })).toThrow(/--confirm-project/);
    expect(assertSafeTarget(env, { apply: true, confirmProject: "drillref" }).ref).toBe("drillref");
    expect(assertSafeTarget(env, dry).host).toBe("drillref.supabase.co");
  });
});

describe("restoreFromAge: backup .age sintetis -> PGlite baru (kunci age sekali pakai)", () => {
  let src: PGlite;
  let cipher: Uint8Array;
  let identity: string;
  const srcCounts: Record<string, number> = {};
  const opts = (o: Partial<RestoreOptions> = {}): RestoreOptions => ({ apply: true, allowNonEmpty: false, ownerMap: {}, allowSchemaMismatch: false, repoSchemaVersion: migrationNames().at(-1), ...o });
  const counts = async (db: PGlite) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, Number((await db.query<{ n: string }>(`select count(*)::text n from public.${t}`)).rows[0].n)])));
  const fresh = async () => { const db = await makeDb(); await db.exec(`insert into auth.users(id,email) values ('${OWNER}','o@example.test')`); return db; };

  beforeAll(async () => {
    src = await makeDb();
    await seedSample(src);
    Object.assign(srcCounts, await counts(src));
    const pg = new PgSource(src);
    const drive = new FakeDrive();
    await runBackup({ source: pg, runs: pg, drive, now: () => new Date("2026-12-13T20:00:00Z") }, loadConfig({}, migrationNames().at(-1)!, "manual"), { dryRun: false });
    const gz = [...drive.files.values()].find((f) => f.name.endsWith(".json.gz"))!.bytes;
    identity = await generateIdentity();
    cipher = await encryptForRecipient(gz, await identityToRecipient(identity));
  }, 60_000);

  it("dry-run: tidak menulis, melaporkan jumlah bundel = manifest", async () => {
    const db = await fresh();
    const res = await restoreFromAge(new PgTarget(db), cipher, identity, opts({ apply: false }));
    expect(res.report.mode).toBe("dry-run");
    expect(res.ok).toBe(true);
    expect(res.counts.map((c) => c.table)).toEqual([...TABLES]);
    for (const c of res.counts) { expect(c.bundle).toBe(srcCounts[c.table]); expect(c.manifest).toBe(c.bundle); expect(c.target).toBeUndefined(); }
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  }, 60_000);

  it("apply: round-trip ke DB baru, jumlah per tabel sama dengan sumber dan bundel", async () => {
    const db = await fresh();
    const res = await restoreFromAge(new PgTarget(db), cipher, identity, opts());
    expect(res.report.checks.filter((c) => !c.ok)).toEqual([]);
    expect(res.ok).toBe(true);
    expect(await counts(db)).toEqual(srcCounts);
    for (const c of res.counts) expect(c.target).toBe(c.bundle);
    expect(res.totalBundle).toBe(Object.values(srcCounts).reduce((a, b) => a + b, 0));
  }, 60_000);

  it("kunci salah / berkas rusak ditolak sebelum menulis, tanpa membocorkan isi", async () => {
    const db = await fresh();
    const other = await generateIdentity();
    await expect(restoreFromAge(new PgTarget(db), cipher, other, opts())).rejects.toThrow(/Dekripsi gagal/);
    const bad = Uint8Array.from(cipher); bad[bad.length - 5] ^= 1;
    await expect(restoreFromAge(new PgTarget(db), bad, identity, opts())).rejects.toThrow(/Dekripsi gagal/);
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  }, 60_000);
});
