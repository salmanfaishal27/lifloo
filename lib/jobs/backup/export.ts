import { FOREIGN_KEYS, SKIP_COLUMNS, TABLES, pkOf, type TableName } from "../tables";
import type { DataSource, Row } from "../types";

export const PAGE_SIZE = 1000;

/** Baca satu tabel penuh per halaman (keyset menurut id), buang kolom turunan. */
export async function readTable(source: DataSource, table: TableName, pageSize = PAGE_SIZE): Promise<{ rows: Row[]; pages: number }> {
  const rows: Row[] = [];
  const skip = SKIP_COLUMNS[table] ?? [];
  let last: string | null = null;
  let pages = 0;
  for (;;) {
    const page = await source.fetchPage(table, last, pageSize);
    pages++;
    for (const r of page) {
      const id = r[pkOf(table)];
      if (typeof id !== "string") throw new Error(`Tabel ${table}: baris tanpa id.`);
      if (last !== null && id <= last) throw new Error(`Tabel ${table}: urutan id tidak naik (paging rusak).`);
      last = id;
      const copy: Row = { ...r };
      for (const c of skip) delete copy[c];
      rows.push(copy);
    }
    if (page.length < pageSize) break;
  }
  return { rows, pages };
}

/**
 * Periksa konsistensi hasil baca (pembacaan antar tabel bukan snapshot tunggal):
 * semua FK menunjuk baris yang ada dan setiap transfer punya tepat dua sisi. Mengembalikan daftar masalah.
 */
export function checkIntegrity(data: Record<string, Row[]>): string[] {
  const problems: string[] = [];
  const ids = new Map<string, Set<string>>();
  for (const t of TABLES) ids.set(t, new Set((data[t] ?? []).map((r) => String(r[pkOf(t)]))));
  for (const [child, col, parent] of FOREIGN_KEYS) {
    let bad = 0;
    for (const r of data[child] ?? []) {
      const v = r[col];
      if (v != null && !ids.get(parent)!.has(String(v))) bad++;
    }
    if (bad) problems.push(`${child}.${col}: ${bad} baris menunjuk ${parent} yang tidak ada`);
  }
  const groups = new Map<string, Set<string>>();
  for (const r of data.transactions ?? []) {
    if (r.transfer_group_id == null) continue;
    const g = String(r.transfer_group_id);
    (groups.get(g) ?? groups.set(g, new Set()).get(g)!).add(String(r.transfer_direction));
  }
  let bad = 0;
  for (const dirs of groups.values()) if (!(dirs.has("in") && dirs.has("out"))) bad++;
  const legs = new Map<string, number>();
  for (const r of data.transactions ?? []) if (r.transfer_group_id != null) legs.set(String(r.transfer_group_id), (legs.get(String(r.transfer_group_id)) ?? 0) + 1);
  for (const n of legs.values()) if (n !== 2) bad++;
  if (bad) problems.push(`transactions: ${bad} transfer tidak utuh (bukan tepat dua sisi)`);
  return problems;
}

/**
 * Baca semua tabel. Urutan baca TERBALIK dari urutan FK (anak dulu, lalu induk) supaya baris induk yang dibuat
 * saat pembacaan berjalan tetap tertangkap; lalu cek integritas dan ulangi (maks `attempts`) bila tidak konsisten.
 */
export async function readAllTables(source: DataSource, opts: { pageSize?: number; attempts?: number } = {}): Promise<{ data: Record<TableName, Row[]>; pages: number }> {
  const attempts = opts.attempts ?? 3;
  let last: string[] = [];
  for (let i = 0; i < attempts; i++) {
    const data = {} as Record<TableName, Row[]>;
    let pages = 0;
    for (const t of [...TABLES].reverse()) {
      const r = await readTable(source, t, opts.pageSize);
      data[t] = r.rows;
      pages += r.pages;
    }
    last = checkIntegrity(data);
    if (last.length === 0) return { data, pages };
  }
  throw new Error("Data tidak konsisten setelah " + attempts + " percobaan baca: " + last.join("; "));
}
