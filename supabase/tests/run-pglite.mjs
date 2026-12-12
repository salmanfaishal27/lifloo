// Uji migrasi LIFLOO tanpa akun cloud, memakai PGlite (Postgres WASM).
// Jalankan dari folder sementara di LUAR repo yang sudah `npm i @electric-sql/pglite`:
//   node <repo>/supabase/tests/run-pglite.mjs <path-repo>
// (lihat supabase/README.md). Tidak menyentuh proyek Supabase mana pun.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const repo = process.argv[2] ?? ".";
const sdir = join(repo, "supabase");
const db = new PGlite();
let pass = 0, fail = 0;
const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

const ok = (name) => { pass++; console.log("  ok   " + name); };
const bad = (name, why) => { fail++; console.log("  FAIL " + name + " -> " + why); };
const eq = (name, got, want) => (JSON.stringify(got) === JSON.stringify(want) ? ok(name) : bad(name, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`));

async function as(role, sub, fn) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${sub ?? ""}', false);`);
  try { return await fn(); } finally { await db.exec("reset role"); }
}
async function expectErr(name, code, fn) {
  try { await fn(); bad(name, "tidak error"); }
  catch (e) { (code === "*" || e.code === code || String(e.message).includes(code)) ? ok(name) : bad(name, `kode ${e.code}: ${e.message}`); }
}
const q = async (sql, params) => (await db.query(sql, params)).rows;

const migrations = readdirSync(join(sdir, "migrations")).filter((f) => f.endsWith(".sql")).sort();
console.log("== skema ==");
await db.exec(readFileSync(join(sdir, "tests/prelude_pglite.sql"), "utf8"));
for (const m of migrations) await db.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
ok(`${migrations.length} migrasi diterapkan berurutan`);
try { for (const m of migrations) await db.exec(readFileSync(join(sdir, "migrations", m), "utf8")); ok("menjalankan ulang semua migrasi tidak error"); }
catch (e) { bad("menjalankan ulang migrasi", e.message); }

