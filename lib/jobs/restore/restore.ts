import { gunzipSync } from "node:zlib";
import { sha256Hex } from "../canonical";
import { TABLES, type TableName } from "../tables";
import type { Row } from "../types";
import { parseBundle, type BundleJson } from "../backup/bundle";
import { verifyAgainstManifest } from "../backup/manifest";
import type { RestoreTarget } from "./target";

export interface RestoreOptions {
  /** false (default) = dry-run: hanya memvalidasi dan membaca target, tidak menulis apa pun. */
  apply: boolean;
  allowNonEmpty: boolean;
  /** owner_id lama -> baru. Tanpa entri: pakai id yang sama (harus ada di auth.users target). */
  ownerMap: Record<string, string>;
  /** Versi skema (migrasi terakhir) repo ini; backup yang lebih baru dari kode ditolak. */
  repoSchemaVersion?: string;
  allowSchemaMismatch: boolean;
  /** Isi sidecar `.manifest.json` (opsional): memeriksa checksum + ukuran berkas bundel. */
  sidecar?: Uint8Array;
  batchSize?: number;
  log?: (m: string) => void;
}

export interface Check { name: string; ok: boolean; detail?: string }
export interface RestoreReport {
  mode: "dry-run" | "apply";
  ok: boolean;
  checks: Check[];
  counts: Record<string, number>;
}

/** Validasi berkas TANPA menyentuh database. Melempar bila rusak. */
export function validateBundle(bytes: Uint8Array, sidecar?: Uint8Array): BundleJson {
  if (sidecar) {
    const sc = JSON.parse(Buffer.from(sidecar).toString("utf8")) as { bundle?: { bytes: number; sha256: string } };
    if (!sc.bundle) throw new Error("Berkas manifest pendamping tidak memuat identitas bundel.");
    if (sc.bundle.bytes !== bytes.length || sc.bundle.sha256 !== sha256Hex(bytes)) {
      throw new Error("Ukuran/SHA-256 berkas bundel TIDAK cocok dengan manifest pendamping (berkas rusak atau salah pasangan).");
    }
  }
  try { gunzipSync(bytes); } catch { throw new Error("Berkas bukan gzip yang valid."); }
  const b = parseBundle(bytes);
  const problems = verifyAgainstManifest(b.manifest, b.tables);
  if (problems.length) throw new Error("Validasi manifest GAGAL: " + problems.join("; "));
  return b;
}

/** Kelompokkan baris menjadi batch; kedua sisi transfer selalu satu batch (pemicu pasangan dicek per transaksi). */
export function batchRows(table: string, rows: Row[], size: number): Row[][] {
  const units: Row[][] = [];
  if (table === "transactions") {
    const byGroup = new Map<string, Row[]>();
    for (const r of rows) {
      if (r.transfer_group_id == null) units.push([r]);
      else {
        const g = String(r.transfer_group_id);
        if (!byGroup.has(g)) { const u: Row[] = []; byGroup.set(g, u); units.push(u); }
        byGroup.get(g)!.push(r);
      }
    }
  } else for (const r of rows) units.push([r]);
  const out: Row[][] = [];
  let cur: Row[] = [];
  for (const u of units) {
    if (cur.length && cur.length + u.length > size) { out.push(cur); cur = []; }
    cur.push(...u);
  }
  if (cur.length) out.push(cur);
  return out;
}

const placeholder = (id: unknown) => `__restore_${String(id).slice(0, 8)}`;

