import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config";
import { GoogleDrive, parseServiceAccount } from "./drive";
import { assertRecipient } from "./encrypt";
import { runLocalBackup, type LocalBackupResult } from "./local";
import { redact, runBackup, type BackupResult } from "./run";
import { SupabaseRest } from "./supabase-source";

/**
 * Entri: `npm run backup -- [--dry-run] [--kind weekly|manual] [--out <dir>]`  (Drive, lama)
 *    atau `npm run backup -- --dest local --out <dir> [--age-recipient age1…]`  (berkas .age terenkripsi di folder).
 * Rahasia hanya dari variabel lingkungan; penerima age (publik) dari --age-recipient atau AGE_RECIPIENT.
 */
function parseArgs(argv: string[]) {
  const a = { dryRun: false, kind: "weekly" as "weekly" | "manual", out: undefined as string | undefined, dest: "drive" as "drive" | "local", recipient: undefined as string | undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") a.dryRun = true;
    else if (argv[i] === "--kind") { const k = argv[++i]; if (k !== "weekly" && k !== "manual") throw new Error("--kind harus weekly atau manual"); a.kind = k; }
    else if (argv[i] === "--out") a.out = argv[++i];
    else if (argv[i] === "--dest") { const d = argv[++i]; if (d !== "drive" && d !== "local") throw new Error("--dest harus drive atau local"); a.dest = d; }
    else if (argv[i] === "--age-recipient") a.recipient = argv[++i];
    else throw new Error(`Argumen tidak dikenal: ${argv[i]}`);
  }
  return a;
}

const latestMigration = (): string => {
  const dir = join(process.cwd(), "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  if (!files.length) throw new Error("supabase/migrations kosong; jalankan dari akar repo.");
  return files[files.length - 1].replace(/\.sql$/, "");
};

function summary(md: string) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) appendFileSync(f, md + "\n");
}

export function renderSummary(r: BackupResult): string {
  const rows = Object.entries(r.manifest.tables).map(([t, v]) => `| ${t} | ${v.rows} |`).join("\n");
  return [
    `### Backup LIFLOO ${r.dryRun ? "(DRY-RUN: tidak diunggah)" : "BERHASIL"}`,
    `- Jenis: **${r.kind}** · berkas: \`${r.stem}\``,
    `- Total baris: ${r.manifest.total_rows} · bundel ${r.bundleBytes} byte · SHA-256 \`${r.bundleSha256.slice(0, 16)}…\``,
    r.retention ? `- Retensi: simpan ${r.retention.kept}, buang ${r.retention.deleted}${r.retention.skipped ? ` (dilewati: ${r.retention.skipped})` : ""}` : "",
    "", "| Tabel | Baris |", "|---|---|", rows,
  ].filter(Boolean).join("\n");
}

export function renderLocalSummary(r: LocalBackupResult): string {
  const rows = Object.entries(r.manifest.tables).map(([t, v]) => `| ${t} | ${v.rows} |`).join("\n");
  return [
    "### Backup LIFLOO terenkripsi BERHASIL",
    `- Berkas: \`${r.relPath}\` · ${r.encryptedBytes} byte (terenkripsi age)`,
    `- Total baris: ${r.manifest.total_rows}`,
    "", "| Tabel | Baris |", "|---|---|", rows,
  ].join("\n");
}

async function main() {
  const env = process.env;
  const secretKey = env.SUPABASE_SECRET_KEY ?? "";
  const saJson = env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "";
  const secrets = [secretKey, saJson];
  try {
    const args = parseArgs(process.argv.slice(2));
    const cfg = loadConfig(env, latestMigration(), args.kind);
    const source = new SupabaseRest(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "", secretKey);
    const log = (m: string) => console.log(m);
    if (args.dest === "local") {
      if (args.dryRun) throw new Error("--dry-run tidak berlaku untuk --dest local.");
      if (!args.out) throw new Error("--dest local memerlukan --out <folder>.");
      const recipient = assertRecipient(args.recipient ?? env.AGE_RECIPIENT);
      const local = await runLocalBackup({ source, log, secrets }, cfg, { outDir: args.out, recipient });
      summary(renderLocalSummary(local));
      return;
    }
    let result: BackupResult;
    if (args.dryRun) {
      result = await runBackup({ source, log, secrets }, cfg, { dryRun: true, outDir: args.out });
    } else {
      const oauth = { clientId: env.GOOGLE_OAUTH_CLIENT_ID ?? "", clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? "", refreshToken: env.GOOGLE_OAUTH_REFRESH_TOKEN ?? "" };
      let drive: GoogleDrive;
      if (oauth.clientId && oauth.clientSecret && oauth.refreshToken) {
        secrets.push(oauth.clientSecret, oauth.refreshToken);
        drive = new GoogleDrive(oauth, env.DRIVE_FOLDER_ID ?? "");
      } else {
        const key = parseServiceAccount(saJson);
        secrets.push(key.private_key);
        drive = new GoogleDrive(key, env.DRIVE_FOLDER_ID ?? "");
      }
      result = await runBackup({ source, runs: source, drive, log, secrets }, cfg, { dryRun: false });
    }
    summary(renderSummary(result));
  } catch (e) {
    const msg = redact(e instanceof Error ? e.message : String(e), secrets);
    console.error(`::error::Backup GAGAL: ${msg}`);
    summary(`### Backup LIFLOO GAGAL\n${msg}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && /cli\.(ts|js|mjs)$/.test(process.argv[1])) void main();