const tables = (await q(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'`));
eq("RLS aktif di SEMUA tabel public", tables.filter((t) => !t.relrowsecurity).map((t) => t.relname), []);
eq("tidak ada tabel tasks/projects/inbox", tables.filter((t) => /^(tasks|projects|inbox)/.test(t.relname)).length, 0);

console.log("== hook allowlist ==");
await as("supabase_auth_admin", null, async () => {
  const h = (e) => q("select public.hook_before_user_created($1::jsonb) r", [JSON.stringify({ user: { email: e } })]);
  eq("allowlist kosong -> tolak (gagal-tertutup)", (await h("owner@example.test"))[0].r.error.http_code, 403);
});
await db.exec("insert into public.owner_allowlist(email) values ('owner@example.test')");
await as("supabase_auth_admin", null, async () => {
  const h = (e) => q("select public.hook_before_user_created($1::jsonb) r", [JSON.stringify({ user: { email: e } })]);
  eq("email allowlist -> izinkan", (await h("Owner@Example.test"))[0].r, {});
  eq("email lain -> tolak 403", (await h("x@example.test"))[0].r.error.http_code, 403);
  eq("tanpa email -> tolak", (await q("select public.hook_before_user_created('{\"user\":{}}'::jsonb) r"))[0].r.error.http_code, 403);
});
await expectErr("allowlist hanya boleh satu baris", "23505", () => db.exec("insert into public.owner_allowlist(email) values ('b@example.test')"));
await expectErr("email allowlist wajib huruf kecil", "23514", () => db.exec("delete from public.owner_allowlist; insert into public.owner_allowlist(email) values ('A@example.test')"));
await db.exec("insert into public.owner_allowlist(email) values ('owner@example.test') on conflict do nothing");
await expectErr("authenticated tidak bisa membaca allowlist", "42501", () => as("authenticated", OWNER, () => q("select * from public.owner_allowlist")));
await expectErr("anon tidak bisa memanggil hook", "42501", () => as("anon", null, () => q("select public.hook_before_user_created('{}'::jsonb)")));
await as("anon", null, async () => eq("anon boleh keepalive", typeof (await q("select public.keepalive() t"))[0].t !== "undefined", true));

console.log("== seed ==");
await db.exec(`insert into auth.users(id,email) values ('${OWNER}','owner@example.test')`);
await expectErr("seed ditolak tanpa tanda lifloo.env=test", "UJI", () => db.exec(readFileSync(join(sdir, "seed.sql"), "utf8")));
await db.exec("set lifloo.env = 'test'");
await db.exec(readFileSync(join(sdir, "seed.sql"), "utf8"));
ok("seed.sql termuat di proyek uji");
await db.exec("reset lifloo.env");

console.log("== saldo, arus kas, anggaran ==");
await as("authenticated", OWNER, async () => {
  const bal = Object.fromEntries((await q("select name, balance::text b from public.v_account_balances")).map((r) => [r.name, r.b]));
  eq("saldo BCA Main", bal["BCA Main"], "41740000");
  eq("saldo Cash Wallet", bal["Cash Wallet"], "664000");
  eq("saldo GoPay", bal["GoPay"], "-33000");
  eq("saldo Dana Darurat (transfer masuk)", bal["Emergency Fund (Jago)"], "23000000");
  const cf = (await q("select income::text i, expense::text e from public.v_monthly_cashflow where period = '2026-12-01'"))[0];
  eq("arus kas Des: transfer tidak dihitung pemasukan/pengeluaran", cf, { i: "21250000", e: "3014000" });
  const br = await q(`select c.name, r.spent::text s from public.v_budget_realization r join public.categories c on c.id=r.category_id
                      where r.period='2026-12-01' and c.name='Food & Drink'`);
  eq("realisasi anggaran Food & Drink (termasuk subkategori)", br[0].s, "1241000");
});

console.log("== transfer atomik & idempoten ==");
const [A1, A2] = (await q("select id from public.accounts where name in ('BCA Main','Cash Wallet') order by name")).map((r) => r.id);
const OP = "33333333-3333-3333-3333-333333333333";
await as("authenticated", OWNER, async () => {
  const bca = A1, tunai = A2;
  await q("select public.record_transfer($1,$2,$3,500000,'2026-12-12','tarik tunai')", [OP, bca, tunai]);
  await q("select public.record_transfer($1,$2,$3,500000,'2026-12-12','tarik tunai')", [OP, bca, tunai]);
  eq("transfer ganda dengan kunci sama -> tetap 2 baris", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1", [OP]))[0].n, 2);
  const bal = Object.fromEntries((await q("select name, balance::text b from public.v_account_balances")).map((r) => [r.name, r.b]));
  eq("saldo BCA turun 500rb sekali saja", bal["BCA Main"], "41240000");
  eq("saldo Tunai naik 500rb sekali saja", bal["Cash Wallet"], "1164000");
  const cf = (await q("select income::text i, expense::text e from public.v_monthly_cashflow where period = '2026-12-01'"))[0];
  eq("arus kas tak berubah setelah transfer", cf, { i: "21250000", e: "3014000" });
  await expectErr("kunci sama, nominal beda -> ditolak", "23505", () => q("select public.record_transfer($1,$2,$3,600000,'2026-12-12')", [OP, bca, tunai]));
  await expectErr("transfer nominal 0 ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,0,'2026-12-12')", [bca, tunai]));
  await expectErr("transfer nominal negatif ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,-5,'2026-12-12')", [bca, tunai]));
  await expectErr("transfer ke akun sama ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$1,100,'2026-12-12')", [bca]));
  await expectErr("transfer ke akun diarsipkan ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,(select id from public.accounts where name like 'Old Mandiri%'),100,'2026-12-12')", [bca]));
  eq("archive_transfer mengarsipkan dua sisi", (await q("select public.archive_transfer($1) n", [OP]))[0].n, 2);
  eq("saldo kembali setelah transfer diarsipkan", (await q("select balance::text b from public.v_account_balances where name='BCA Main'"))[0].b, "41740000");
});
await as("authenticated", OWNER, async () => {
  let msg = null;
  try {
    await db.exec(`begin; update public.transactions set archived_at = now()
      where id = (select id from public.transactions where type='transfer' and transfer_direction='out' and archived_at is null limit 1); commit;`);
  } catch (e) { msg = e.code; }
  await db.exec("rollback").catch(() => {});
  eq("mengarsipkan satu sisi transfer ditolak saat commit", msg, "23514");
});