export async function restore(target: RestoreTarget, bytes: Uint8Array, opts: RestoreOptions): Promise<RestoreReport> {
  const log = opts.log ?? (() => {});
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail?: string) => { checks.push({ name, ok, detail }); log(`${ok ? "OK  " : "GAGAL"} ${name}${detail ? " — " + detail : ""}`); return ok; };
  const report = (counts: Record<string, number> = {}): RestoreReport => ({ mode: opts.apply ? "apply" : "dry-run", ok: checks.every((c) => c.ok), checks, counts });

  // 1. Berkas: gzip, format, jumlah baris, SHA-256 per tabel (+ pendamping).
  let b: BundleJson;
  try { b = validateBundle(bytes, opts.sidecar); } catch (e) { add("berkas valid (manifest + checksum)", false, (e as Error).message); return report(); }
  add("berkas valid (manifest + checksum)", true, `${b.manifest.total_rows} baris, dibuat ${b.manifest.created_at}`);
  const m = b.manifest;

  // 2. Versi skema.
  if (opts.repoSchemaVersion) {
    const same = m.schema_version === opts.repoSchemaVersion;
    const newer = m.schema_version > opts.repoSchemaVersion;
    add("versi skema cocok", same || (!newer && opts.allowSchemaMismatch), same ? m.schema_version : `backup ${m.schema_version} vs kode ${opts.repoSchemaVersion}${newer ? " (backup LEBIH BARU dari kode)" : " (backup lebih lama; terapkan migrasi ke target dulu, atau --allow-schema-mismatch)"}`);
    if (newer) return report();
  }

  // 3. Pemetaan owner eksplisit.
  const map: Record<string, string> = {};
  for (const old of m.owner_ids) map[old] = opts.ownerMap[old] ?? old;
  for (const k of Object.keys(opts.ownerMap)) if (!m.owner_ids.includes(k)) add(`pemetaan owner ${k}`, false, "id ini tidak ada di backup");
  for (const [old, neu] of Object.entries(map)) {
    const ok = await target.ownerExists(neu);
    add(`owner tujuan ada di auth.users (${old === neu ? "id sama" : "dipetakan"})`, ok, ok ? undefined : `pengguna ${neu} belum ada di proyek tujuan: login Google sekali di proyek tujuan lalu gunakan --map-owner ${old}=<id baru>`);
  }

  // 4. Target harus kosong.
  const counts: Record<string, number> = {};
  for (const t of TABLES) counts[t] = await target.countRows(t);
  const nonEmpty = TABLES.filter((t) => counts[t] > 0);
  if (nonEmpty.length && !opts.allowNonEmpty) add("database tujuan KOSONG", false, `tidak kosong (${nonEmpty.map((t) => `${t}=${counts[t]}`).join(", ")}). Restore menolak menimpa; gunakan proyek/database kosong atau --allow-non-empty (tidak pernah menghapus; bentrok id akan gagal).`);
  else add("database tujuan kosong", true, nonEmpty.length ? "TIDAK kosong tetapi --allow-non-empty diberikan" : undefined);
  if (!checks.every((c) => c.ok)) return report();

  if (!opts.apply) {
    log("DRY-RUN: tidak ada yang ditulis. Urutan restore: " + TABLES.join(" → "));
    return report(Object.fromEntries(TABLES.map((t) => [t, m.tables[t].rows])));
  }

  // 5. Pulihkan urut FK. Akun/kategori terarsip yang dirujuk transaksi dimasukkan dulu sebagai aktif
  //    (pemicu menolak transaksi ke akun/kategori terarsip), lalu dikembalikan ke terarsip + nama aslinya di akhir.
  const size = opts.batchSize ?? 500;
  const usedAccounts = new Set(b.tables.transactions.map((r) => String(r.account_id)));
  const usedCategories = new Set(b.tables.transactions.filter((r) => r.category_id != null).map((r) => String(r.category_id)));
  const deferred: { table: TableName; id: string; patch: Row }[] = [];
  for (const t of TABLES) {
    let rows: Row[] = b.tables[t].map((r) => ({ ...r, owner_id: map[String(r.owner_id)] ?? r.owner_id }));
    if (t === "categories") rows = [...rows].sort((a, c) => Number(a.parent_id != null) - Number(c.parent_id != null));
    if (t === "tasks") rows = parentsFirst(rows, "recur_source_id");   // penerus berulang boleh berantai (FK ke tabel yang sama)
    if (t === "accounts" || t === "categories") {
      const used = t === "accounts" ? usedAccounts : usedCategories;
      rows = rows.map((r) => {
        if (r.archived_at == null || !used.has(String(r.id))) return r;
        deferred.push({ table: t, id: String(r.id), patch: { archived_at: r.archived_at, name: r.name } });
        return { ...r, archived_at: null, name: placeholder(r.id) };
      });
    }
    for (const batch of batchRows(t, rows, size)) await target.insertRows(t, batch);
    log(`dipulihkan ${t}: ${rows.length}`);
  }
  for (const d of deferred) await target.patchRow(d.table, d.id, d.patch);
  if (deferred.length) log(`dikembalikan ke status terarsip: ${deferred.length} baris (updated_at baris ini = waktu restore)`);

  // 6. Verifikasi setelah pulih.
  const after: Record<string, number> = {};
  for (const t of TABLES) {
    after[t] = await target.countRows(t);
    add(`jumlah baris ${t}`, after[t] === m.tables[t].rows, `${after[t]} / manifest ${m.tables[t].rows}`);
  }
  const bal = await target.accountBalances();
  const badBal = Object.entries(m.balances).filter(([id, v]) => bal[id] !== v).map(([id, v]) => `${id.slice(0, 8)}: ${bal[id]} ≠ ${v}`);
  add("saldo setiap akun dihitung ulang = manifest", badBal.length === 0 && Object.keys(bal).length === Object.keys(m.balances).length, badBal.slice(0, 5).join("; ") || `${Object.keys(bal).length} akun`);
  const mo = await target.monthlyTotals();
  const key = (x: { period: string; income: number; expense: number }[]) => JSON.stringify(x.map((e) => [e.period.slice(0, 7), Number(e.income), Number(e.expense)]));
  add("total pemasukan/pengeluaran per bulan = manifest", key(mo) === key(m.monthly));
  return report(after);
}

/** Urutkan baris agar induk (lewat kolom FK ke tabel yang sama) selalu mendahului anak, untuk rantai sedalam apa pun. Stabil. */
export function parentsFirst(rows: Row[], col: string): Row[] {
  const ids = new Set(rows.map((r) => String(r.id)));
  const placed = new Set<string>();
  const out: Row[] = [];
  let pending = rows;
  while (pending.length) {
    const next: Row[] = [];
    for (const r of pending) {
      const p = r[col];
      if (p == null || !ids.has(String(p)) || placed.has(String(p))) { out.push(r); placed.add(String(r.id)); } else next.push(r);
    }
    if (next.length === pending.length) { out.push(...next); break; }   // siklus tak mungkin; jangan loop selamanya
    pending = next;
  }
  return out;
}
