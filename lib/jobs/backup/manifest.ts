import { BACKUP_FORMAT, TABLES, type TableName } from "../tables";
import { tableChecksum } from "../canonical";
import { computeAccountBalances, computeMonthlyTotals, type MonthTotal } from "../ledger";
import type { Row } from "../types";

export interface Manifest {
  format: typeof BACKUP_FORMAT;
  created_at: string;
  kind: "weekly" | "monthly" | "manual";
  /** Nama migrasi terakhir di repo saat backup dibuat (tanda versi skema). */
  schema_version: string;
  owner_ids: string[];
  tables: Record<string, { rows: number; sha256: string }>;
  total_rows: number;
  /** Untuk verifikasi restore. */
  balances: Record<string, number>;
  monthly: MonthTotal[];
  /** Titik ekstensi: backup Notion (tugas/proyek/inbox) belum ada karena adapter Notion belum dibuat. */
  notion: { included: false; reason: string };
}

export function buildManifest(args: {
  data: Record<TableName, Row[]>;
  createdAt: Date;
  kind: Manifest["kind"];
  schemaVersion: string;
}): Manifest {
  const tables: Manifest["tables"] = {};
  let total = 0;
  const owners = new Set<string>();
  for (const t of TABLES) {
    const rows = args.data[t] ?? [];
    tables[t] = { rows: rows.length, sha256: tableChecksum(rows) };
    total += rows.length;
    for (const r of rows) if (typeof r.owner_id === "string") owners.add(r.owner_id);
  }
  return {
    format: BACKUP_FORMAT,
    created_at: args.createdAt.toISOString(),
    kind: args.kind,
    schema_version: args.schemaVersion,
    owner_ids: [...owners].sort(),
    tables,
    total_rows: total,
    balances: computeAccountBalances(args.data.accounts, args.data.transactions),
    monthly: computeMonthlyTotals(args.data.transactions),
    notion: { included: false, reason: "Adapter Notion belum dibuat; tugas/proyek/inbox belum dicadangkan." },
  };
}

/** Periksa isi bundel terhadap manifest-nya sendiri. Mengembalikan daftar masalah (kosong = valid). */
export function verifyAgainstManifest(m: Manifest, data: Record<string, Row[]>): string[] {
  const problems: string[] = [];
  if (m.format !== BACKUP_FORMAT) problems.push(`format tidak dikenal: ${String(m.format)}`);
  for (const t of TABLES) {
    const meta = m.tables?.[t];
    const rows = data[t];
    if (!meta || !Array.isArray(rows)) { problems.push(`tabel ${t} tidak ada di berkas`); continue; }
    if (rows.length !== meta.rows) problems.push(`tabel ${t}: ${rows.length} baris, manifest ${meta.rows}`);
    if (tableChecksum(rows) !== meta.sha256) problems.push(`tabel ${t}: checksum SHA-256 tidak cocok`);
  }
  return problems;
}
