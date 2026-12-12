/**
 * Restore LIFLOO dari berkas backup. DEFAULT = dry-run (validasi + baca target, tidak menulis).
 *   npm run restore -- <backup.json.gz> [--manifest <x.manifest.json>] [--map-owner LAMA=BARU]
 *   npm run restore -- <backup.json.gz> --apply --confirm-project <ref> [--allow-non-empty] [--allow-schema-mismatch]
 * Target dari SUPABASE_URL + SUPABASE_SECRET_KEY (variabel lingkungan; jangan ditaruh di perintah).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { restore } from "../../lib/jobs/restore/restore";
import { SupabaseTarget } from "../../lib/jobs/restore/supabase-target";

function latestMigration(): string {
  const files = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();
  return files[files.length - 1].replace(/\.sql$/, "");
}

async function main() {
  const argv = process.argv.slice(2);
  let file = "", manifest = "", confirm = "";
  let apply = false, allowNonEmpty = false, allowSchema = false;
  const ownerMap: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") apply = true;
    else if (a === "--dry-run") apply = false;
    else if (a === "--allow-non-empty") allowNonEmpty = true;
    else if (a === "--allow-schema-mismatch") allowSchema = true;
    else if (a === "--manifest") manifest = argv[++i] ?? "";
    else if (a === "--confirm-project") confirm = argv[++i] ?? "";
    else if (a === "--map-owner") { const [o, n] = (argv[++i] ?? "").split("="); if (!o || !n) throw new Error("--map-owner butuh LAMA=BARU"); ownerMap[o] = n; }
    else if (a.startsWith("--")) throw new Error(`Argumen tidak dikenal: ${a}`);
    else file = a;
  }
  if (!file) throw new Error("Berkas backup (.json.gz) wajib diberikan.");
  const url = process.env.SUPABASE_URL ?? "";
  const ref = /^https:\/\/([a-z0-9-]+)\.supabase\./i.exec(url)?.[1];
  if (apply && (!ref || confirm !== ref)) throw new Error(`--apply butuh --confirm-project <ref proyek tujuan> (dari SUPABASE_URL: ${ref ?? "tidak dikenali"}). Ini pengaman agar tidak memulihkan ke proyek yang salah.`);
  const target = new SupabaseTarget(url, process.env.SUPABASE_SECRET_KEY ?? "");
  console.log(`Mode: ${apply ? "APPLY (menulis ke " + ref + ")" : "DRY-RUN (tidak menulis)"}`);
  const rep = await restore(target, readFileSync(file), {
    apply, allowNonEmpty, ownerMap, allowSchemaMismatch: allowSchema, repoSchemaVersion: latestMigration(),
    sidecar: manifest ? readFileSync(manifest) : undefined, log: (m) => console.log(m),
  });
  console.log(rep.ok ? `\nHASIL: LULUS (${rep.mode})` : "\nHASIL: GAGAL — lihat baris GAGAL di atas.");
  process.exitCode = rep.ok ? 0 : 1;
}

main().catch((e) => { console.error("::error::Restore berhenti: " + (e instanceof Error ? e.message : String(e))); process.exitCode = 1; });
