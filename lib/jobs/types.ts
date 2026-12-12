/** Tipe bersama untuk job backup/restore (jalan di Node/GitHub Actions, BUKAN di Worker). */
export type Row = Record<string, unknown>;

/** Sumber data tabel (PostgREST di produksi, PGlite/palsu di tes). Halaman diurut menurut `id` (keyset). */
export interface DataSource {
  fetchPage(table: string, afterId: string | null, limit: number): Promise<Row[]>;
}

export interface BackupRunRecord {
  owner_id: string;
  kind: "weekly" | "monthly" | "manual";
  status: "ok" | "failed";
  started_at: string;
  finished_at: string;
  schema_version: string | null;
  row_counts: Record<string, number>;
  checksum: string | null;
  drive_file_id: string | null;
  error: string | null;
}

/** Penulis `backup_runs` (kunci secret; melewati RLS). */
export interface RunsWriter {
  insertRun(run: BackupRunRecord): Promise<void>;
}
