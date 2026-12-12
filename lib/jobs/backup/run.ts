import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../canonical";
import type { BackupRunRecord, DataSource, Row, RunsWriter } from "../types";
import { makeBundle, makeSidecar, parseBundle } from "./bundle";
import type { BackupConfig } from "./config";
import { makeCsvZip } from "./csv";
import type { DriveClient } from "./drive";
import { readAllTables } from "./export";
import { buildManifest, verifyAgainstManifest, type Manifest } from "./manifest";
import { EXT, jakartaMonth, parseName, stemFor, type Kind } from "./naming";
import { planRetention } from "./retention";

export interface BackupDeps {
  source: DataSource;
  /** Tidak ada pada --dry-run. */
  drive?: DriveClient;
  runs?: RunsWriter;
  now?: () => Date;
  log?: (msg: string) => void;
  /** Teks yang tidak boleh muncul di pesan error/log (mis. kunci). */
  secrets?: string[];
}

export interface BackupResult {
  dryRun: boolean;
  kind: Kind;
  stem: string;
  manifest: Manifest;
  bundleBytes: number;
  bundleSha256: string;
  csvBytes: number;
  driveFileId?: string;
  retention?: { kept: number; deleted: number; skipped?: string };
  outDir?: string;
}

export function redact(msg: string, secrets: string[]): string {
  let s = msg;
  for (const x of secrets) if (x && x.length >= 6) s = s.split(x).join("***");
  return s.slice(0, 500);
}

