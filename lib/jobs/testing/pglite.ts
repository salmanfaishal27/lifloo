/** Pembantu TES: database PGlite berisi migrasi nyata + adapter sumber/tujuan/penulis yang memakai peran service_role. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pkOf, type TableName } from "../tables";
import type { MonthTotal } from "../ledger";
import type { RestoreTarget } from "../restore/target";
import type { BackupRunRecord, DataSource, Row, RunsWriter } from "../types";

export const OWNER = "11111111-1111-4111-8111-111111111111";
const SUPA = join(process.cwd(), "supabase");

export async function makeDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(SUPA, "tests/prelude_pglite.sql"), "utf8"));
  for (const m of readdirSync(join(SUPA, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(SUPA, "migrations", m), "utf8"));
  }
  return db;
}
export const migrationNames = () => readdirSync(join(SUPA, "migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => f.replace(/\.sql$/, ""));

export async function seedSample(db: PGlite, owner = OWNER): Promise<void> {
  await db.exec(`insert into auth.users(id,email) values ('${owner}','owner@example.test') on conflict do nothing`);
  await db.exec("set lifloo.env = 'test'");
  await db.exec(readFileSync(join(SUPA, "seed.sql"), "utf8"));
  await db.exec("reset lifloo.env");
  // Tambahan: utang, tabungan, kategori terarsip yang masih dirujuk transaksi, akun terarsip yang dirujuk transaksi.
  await db.exec(`
    insert into public.debts (owner_id, name, principal) values ('${owner}', 'Cicilan HP', 3000000);
    insert into public.categories (id, owner_id, name, kind) values ('00000000-0000-4000-8000-0000000000c1', '${owner}', 'Hobi lama', 'expense');
    insert into public.categories (id, owner_id, name, kind) values ('00000000-0000-4000-8000-0000000000c2', '${owner}', 'Food & Drink', 'income');
    insert into public.transactions (id, owner_id, tx_date, type, account_id, category_id, amount, note)
      select '00000000-0000-4000-8000-0000000000d1', '${owner}', '2026-11-05', 'expense', a.id, '00000000-0000-4000-8000-0000000000c1', 77000, 'beli hobi'
      from public.accounts a where a.name = 'Main Bank';
    update public.categories set archived_at = '2026-12-01T00:00:00Z' where id = '00000000-0000-4000-8000-0000000000c1';
    insert into public.transactions (id, owner_id, tx_date, type, account_id, category_id, amount, note)
      select '00000000-0000-4000-8000-0000000000d2', '${owner}', '2026-11-06', 'income', a.id, c.id, 5000, 'bunga lama'
      from public.accounts a, public.categories c where a.name = 'E-Wallet' and c.id = '00000000-0000-4000-8000-0000000000c2';
    insert into public.accounts (id, owner_id, name, type) values ('00000000-0000-4000-8000-0000000000a9', '${owner}', 'Rekening lama', 'bank');
    insert into public.transactions (id, owner_id, tx_date, type, account_id, category_id, amount)
      select '00000000-0000-4000-8000-0000000000d3', '${owner}', '2026-10-01', 'income', '00000000-0000-4000-8000-0000000000a9', c.id, 1000
      from public.categories c where c.id = '00000000-0000-4000-8000-0000000000c2';
    update public.accounts set archived_at = '2026-11-30T00:00:00Z', name = 'Main Bank' where id = '00000000-0000-4000-8000-0000000000a9';
    -- Activities (migrasi 13): rantai tugas berulang dengan id anak < id induk (menguji urutan restore), subtugas, inbox, profil.
    insert into public.tasks (id, owner_id, title, status, due_date, recur_freq, recur_interval, recur_source_id) values
      ('00000000-0000-4000-8000-000000000f01', '${owner}', 'Rutin mingguan', 'done', '2026-12-01', 'weekly', 1, null),
      ('00000000-0000-4000-8000-000000000e01', '${owner}', 'Rutin mingguan', 'done', '2026-12-08', 'weekly', 1, '00000000-0000-4000-8000-000000000f01'),
      ('00000000-0000-4000-8000-000000000d01', '${owner}', 'Rutin mingguan', 'not_started', '2026-12-15', 'weekly', 1, '00000000-0000-4000-8000-000000000e01');
    insert into public.task_subtasks (id, owner_id, task_id, title, done, sort_order) values
      ('00000000-0000-4000-8000-000000000a01', '${owner}', '00000000-0000-4000-8000-000000000d01', 'Langkah 1', false, 0);
    insert into public.inbox_items (id, owner_id, title, done, processed_task_id) values
      ('00000000-0000-4000-8000-000000000b01', '${owner}', 'Catatan terbuka', false, null),
      ('00000000-0000-4000-8000-000000000b02', '${owner}', 'Catatan diproses', true, '00000000-0000-4000-8000-000000000d01');
    insert into public.profiles (owner_id, display_name) values ('${owner}', 'Pemilik Uji') on conflict (owner_id) do nothing;
    -- Tautan habit -> goal (migrasi 20261219000000): satu ke goal aktif, satu ke goal terarsip (menguji urutan restore goals sebelum habits).
    insert into public.goals (id, owner_id, name, method, status, archived_at) values
      ('00000000-0000-4000-8000-0000000000e1', '${owner}', 'Goal lama terarsip', 'milestone', 'cancelled', '2026-11-01T00:00:00Z');
    update public.habits set goal_id = (select id from public.goals where archived_at is null order by id limit 1)
      where id = (select id from public.habits order by id limit 1);
    update public.habits set goal_id = '00000000-0000-4000-8000-0000000000e1'
      where id = (select id from public.habits order by id desc limit 1) and (select count(*) from public.habits) > 1;
  `);
}

const withRole = async <T,>(db: PGlite, fn: () => Promise<T>): Promise<T> => {
  await db.exec("set role service_role");
  try { return await fn(); } finally { await db.exec("reset role"); }
};

/** Meniru PostgREST: baris sebagai JSON (to_jsonb), urut id, keyset. */
export class PgSource implements DataSource, RunsWriter {
  pageCalls: { table: string; afterId: string | null; limit: number }[] = [];
  constructor(private db: PGlite) {}
  fetchPage(table: string, afterId: string | null, limit: number): Promise<Row[]> {
    this.pageCalls.push({ table, afterId, limit });
    return withRole(this.db, async () => {
      const r = await this.db.query<{ j: Row }>(`select to_jsonb(t) j from public.${table} t where ($1::uuid is null or ${pkOf(table as TableName)} > $1::uuid) order by ${pkOf(table as TableName)} limit $2`, [afterId, limit]);
      return r.rows.map((x) => x.j);
    });
  }
  insertRun(run: BackupRunRecord): Promise<void> {
    return withRole(this.db, async () => {
      await this.db.query(
        `insert into public.backup_runs (owner_id, kind, status, started_at, finished_at, schema_version, row_counts, checksum, drive_file_id, error)
         values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
        [run.owner_id, run.kind, run.status, run.started_at, run.finished_at, run.schema_version, JSON.stringify(run.row_counts), run.checksum, run.drive_file_id, run.error],
      );
    });
  }
}

export class PgTarget implements RestoreTarget {
  constructor(private db: PGlite) {}
  async countRows(table: string) { return withRole(this.db, async () => Number((await this.db.query<{ n: string }>(`select count(*)::text n from public.${table}`)).rows[0].n)); }
  async ownerExists(id: string) { return (await this.db.query(`select 1 from auth.users where id = $1`, [id])).rows.length > 0; }
  async insertRows(table: string, rows: Row[]) {
    const cols = Object.keys(rows[0]).map((c) => `"${c}"`).join(",");
    await withRole(this.db, () => this.db.query(`insert into public.${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`, [JSON.stringify(rows)]));
  }
  async patchRow(table: string, id: string, patch: Row) {
    const keys = Object.keys(patch);
    await withRole(this.db, () => this.db.query(`update public.${table} set ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(",")} where id = $1`, [id, ...keys.map((k) => patch[k])]));
  }
  async accountBalances() {
    return withRole(this.db, async () => Object.fromEntries((await this.db.query<{ account_id: string; balance: string }>(`select account_id, balance::text balance from public.v_account_balances`)).rows.map((r) => [r.account_id, Number(r.balance)])));
  }
  async monthlyTotals(): Promise<MonthTotal[]> {
    return withRole(this.db, async () => (await this.db.query<{ p: string; income: string; expense: string }>(`select to_char(period,'YYYY-MM') p, income::text income, expense::text expense from public.v_monthly_cashflow order by period`)).rows.map((r) => ({ period: r.p, income: Number(r.income), expense: Number(r.expense) })));
  }
}