console.log("== constraint ==");
const [CATX] = (await q("select id from public.categories where name='Salary'")).map((r) => r.id);
const [CATE] = (await q("select id from public.categories where name='Entertainment'")).map((r) => r.id);
await as("authenticated", OWNER, async () => {
  const ins = (type, cat, amt) => q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12',$1,$2,$3,$4)", [type, A1, cat, amt]);
  await expectErr("nominal 0 ditolak", "23514", () => ins("expense", CATE, 0));
  await expectErr("nominal negatif ditolak", "23514", () => ins("expense", CATE, -1000));
  await expectErr("jenis kategori tak cocok ditolak", "23514", () => ins("expense", CATX, 1000));
  await expectErr("income tanpa kategori ditolak", "23514", () => ins("income", null, 1000));
  await expectErr("transfer lewat insert langsung (tanpa grup) ditolak", "23514", () => q("insert into public.transactions(tx_date,type,account_id,amount) values ('2026-12-12','transfer',$1,1000)", [A1]));
  await ins("expense", CATE, 1000); ok("pengeluaran sah diterima");
  const h = (await q("select id from public.habits limit 1"))[0].id;
  await q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2025-01-01')", [h]);
  await expectErr("check-in ganda (habit+tanggal) ditolak", "23505", () => q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2025-01-01')", [h]));
  await q("delete from public.habit_checkins where habit_id=$1 and checkin_date='2025-01-01'", [h]);
  await q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2025-01-01')", [h]); ok("batal check-in lalu check-in ulang diizinkan");
  await expectErr("hapus transaksi (hard delete) ditolak", "42501", () => q("delete from public.transactions"));
  await expectErr("hapus akun ditolak", "42501", () => q("delete from public.accounts"));
  await expectErr("ubah owner_id ditolak", "*", () => q("update public.accounts set owner_id = $1", [OTHER]));
  const before = (await q("select updated_at u from public.accounts where name='GoPay'"))[0].u;
  await new Promise((r) => setTimeout(r, 15));
  await q("update public.accounts set sort_order = 9 where name='GoPay'");
  const after = (await q("select updated_at u from public.accounts where name='GoPay'"))[0].u;
  eq("updated_at ikut berubah saat update", after > before, true);
  await expectErr("anggaran untuk kategori pemasukan ditolak", "23514", () => q("insert into public.budgets(period,category_id,amount) values ('2027-01-01',$1,1)", [CATX]));
  await expectErr("anggaran periode bukan tanggal 1 ditolak", "23514", () => q("insert into public.budgets(period,category_id,amount) values ('2027-01-15',$1,1)", [CATE]));
  await expectErr("anggaran ganda kategori+periode ditolak", "23505", () => q("insert into public.budgets(period,category_id,amount) values ('2026-12-01',$1,1)", [CATE]));
  // goal_task_links
  const g2 = (await q("select id from public.goals where name like 'Launch side%'"))[0].id;
  const g1 = (await q("select id from public.goals where name like 'Emergency fund%'"))[0].id;
  const m = (await q("select id from public.milestones where goal_id=$1 limit 1", [g2]))[0].id;
  await expectErr("milestone dari goal lain ditolak", "23503", () => q("insert into public.goal_task_links(goal_id,milestone_id,notion_page_id) values ($1,$2,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')", [g1, m]));
  await expectErr("notion_page_id tak valid ditolak", "23514", () => q("insert into public.goal_task_links(goal_id,notion_page_id) values ($1,'bukan-id')", [g1]));
  await q("insert into public.goal_task_links(goal_id,milestone_id,notion_page_id) values ($1,$2,'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')", [g2, m]); ok("tautan goal+milestone -> halaman Notion diterima");
  await expectErr("satu tugas Notion tak boleh ditautkan dua kali", "23505", () => q("insert into public.goal_task_links(goal_id,notion_page_id) values ($1,'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')", [g1]));
  eq("pencarian jurnal (FTS)", (await q("select count(*)::int n from public.journal_entries where search @@ plainto_tsquery('simple','proposal')"))[0].n >= 1, true);
});

console.log("== RLS ==");
await db.exec(`insert into auth.users(id,email) values ('${OTHER}','intruder@example.test')`);
await as("authenticated", OTHER, async () => {
  for (const t of ["accounts","transactions","habits","goals","journal_entries","bills","assets","goal_task_links","app_settings","health_logs"]) {
    eq(`pengguna lain melihat 0 baris di ${t}`, (await q(`select count(*)::int n from public.${t}`))[0].n, 0);
  }
  eq("pengguna lain: view saldo kosong", (await q("select count(*)::int n from public.v_account_balances"))[0].n, 0);
  await expectErr("pengguna lain tak bisa insert atas nama owner", "42501", () => q("insert into public.accounts(owner_id,name,type) values ($1,'Curang','bank')", [OWNER]));
  eq("pengguna lain tak bisa mengubah baris owner", (await q("update public.accounts set name='x' returning id")).length, 0);
  await expectErr("pengguna lain tak bisa transfer antar akun owner", "23503", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,100,'2026-12-12')", [A1, A2]));
});
await as("anon", null, async () => {
  await expectErr("anon tak bisa membaca transactions", "42501", () => q("select * from public.transactions"));
  await expectErr("anon tak bisa membaca view saldo", "42501", () => q("select * from public.v_account_balances"));
  await expectErr("anon tak bisa record_transfer", "42501", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,100,'2026-12-12')", [A1, A2]));
});
await as("authenticated", null, async () => eq("authenticated tanpa sub (auth.uid() null) melihat 0 baris", (await q("select count(*)::int n from public.accounts"))[0].n, 0));
await as("authenticated", OWNER, async () => eq("owner melihat datanya", (await q("select count(*)::int n from public.accounts"))[0].n, 5));

console.log("== Financial Health: kolom baru ==");
await as("authenticated", OWNER, async () => {
  const purp = (await q("select name, purpose from public.accounts order by name")).map((r) => `${r.name}=${r.purpose}`);
  eq("seed: tujuan akun", purp, ["BCA Main=spendable", "Cash Wallet=spendable", "Emergency Fund (Jago)=emergency", "GoPay=spendable", "Old Mandiri Account=other"]);
  const fl = (await q("select name, is_essential e, is_fixed f, is_debt d from public.categories where parent_id is null and kind='expense' order by sort_order"))
    .map((r) => `${r.name}:${+r.e}${+r.f}${+r.d}`);
  eq("seed: penanda kategori essential/fixed/debt", fl, ["Food & Drink:100", "Transport:100", "Bills:110", "Entertainment:000", "Shopping:000", "Health:100", "Debt & Installments:111"]);
  eq("seed: tagihan cicilan terhubung ke kategori utang",
    (await q("select c.name from public.bills b join public.categories c on c.id=b.category_id where b.name like 'Phone installment%'"))[0].name, "Debt & Installments");
  eq("seed: ambang Financial Health tersimpan di app_settings", (await q("select value->>'saveGood' v from public.app_settings where key='financeHealth'"))[0].v, "20");
  const ac = await q("insert into public.accounts(name,type) values ('Tes tanpa tujuan','bank') returning purpose");
  eq("akun baru tanpa tujuan eksplisit → default aman 'other'", ac[0].purpose, "other");
  const cf = await q("insert into public.categories(name,kind) values ('Tes kategori','expense') returning is_essential e, is_fixed f, is_debt d");
  eq("kategori baru → semua penanda false", [cf[0].e, cf[0].f, cf[0].d], [false, false, false]);
  await expectErr("tujuan akun di luar daftar ditolak", "23514", () => q("insert into public.accounts(name,type,purpose) values ('X','bank','investing')"));
  await q("update public.accounts set purpose='emergency' where name='Tes tanpa tujuan'");
  eq("tujuan akun dapat diubah pemilik", (await q("select purpose from public.accounts where name='Tes tanpa tujuan'"))[0].purpose, "emergency");
  await q("update public.categories set is_essential = true, is_fixed = true where name='Tes kategori'");
  eq("penanda kategori dapat diubah pemilik", (await q("select is_essential e, is_fixed f from public.categories where name='Tes kategori'"))[0], { e: true, f: true });
});
await as("authenticated", OTHER, async () => {
  eq("pengguna lain tidak melihat tujuan akun owner", (await q("select count(*)::int n from public.accounts where purpose <> 'other'"))[0].n, 0);
});

console.log("== Financial Health: migrasi 6 pada data yang sudah ada ==");
{
  const old = new PGlite();
  await old.exec(readFileSync(join(sdir, "tests/prelude_pglite.sql"), "utf8"));
  for (const m of migrations.filter((f) => !f.startsWith("20261212020000"))) await old.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
  await old.exec(`insert into auth.users(id,email) values ('${OWNER}','owner@example.test');
    insert into public.accounts(owner_id,name,type) values
      ('${OWNER}','Bank lama','bank'),('${OWNER}','Tunai lama','cash'),('${OWNER}','Dompet lama','ewallet'),('${OWNER}','Tabungan lama','savings'),('${OWNER}','Investasi lama','investment');
    insert into public.categories(owner_id,name,kind) values ('${OWNER}','Makan','expense');`);
  const mig6 = readFileSync(join(sdir, "migrations/20261212020000_financial_health_columns.sql"), "utf8");
  await old.exec(mig6);
  const rows = (await old.query("select name, purpose from public.accounts order by name")).rows;
  eq("backfill: bank/tunai/e-wallet → spendable; lainnya → other", rows.map((r) => `${r.name}=${r.purpose}`),
    ["Bank lama=spendable", "Dompet lama=spendable", "Investasi lama=other", "Tabungan lama=other", "Tunai lama=spendable"]);
  eq("kategori lama: semua penanda false", (await old.query("select is_essential e, is_fixed f, is_debt d from public.categories")).rows[0], { e: false, f: false, d: false });
  await old.exec("update public.accounts set purpose = 'other' where name = 'Bank lama'; update public.categories set is_debt = true");
  await old.exec(mig6);
  eq("menjalankan ulang migrasi 6 tidak menimpa pilihan pemilik",
    [(await old.query("select purpose from public.accounts where name='Bank lama'")).rows[0].purpose, (await old.query("select is_debt d from public.categories")).rows[0].d], ["other", true]);
  await old.close();
}

console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`);
process.exit(fail ? 1 : 0);
