/**
 * Demo LOKAL job backup terhadap PGlite (migrasi nyata + data contoh). Tidak memanggil Supabase/Google.
 *   npx tsx scripts/backup-demo.ts            -> backup --dry-run, tulis berkas ke folder sementara
 *   npx tsx scripts/backup-demo.ts --restore  -> lanjut: kosongkan lalu restore (dry-run + apply) dan verifikasi
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../lib/jobs/backup/config";
import { runBackup } from "../lib/jobs/backup/run";
import { renderSummary } from "../lib/jobs/backup/cli";
import { restore } from "../lib/jobs/restore/restore";
import { TABLES } from "../lib/jobs/tables";
import { makeDb, migrationNames, PgSource, PgTarget, seedSample } from "../lib/jobs/testing/pglite";
import { readFileSync, readdirSync } from "node:fs";

async function main() {
  const db = await makeDb();
  await seedSample(db);
  const out = mkdtempSync(join(tmpdir(), "lifloo-backup-demo-"));
  const cfg = loadConfig({}, migrationNames().at(-1)!, "manual");
  console.log("== backup --dry-run ==");
  const res = await runBackup({ source: new PgSource(db), log: console.log }, cfg, { dryRun: true, outDir: out });
  console.log(renderSummary(res));
  console.log("\nBerkas dry-run di", out, "->", readdirSync(out).join(", "));

  if (process.argv.includes("--restore")) {
    const bytes = readFileSync(join(out, res.stem + ".json.gz"));
    const sidecar = readFileSync(join(out, res.stem + ".manifest.json"));
    for (const t of [...TABLES].reverse()) await db.exec(`delete from public.${t}`);
    console.log("\n== database dikosongkan; restore dry-run ==");
    const dry = await restore(new PgTarget(db), bytes, { apply: false, allowNonEmpty: false, ownerMap: {}, allowSchemaMismatch: false, repoSchemaVersion: migrationNames().at(-1), sidecar, log: console.log });
    console.log("dry-run ok:", dry.ok);
    console.log("\n== restore --apply ==");
    const rep = await restore(new PgTarget(db), bytes, { apply: true, allowNonEmpty: false, ownerMap: {}, allowSchemaMismatch: false, repoSchemaVersion: migrationNames().at(-1), sidecar, log: console.log });
    console.log("HASIL:", rep.ok ? "LULUS" : "GAGAL");
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