export async function runBackup(deps: BackupDeps, cfg: BackupConfig, opts: { dryRun: boolean; outDir?: string }): Promise<BackupResult> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => {});
  const startedAt = now();
  const dry = opts.dryRun;
  if (!dry && (!deps.drive || !deps.runs)) throw new Error("Drive dan penulis backup_runs wajib pada run sungguhan.");
  let ownerId: string | undefined = cfg.ownerIdFallback;
  let rowCounts: Record<string, number> = {};
  const schema: string | null = cfg.schemaVersion;
  const uploaded: string[] = [];

  const recordFailure = async (e: unknown) => {
    if (dry || !deps.runs || !ownerId) return;
    try {
      await deps.runs.insertRun({
        owner_id: ownerId, kind: cfg.requestedKind, status: "failed", started_at: startedAt.toISOString(), finished_at: now().toISOString(),
        schema_version: schema, row_counts: rowCounts, checksum: null, drive_file_id: null,
        error: redact(e instanceof Error ? e.message : String(e), deps.secrets ?? []),
      });
    } catch { /* catatan kegagalan itu sendiri gagal: error asli tetap dilempar */ }
  };

  try {
    const { data, pages } = await readAllTables(deps.source);
    const asRows = data as unknown as Record<string, Row[]>;
    const manifestless = buildManifest({ data, createdAt: startedAt, kind: cfg.requestedKind, schemaVersion: cfg.schemaVersion });
    ownerId = manifestless.owner_ids[0] ?? ownerId;
    if (manifestless.owner_ids.length > 1) throw new Error("Data memuat lebih dari satu owner_id; aplikasi ini single-user. Backup dihentikan.");
    rowCounts = Object.fromEntries(Object.entries(manifestless.tables).map(([k, v]) => [k, v.rows]));
    log(`Dibaca ${manifestless.total_rows} baris dari ${Object.keys(rowCounts).length} tabel (${pages} halaman).`);

    // Jenis: backup pertama bulan kalender (Jakarta) menjadi "monthly".
    let kind: Kind = cfg.requestedKind;
    let existing: { id: string; name: string }[] = [];
    if (deps.drive) {
      existing = await deps.drive.listFolder();
      const month = jakartaMonth(startedAt);
      const hasThisMonth = existing.some((f) => { const p = parseName(f.name); return p && jakartaMonth(p.time) === month; });
      if (!hasThisMonth) kind = "monthly";
    }
    const manifest: Manifest = { ...manifestless, kind };
    const stem = stemFor(startedAt, kind);
    const bundle = makeBundle(manifest, asRows);
    const sidecar = makeSidecar(manifest, stem + EXT.bundle, bundle);
    const csv = cfg.includeCsv ? makeCsvZip(data, startedAt) : null;
    log(`Bundel ${stem}${EXT.bundle}: ${bundle.bytes.length} byte, sha256 ${bundle.sha256.slice(0, 12)}…`);

    const result: BackupResult = {
      dryRun: dry, kind, stem, manifest, bundleBytes: bundle.bytes.length, bundleSha256: bundle.sha256, csvBytes: csv?.length ?? 0,
    };

    if (dry) {
      if (opts.outDir) {
        mkdirSync(opts.outDir, { recursive: true });
        writeFileSync(join(opts.outDir, stem + EXT.bundle), bundle.bytes);
        writeFileSync(join(opts.outDir, stem + EXT.manifest), sidecar);
        if (csv) writeFileSync(join(opts.outDir, stem + EXT.csv), csv);
        result.outDir = opts.outDir;
      }
      log("DRY-RUN: tidak ada yang diunggah dan backup_runs tidak ditulis.");
      return result;
    }

    const drive = deps.drive!;
    const putVerified = async (name: string, mime: string, bytes: Buffer): Promise<string> => {
      const f = await drive.upload(name, mime, bytes);
      uploaded.push(f.id);
      const back = await drive.download(f.id);
      if (back.length !== bytes.length || sha256Hex(back) !== sha256Hex(bytes)) {
        throw new Error(`Verifikasi unggahan GAGAL untuk ${name}: ukuran/checksum hasil unduh ulang berbeda.`);
      }
      return f.id;
    };
    const bundleId = await putVerified(stem + EXT.bundle, "application/gzip", bundle.bytes);
    // Bukti dapat dipulihkan: buka bundel hasil unduh ulang dan cocokkan isi dengan manifest.
    const reread = parseBundle(await drive.download(bundleId));
    const problems = verifyAgainstManifest(reread.manifest, reread.tables);
    if (problems.length) throw new Error("Bundel di Drive tidak valid: " + problems.join("; "));
    await putVerified(stem + EXT.manifest, "application/json", sidecar);
    if (csv) await putVerified(stem + EXT.csv, "application/zip", csv);
    result.driveFileId = bundleId;
    log("Unggahan terverifikasi (ukuran + SHA-256 + isi cocok manifest).");

    // Retensi: hanya berkas berpola backup LIFLOO.
    const after = await drive.listFolder();
    const plan = planRetention(after, { keepWeekly: cfg.keepWeekly, keepMonthly: cfg.keepMonthly, maxDeletes: cfg.maxDeletes });
    if (plan.deleteStems.includes(stem)) {
      result.retention = { kept: plan.keepStems.length, deleted: 0, skipped: "backup baru masuk daftar hapus (kebijakan/jam tidak wajar); retensi dilewati" };
    } else if (plan.deleteStems.length > cfg.maxDeletes) {
      result.retention = { kept: plan.keepStems.length, deleted: 0, skipped: `${plan.deleteStems.length} backup akan dihapus, melebihi batas aman ${cfg.maxDeletes}; retensi dilewati (periksa BACKUP_KEEP_*)` };
    } else {
      for (const f of plan.deleteFiles) await drive.trash(f.id);
      result.retention = { kept: plan.keepStems.length, deleted: plan.deleteStems.length };
    }
    log(`Retensi: simpan ${result.retention.kept} backup, buang ${result.retention.deleted}${result.retention.skipped ? " (" + result.retention.skipped + ")" : ""}; ${plan.ignored} berkas lain di folder tidak disentuh.`);

    const rec: BackupRunRecord = {
      owner_id: ownerId ?? "", kind, status: "ok", started_at: startedAt.toISOString(), finished_at: now().toISOString(),
      schema_version: cfg.schemaVersion, row_counts: { ...rowCounts, _bytes: bundle.bytes.length }, checksum: bundle.sha256, drive_file_id: bundleId, error: null,
    };
    if (!rec.owner_id) log("PERINGATAN: database kosong dan BACKUP_OWNER_ID tidak diisi; backup_runs tidak ditulis.");
    else await deps.runs!.insertRun(rec);
    return result;
  } catch (e) {
    // Bersihkan unggahan parsial milik kita sendiri agar tak ada backup setengah jadi yang tampak valid.
    if (deps.drive) for (const id of uploaded) { try { await deps.drive.trash(id); } catch { /* abaikan */ } }
    await recordFailure(e);
    throw e instanceof Error ? new Error(redact(e.message, deps.secrets ?? []), { cause: undefined }) : e;
  }
}
