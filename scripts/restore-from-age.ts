/**
 * Restore drill: dekripsi backup `.age` lokal lalu pulihkan lewat restore() yang ada.
 * DEFAULT = dry-run (tidak menulis). Hanya jumlah baris yang dicetak, tidak pernah isi baris/kunci.
 *   $env:SUPABASE_URL="https://<ref-drill>.supabase.co"; $env:SUPABASE_SECRET_KEY=Read-Host ...
 *   npm run restore:age -- <backup.age> --identity <kunci.agekey> --map-owner LAMA=BARU
 *   npm run restore:age -- <backup.age> --identity <kunci.agekey> --map-owner LAMA=BARU --apply --confirm-project <ref-drill>
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { assertSafeTarget, parseAgeArgs, readIdentity, restoreFromAge } from "../lib/jobs/restore/age-restore";
import { SupabaseTarget } from "../lib/jobs/restore/supabase-target";

async function main() {
  const args = parseAgeArgs(process.argv.slice(2));
  const { host } = assertSafeTarget(process.env, args);
  const migs = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();
  const target = new SupabaseTarget(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY ?? "");
  console.log(`Mode: ${args.apply ? "APPLY" : "DRY-RUN (tidak menulis)"} → ${host}`);
  const t0 = Date.now();
  const res = await restoreFromAge(target, readFileSync(args.file), readIdentity(args.identityPath), {
    apply: args.apply, allowNonEmpty: args.allowNonEmpty, ownerMap: args.ownerMap, allowSchemaMismatch: args.allowSchemaMismatch,
    repoSchemaVersion: migs[migs.length - 1].replace(/\.sql$/, ""), log: (m) => console.log(m),
  });
  console.log("\nTabel".padEnd(21) + "Bundel".padStart(8) + "Manifest".padStart(10) + (args.apply ? "Target".padStart(8) : "") + "  OK");
  for (const c of res.counts) console.log(c.table.padEnd(20) + String(c.bundle).padStart(8) + String(c.manifest).padStart(10) + (args.apply ? String(c.target ?? "-").padStart(8) : "") + "  " + (c.ok ? "ya" : "TIDAK"));
  console.log(`Total baris bundel: ${res.totalBundle}; durasi ${((Date.now() - t0) / 1000).toFixed(1)} dtk`);
  console.log(res.ok ? `HASIL: LULUS (${res.report.mode})` : "HASIL: GAGAL");
  process.exitCode = res.ok ? 0 : 1;
}
main().catch((e) => { console.error("::error::Restore berhenti: " + (e instanceof Error ? e.message : String(e))); process.exitCode = 1; });
