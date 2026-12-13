import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DataSource, Row } from "../types";
import { makeBundle } from "./bundle";
import type { BackupConfig } from "./config";
import { encryptForRecipient } from "./encrypt";
import { readAllTables } from "./export";
import { buildManifest, type Manifest } from "./manifest";
import { redact } from "./run";

export interface LocalBackupResult { file: string; relPath: string; manifest: Manifest; plainBytes: number; encryptedBytes: number }

/** `YYYY/lifloo-YYYY-MM-DD.age` (tanggal UTC). */
export const localRelPath = (d: Date): string => {
  const y = String(d.getUTCFullYear()), md = `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return `${y}/lifloo-${y}-${md}.age`;
};

/**
 * Tujuan LOKAL: baca database -> bundel (manifest + semua tabel) -> enkripsi age -> SATU berkas `.age` di `outDir`.
 * Tidak pernah menulis teks polos ke disk; tidak menulis `backup_runs` (tanpa perubahan DB).
 */
export async function runLocalBackup(
  deps: { source: DataSource; now?: () => Date; log?: (m: string) => void; secrets?: string[] },
  cfg: BackupConfig,
  opts: { outDir: string; recipient: string },
): Promise<LocalBackupResult> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => {});
  try {
    const startedAt = now();
    const { data, pages } = await readAllTables(deps.source);
    const manifest = buildManifest({ data, createdAt: startedAt, kind: cfg.requestedKind, schemaVersion: cfg.schemaVersion });
    if (manifest.owner_ids.length > 1) throw new Error("Data memuat lebih dari satu owner_id; aplikasi ini single-user. Backup dihentikan.");
    log(`Dibaca ${manifest.total_rows} baris dari ${Object.keys(manifest.tables).length} tabel (${pages} halaman).`);
    const bundle = makeBundle(manifest, data as unknown as Record<string, Row[]>);
    const cipher = await encryptForRecipient(bundle.bytes, opts.recipient);
    const relPath = localRelPath(startedAt);
    const file = join(opts.outDir, relPath);
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + ".tmp";
    writeFileSync(tmp, cipher, { mode: 0o644 });
    renameSync(tmp, file);
    log(`Tertulis (terenkripsi): ${relPath}, ${cipher.length} byte.`);
    return { file, relPath, manifest, plainBytes: bundle.bytes.length, encryptedBytes: cipher.length };
  } catch (e) {
    throw new Error(redact(e instanceof Error ? e.message : String(e), deps.secrets ?? []));
  }
}
