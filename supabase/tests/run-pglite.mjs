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
  catch (e) { if (code === "*" || e.code === code || String(e.message).includes(code)) ok(name); else bad(name, `kode ${e.code}: ${e.message}`); }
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
  for (const m of migrations.filter((f) => f < "20261212020000")) await old.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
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


// ================= HARDENING (migrasi 7-9; audit DB-001, DB-003..DB-006, DB-009) =================
const own = (rows) => rows[0].id;
const A = {};   // data milik OWNER (pemanggil sah)
const B = {};   // data milik OTHER (calon target referensi lintas-owner)

console.log("== hardening: siapkan data dua owner ==");
await as("authenticated", OWNER, async () => {
  A.acc = own(await q("insert into public.accounts(name,type) values ('A akun hardening','bank') returning id"));
  A.acc2 = own(await q("insert into public.accounts(name,type) values ('A akun hardening 2','bank') returning id"));
  A.catE = own(await q("insert into public.categories(name,kind) values ('A exp hardening','expense') returning id"));
  A.catI = own(await q("insert into public.categories(name,kind) values ('A inc hardening','income') returning id"));
  A.bill = own(await q("insert into public.bills(name,amount,due_date,frequency) values ('A bill',1000,'2026-12-20','once') returning id"));
  A.debt = own(await q("insert into public.debts(name,principal) values ('A utang',5000) returning id"));
  A.sav = own(await q("insert into public.savings_goals(name,target_amount) values ('A tabungan',1000) returning id"));
  A.habit = own(await q("insert into public.habits(name) values ('A habit') returning id"));
  A.goal = own(await q("insert into public.goals(name,method) values ('A goal','milestone') returning id"));
  A.ms = own(await q("insert into public.milestones(goal_id,title) values ($1,'A ms') returning id", [A.goal]));
});
await as("authenticated", OTHER, async () => {
  B.acc = own(await q("insert into public.accounts(name,type) values ('B akun','bank') returning id"));
  B.catE = own(await q("insert into public.categories(name,kind) values ('B exp','expense') returning id"));
  B.bill = own(await q("insert into public.bills(name,amount,due_date,frequency) values ('B bill',1000,'2026-12-20','once') returning id"));
  B.debt = own(await q("insert into public.debts(name,principal) values ('B utang',5000) returning id"));
  B.sav = own(await q("insert into public.savings_goals(name,target_amount) values ('B tabungan',1000) returning id"));
  B.habit = own(await q("insert into public.habits(name) values ('B habit') returning id"));
  B.goal = own(await q("insert into public.goals(name,method) values ('B goal','milestone') returning id"));
  B.ms = own(await q("insert into public.milestones(goal_id,title) values ($1,'B ms') returning id", [B.goal]));
});
ok("data dua owner (A dan B) siap");

console.log("== DB-001: referensi lintas-owner ditolak (23503), referensi milik sendiri diterima ==");
await as("authenticated", OWNER, async () => {
  const txWith = (col, id) => q(`insert into public.transactions(tx_date,type,account_id,category_id,amount,${col}) values ('2026-12-12','expense',$1,$2,100,$3)`, [A.acc, A.catE, id]);
  await expectErr("X8 transactions.bill_id -> tagihan owner lain", "23503", () => txWith("bill_id", B.bill));
  await expectErr("X9 transactions.debt_id -> utang owner lain", "23503", () => txWith("debt_id", B.debt));
  await txWith("bill_id", A.bill); await txWith("debt_id", A.debt);
  ok("transactions -> bill/debt milik sendiri diterima (savings: lihat DB-002)");
  await expectErr("X1 habit_checkins.habit_id -> habit owner lain", "23503", () => q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2026-12-01')", [B.habit]));
  await q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2026-12-01')", [A.habit]); ok("habit_checkins -> habit sendiri diterima");
  await expectErr("X2 milestones.goal_id -> goal owner lain", "23503", () => q("insert into public.milestones(goal_id,title) values ($1,'x')", [B.goal]));
  await expectErr("X3 goal_logs.goal_id -> goal owner lain", "23503", () => q("insert into public.goal_logs(goal_id,log_date,text) values ($1,'2026-12-01','x')", [B.goal]));
  await q("insert into public.goal_logs(goal_id,log_date,text) values ($1,'2026-12-01','ok')", [A.goal]); ok("goal_logs -> goal sendiri diterima");
  await expectErr("X4 goal_task_links.goal_id -> goal owner lain", "23503", () => q("insert into public.goal_task_links(goal_id,notion_page_id) values ($1,'cccccccccccccccccccccccccccccccc')", [B.goal]));
  await expectErr("X4b goal_task_links goal+milestone owner lain", "23503", () => q("insert into public.goal_task_links(goal_id,milestone_id,notion_page_id) values ($1,$2,'dddddddddddddddddddddddddddddddd')", [B.goal, B.ms]));
  await expectErr("goal_task_links goal sendiri + milestone owner lain", "23503", () => q("insert into public.goal_task_links(goal_id,milestone_id,notion_page_id) values ($1,$2,'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')", [A.goal, B.ms]));
  await q("insert into public.goal_task_links(goal_id,milestone_id,notion_page_id) values ($1,$2,'ffffffffffffffffffffffffffffffff')", [A.goal, A.ms]); ok("goal_task_links sendiri diterima");
  await expectErr("X5 goals.linked_account_id -> akun owner lain (insert)", "23503", () => q("insert into public.goals(name,method,linked_account_id) values ('x','milestone',$1)", [B.acc]));
  await expectErr("X5b goals.linked_account_id -> akun owner lain (update)", "23503", () => q("update public.goals set linked_account_id=$1 where id=$2", [B.acc, A.goal]));
  await q("update public.goals set linked_account_id=$1 where id=$2", [A.acc, A.goal]); ok("goals.linked_account_id -> akun sendiri diterima");
  await expectErr("X6 savings_goals.account_id -> akun owner lain", "23503", () => q("insert into public.savings_goals(name,target_amount,account_id) values ('x',1,$1)", [B.acc]));
  await q("insert into public.savings_goals(name,target_amount,account_id) values ('ok',1,$1)", [A.acc]); ok("savings_goals.account_id -> akun sendiri diterima");
  await expectErr("X7 bills.category_id -> kategori owner lain (trigger bills_validate; FK komposit sebagai lapis kedua)", "23514", () => q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('x',1,'2026-12-01','once',$1)", [B.catE]));
  await expectErr("bills.category_id berjenis income ditolak", "23514", () => q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('x',1,'2026-12-01','once',$1)", [A.catI]));
  await expectErr("bills update ke kategori income ditolak", "23514", () => q("update public.bills set category_id=$1 where id=$2", [A.catI, A.bill]));
  await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('ok',1,'2026-12-01','once',$1)", [A.catE]); ok("bills -> kategori expense sendiri diterima");
});
await as("authenticated", OTHER, async () => {
  await expectErr("simetris: B menunjuk akun milik A", "23503", () => q("insert into public.savings_goals(name,target_amount,account_id) values ('x',1,$1)", [A.acc]));
  await q("insert into public.savings_goals(name,target_amount,account_id) values ('B ok',1,$1)", [B.acc]); ok("B menunjuk akun B sendiri diterima");
});
{
  // Lapis kedua: FK komposit menolak sendiri walau trigger bills_validate dimatikan (superuser, hanya di uji).
  await db.exec("alter table public.bills disable trigger bills_validate_trg");
  await expectErr("bills.category_id owner lain ditolak FK komposit (trigger dimatikan)", "23503",
    () => db.query("insert into public.bills(owner_id,name,amount,due_date,frequency,category_id) values ($1,'x',1,'2026-12-01','once',$2)", [OWNER, B.catE]));
  await db.exec("alter table public.bills enable trigger bills_validate_trg");
}
{
  const cons = await q(`select conname, convalidated from pg_constraint where contype='f' and conname like '%\\_owner\\_fk'`);
  eq("10 FK komposit terpasang", cons.length, 10);
  eq("semua FK komposit tervalidasi pada data bersih", cons.filter((c) => !c.convalidated).length, 0);
}

console.log("== DB-001: migrasi 7 pada data lama yang melanggar (tidak menggagalkan, tidak mengubah data) ==");
{
  const old = new PGlite();
  const pre = migrations.filter((f) => f < "20261212030000");
  await old.exec(readFileSync(join(sdir, "tests/prelude_pglite.sql"), "utf8"));
  for (const m of pre) await old.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
  await old.exec(`insert into auth.users(id,email) values ('${OWNER}','a@example.test'),('${OTHER}','b@example.test');
    insert into public.habits(id,owner_id,name) values ('aaaaaaaa-0000-0000-0000-000000000001','${OTHER}','habit B');
    insert into public.habit_checkins(owner_id,habit_id,checkin_date) values ('${OWNER}','aaaaaaaa-0000-0000-0000-000000000001','2026-01-01');
    insert into public.habits(id,owner_id,name) values ('aaaaaaaa-0000-0000-0000-000000000002','${OWNER}','habit A');
    insert into public.habit_checkins(owner_id,habit_id,checkin_date) values ('${OWNER}','aaaaaaaa-0000-0000-0000-000000000002','2026-01-01');`);
  const snap = async () => (await old.query("select md5(string_agg(x::text, ',' order by x::text)) h from public.habit_checkins x")).rows[0].h;
  const before = await snap();
  const mig7 = readFileSync(join(sdir, "migrations/20261212030000_cross_owner_integrity.sql"), "utf8");
  try { await old.exec(mig7); ok("migrasi 7 tidak gagal walau data lama melanggar"); } catch (e) { bad("migrasi 7 pada data lama", e.message); }
  eq("data lama tidak diubah/dihapus", await snap(), before);
  const nv = (await old.query("select conname from pg_constraint where contype='f' and not convalidated order by 1")).rows.map((r) => r.conname);
  eq("hanya constraint yang dilanggar tetap NOT VALID", nv, ["habit_checkins_habit_owner_fk"]);
  try { await old.exec(`insert into public.habit_checkins(owner_id,habit_id,checkin_date) values ('${OWNER}','aaaaaaaa-0000-0000-0000-000000000001','2026-02-01')`); bad("tulis baru melanggar ditolak walau NOT VALID", "tidak error"); }
  catch (e) { eq("tulis baru yang melanggar tetap ditolak walau NOT VALID", e.code, "23503"); }
  await old.exec("delete from public.habit_checkins where habit_id='aaaaaaaa-0000-0000-0000-000000000001'");
  await old.exec(mig7);
  eq("setelah data diperbaiki, jalankan ulang -> tervalidasi", (await old.query("select count(*)::int n from pg_constraint where contype='f' and not convalidated and connamespace='public'::regnamespace")).rows[0].n, 0);
  await old.close();
}

console.log("== DB-003: kedalaman & jenis kategori ==");
await as("authenticated", OWNER, async () => {
  const P = own(await q("insert into public.categories(name,kind) values ('H induk','expense') returning id"));
  const C = own(await q("insert into public.categories(name,kind,parent_id) values ('H anak','expense',$1) returning id", [P]));
  const Q = own(await q("insert into public.categories(name,kind) values ('H akar lain','expense') returning id"));
  await expectErr("F3 induk yang punya anak tak boleh dijadikan subkategori (3 tingkat)", "23514", () => q("update public.categories set parent_id=$1 where id=$2", [Q, P]));
  await expectErr("F4 ubah jenis induk saat anak berjenis lain ditolak", "23514", () => q("update public.categories set kind='income' where id=$1", [P]));
  await q("update public.categories set parent_id=$1 where id=$2", [Q, C]); ok("memindahkan anak ke induk lain (satu tingkat, sejenis) diterima");
  await q("update public.categories set kind='income' where id=$1", [P]); ok("ubah jenis induk tanpa anak diterima");
  await expectErr("subkategori dari subkategori ditolak (insert)", "23514", () => q("insert into public.categories(name,kind,parent_id) values ('H cucu','expense',$1)", [C]));
});

console.log("== DB-004: transaksi ke akun/kategori terarsip ==");
await as("authenticated", OWNER, async () => {
  const T = own(await q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12','expense',$1,$2,100) returning id", [A.acc, A.catE]));
  const arc = own(await q("insert into public.accounts(name,type,archived_at) values ('A akun arsip','bank',now()) returning id"));
  await expectErr("F5 update transaksi ke akun terarsip ditolak", "23514", () => q("update public.transactions set account_id=$1 where id=$2", [arc, T]));
  await q("update public.transactions set account_id=$1 where id=$2", [A.acc2, T]); ok("update transaksi ke akun aktif diterima");
  const cArc = own(await q("insert into public.categories(name,kind,archived_at) values ('A kat arsip','expense',now()) returning id"));
  await expectErr("insert transaksi dengan kategori terarsip ditolak", "23514", () => q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12','expense',$1,$2,1)", [A.acc, cArc]));
  await expectErr("update transaksi ke kategori terarsip ditolak", "23514", () => q("update public.transactions set category_id=$1 where id=$2", [cArc, T]));
  // transaksi lama di akun yang kemudian diarsipkan tetap bisa diarsipkan/diedit catatannya
  await q("update public.accounts set archived_at=now() where id=$1", [A.acc2]);
  await q("update public.transactions set note='tetap bisa diedit' where id=$1", [T]); ok("transaksi lama di akun terarsip tetap bisa diedit (kolom lain)");
  await q("update public.transactions set archived_at=now() where id=$1", [T]); ok("transaksi lama di akun terarsip tetap bisa diarsipkan");
});

console.log("== transfer: atomik, duplikat, replay setelah arsip (DB-005) ==");
await as("authenticated", OWNER, async () => {
  const op = "44444444-4444-4444-4444-444444444444";
  await expectErr("transfer ke akun tak ada -> error", "*", () => q("select public.record_transfer($1,$2,gen_random_uuid(),100,'2026-12-12')", [op, A.acc]));
  eq("transfer gagal tidak meninggalkan baris separuh (atomik)", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1", [op]))[0].n, 0);
  await expectErr("transfer ke akun owner lain ditolak (tidak ada baris)", "23503", () => q("select public.record_transfer($1,$2,$3,100,'2026-12-12')", [op, A.acc, B.acc]));
  eq("... dan tidak ada baris tertinggal", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1", [op]))[0].n, 0);
});
await as("authenticated", OWNER, async () => {
  const C2 = own(await q("insert into public.accounts(name,type) values ('A akun transfer','bank') returning id"));
  const op = "55555555-5555-5555-5555-555555555555";
  await q("select public.record_transfer($1,$2,$3,700,'2026-12-12','x')", [op, A.acc, C2]);
  await q("select public.record_transfer($1,$2,$3,700,'2026-12-12','x')", [op, A.acc, C2]);
  eq("duplikat transfer (kunci sama) -> tetap 2 baris", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1", [op]))[0].n, 2);
  await q("select public.archive_transfer($1)", [op]);
  await expectErr("DB-005 F6 replay record_transfer setelah diarsipkan -> error 55000", "55000", () => q("select public.record_transfer($1,$2,$3,700,'2026-12-12','x')", [op, A.acc, C2]));
  eq("... tidak membuat transfer aktif baru", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1 and archived_at is null", [op]))[0].n, 0);
  await expectErr("F7 archive_transfer kedua kali -> P0002", "P0002", () => q("select public.archive_transfer($1)", [op]));
  await q("select public.record_transfer(gen_random_uuid(),$1,$2,700,'2026-12-12','x')", [A.acc, C2]); ok("transfer baru dengan kunci baru tetap diterima");
  // pasangan langsung via INSERT (mem-bypass RPC) harus tetap utuh saat commit
  const grp = "66666666-6666-6666-6666-666666666666";
  const tryPair = async (sql) => { let code = null; try { await db.exec(`begin; ${sql}; commit;`); } catch (e) { code = e.code; } await db.exec("rollback").catch(() => {}); return code; };
  eq("satu sisi transfer saja ditolak saat commit", await tryPair(`insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction) values ('2026-12-12','transfer','${A.acc}',5,'${grp}','out')`), "23514");
  eq("dua sisi dengan nominal berbeda ditolak", await tryPair(`insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction) values ('2026-12-12','transfer','${A.acc}',5,'${grp}','out'),('2026-12-12','transfer','${C2}',6,'${grp}','in')`), "23514");
  eq("dua sisi pada akun yang sama ditolak", await tryPair(`insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction) values ('2026-12-12','transfer','${A.acc}',5,'${grp}','out'),('2026-12-12','transfer','${A.acc}',5,'${grp}','in')`), "23514");
  eq("dua sisi 'out' pada grup sama ditolak (unique)", await tryPair(`insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction) values ('2026-12-12','transfer','${A.acc}',5,'${grp}','out'),('2026-12-12','transfer','${C2}',5,'${grp}','out')`), "23505");
});

console.log("== DB-002 (K2): progres utang = expense; tabungan = sisi masuk transfer ke akun tertaut ==");
{
  const prog = async (v, col, id, val) => (await q(`select ${val}::text x from public.${v} where ${col}=$1`, [id]))[0].x;
  await as("authenticated", OWNER, async () => {
    const savAcc = own(await q("insert into public.accounts(name,type) values ('A akun tabungan','savings') returning id"));
    const otherAcc = own(await q("insert into public.accounts(name,type) values ('A akun bukan tabungan','bank') returning id"));
    const sg = own(await q("insert into public.savings_goals(name,target_amount,account_id) values ('A tabungan tertaut',1000,$1) returning id", [savAcc]));
    const ins = (type, extra, vals) => q(`insert into public.transactions(tx_date,type,account_id,category_id,amount,${extra}) values ('2026-12-12',$1,$2,$3,100,$4)`, [type, A.acc, type === "income" ? A.catI : A.catE, vals]);
    // utang
    const d = own(await q("insert into public.debts(name,principal) values ('A utang K2',5000) returning id"));
    await ins("expense", "debt_id", d);
    eq("utang: expense ber-debt_id dihitung paid=100", await prog("v_debt_progress", "debt_id", d, "paid"), "100");
    await expectErr("utang: income ber-debt_id ditolak", "23514", () => ins("income", "debt_id", d));
    await expectErr("utang: transfer ber-debt_id ditolak", "23514", () => q("insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction,debt_id) values ('2026-12-12','transfer',$1,5,gen_random_uuid(),'in',$2)", [A.acc, d]));
    await expectErr("utang: debt_id milik owner lain ditolak", "23503", () => ins("expense", "debt_id", B.debt));
    await q("update public.transactions set archived_at=now() where debt_id=$1", [d]);
    eq("utang: expense terarsip tidak dihitung", await prog("v_debt_progress", "debt_id", d, "paid"), "0");
    eq("utang: remaining = principal - paid", await prog("v_debt_progress", "debt_id", d, "remaining"), "5000");
    // tabungan
    const op = "88888888-8888-8888-8888-888888888888";
    await q("select public.record_transfer($1,$2,$3,100,'2026-12-12','setor',$4)", [op, A.acc, savAcc, sg]);
    eq("tabungan: transfer 100 -> saved 100 (bukan 200)", await prog("v_savings_progress", "savings_goal_id", sg, "saved"), "100");
    await q("select public.record_transfer($1,$2,$3,100,'2026-12-12','setor',$4)", [op, A.acc, savAcc, sg]);
    eq("tabungan: replay idempoten -> tetap 100", await prog("v_savings_progress", "savings_goal_id", sg, "saved"), "100");
    await expectErr("tabungan: replay dengan target berbeda -> 23505", "23505", () => q("select public.record_transfer($1,$2,$3,100,'2026-12-12','setor',null)", [op, A.acc, savAcc]));
    await expectErr("tabungan: transfer ke akun yang tidak tertaut ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,100,'2026-12-12','x',$3)", [A.acc, otherAcc, sg]));
    await expectErr("tabungan: target milik owner lain ditolak", "23503", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,100,'2026-12-12','x',$3)", [A.acc, savAcc, B.sav]));
    await expectErr("tabungan: expense ber-savings_goal_id ditolak", "23514", () => ins("expense", "savings_goal_id", sg));
    await expectErr("tabungan: income ber-savings_goal_id ditolak", "23514", () => ins("income", "savings_goal_id", sg));
    await expectErr("tabungan: sisi KELUAR ber-savings_goal_id ditolak", "23514", () => q("insert into public.transactions(tx_date,type,account_id,amount,transfer_group_id,transfer_direction,savings_goal_id) values ('2026-12-12','transfer',$1,5,gen_random_uuid(),'out',$2)", [A.acc, sg]));
    await q("select public.record_transfer(gen_random_uuid(),$1,$2,50,'2026-12-12','tanpa target')", [A.acc, savAcc]);
    eq("tabungan: transfer ke akun tabungan tanpa savings_goal_id tidak dihitung", await prog("v_savings_progress", "savings_goal_id", sg, "saved"), "100");
    await q("select public.record_transfer(gen_random_uuid(),$1,$2,40,'2026-12-12','setor 2',$3)", [A.acc, savAcc, sg]);
    eq("tabungan: dua setoran 100 + 40 = 140", await prog("v_savings_progress", "savings_goal_id", sg, "saved"), "140");
    await q("select public.archive_transfer($1)", [op]);
    eq("tabungan: setelah arsip setoran pertama -> 40", await prog("v_savings_progress", "savings_goal_id", sg, "saved"), "40");
  });
  // FK komposit sebagai lapis kedua (semua trigger user dimatikan sementara oleh superuser, hanya di uji)
  await db.exec("alter table public.transactions disable trigger user");
  await expectErr("savings_goal_id owner lain ditolak FK komposit (trigger dimatikan)", "23503", () => db.query(
    "insert into public.transactions(owner_id,tx_date,type,account_id,amount,transfer_group_id,transfer_direction,savings_goal_id) values ($1,'2026-12-12','transfer',$2,5,gen_random_uuid(),'in',$3)", [OWNER, A.acc, B.sav]));
  await db.exec("alter table public.transactions enable trigger user");
  // data lama yang melanggar
  const old = new PGlite();
  await old.exec(readFileSync(join(sdir, "tests/prelude_pglite.sql"), "utf8"));
  for (const m of migrations.filter((f) => f < "20261212030300")) await old.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
  await old.exec(`insert into auth.users(id,email) values ('${OWNER}','a@example.test');
    insert into public.accounts(id,owner_id,name,type) values ('cccccccc-0000-0000-0000-000000000001','${OWNER}','a','bank');
    insert into public.categories(id,owner_id,name,kind) values ('cccccccc-0000-0000-0000-000000000002','${OWNER}','gaji','income');
    insert into public.debts(id,owner_id,name,principal) values ('cccccccc-0000-0000-0000-000000000003','${OWNER}','u',1000);
    insert into public.transactions(owner_id,tx_date,type,account_id,category_id,amount,debt_id) values ('${OWNER}','2026-01-01','income','cccccccc-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000002',700,'cccccccc-0000-0000-0000-000000000003');`);
  const mig10 = readFileSync(join(sdir, "migrations/20261212030300_debt_savings_progress.sql"), "utf8");
  try { await old.exec(mig10); ok("migrasi 10 tidak gagal walau data lama melanggar"); } catch (e) { bad("migrasi 10 pada data lama", e.message); }
  eq("data lama utuh (1 transaksi income ber-debt_id)", (await old.query("select count(*)::int n from public.transactions")).rows[0].n, 1);
  eq("constraint tx_debt_only_expense tetap NOT VALID", (await old.query("select convalidated c from pg_constraint where conname='tx_debt_only_expense'")).rows[0].c, false);
  eq("view utang mengabaikan income lama secara eksplisit (paid=0)", (await old.query("select paid::text p from public.v_debt_progress")).rows[0].p, "0");
  await old.close();
}

console.log("== RLS: isolasi baca/tulis di SEMUA tabel + owner_id tak bisa diubah ==");
const ALL = ["accounts","categories","bills","debts","savings_goals","transactions","budgets","habits","habit_checkins","goals","milestones","goal_logs","goal_task_links","journal_entries","assets","health_logs","agenda_items","app_settings","backup_runs"];
await db.exec(`insert into public.backup_runs(owner_id,kind,status) values ('${OWNER}','manual','ok')`);   // sebagai superuser (meniru job backup)
await as("authenticated", OWNER, async () => {
  for (const t of ALL) {
    const n = (await q(`select count(*)::int n from public.${t}`))[0].n;
    if (n === 0) { bad(`owner punya data di ${t} (untuk uji owner_id)`, "tabel kosong"); continue; }
    await expectErr(`ubah owner_id di ${t} ditolak`, "*", () => q(`update public.${t} set owner_id = $1`, [OTHER]));
  }
});
await as("authenticated", OTHER, async () => {
  for (const t of ALL) {
    eq(`B tak melihat baris milik A di ${t}`, (await q(`select count(*)::int n from public.${t} where owner_id = $1`, [OWNER]))[0].n, 0);
    if (t === "backup_runs") continue;
    eq(`B tak bisa mengubah baris A di ${t}`, (await q(`update public.${t} set owner_id = owner_id where owner_id = $1 returning 1 x`, [OWNER])).length, 0);
  }
});
await as("anon", null, async () => {
  for (const t of ALL) await expectErr(`anon tak bisa SELECT ${t}`, "42501", () => q(`select 1 from public.${t} limit 1`));
  for (const v of ["v_account_balances","v_monthly_cashflow","v_budget_realization","v_debt_progress","v_savings_progress"])
    await expectErr(`anon tak bisa SELECT ${v}`, "42501", () => q(`select 1 from public.${v} limit 1`));
  await expectErr("anon tak bisa INSERT accounts", "42501", () => q("insert into public.accounts(owner_id,name,type) values ($1,'x','bank')", [OWNER]));
  await expectErr("anon tak bisa archive_transfer", "42501", () => q("select public.archive_transfer(gen_random_uuid())"));
  await expectErr("anon tak bisa jakarta_today (DB-009)", "42501", () => q("select public.jakarta_today()"));
  await expectErr("anon tak bisa memanggil fungsi trigger langsung", "42501", () => q("select public.tx_validate()"));
});

console.log("== profiles: nama pemilik dari database (RLS owner-only, tanpa delete, owner_id terkunci) ==");
{
  const pm = readFileSync(join(sdir, "migrations/20261214000000_profiles.sql"), "utf8");
  eq("profiles: RLS aktif", (await q("select relrowsecurity r from pg_class where oid = 'public.profiles'::regclass"))[0].r, true);
  // Seed saat migrasi pertama berjalan (belum ada pengguna) tidak membuat baris; jalankan ulang sekarang pengguna ada.
  await db.exec(pm);
  eq("profiles: seed idempoten -> satu baris untuk pemilik tertua", await q("select owner_id, display_name from public.profiles"), [{ owner_id: OWNER, display_name: "Salman Faishal" }]);
  await db.exec(pm);
  eq("profiles: dijalankan ulang tidak menggandakan/menimpa", (await q("select count(*)::int n from public.profiles"))[0].n, 1);
  await as("authenticated", OWNER, async () => {
    eq("pemilik membaca profilnya", (await q("select display_name from public.profiles"))[0].display_name, "Salman Faishal");
    await q("update public.profiles set display_name = 'Salman F.' where owner_id = $1", [OWNER]);
    eq("pemilik mengubah display_name", (await q("select display_name from public.profiles"))[0].display_name, "Salman F.");
    await q("update public.profiles set display_name = 'Salman Faishal' where owner_id = $1", [OWNER]);
    await expectErr("display_name kosong ditolak", "23514", () => q("update public.profiles set display_name = '   '"));
    await expectErr("display_name > 80 karakter ditolak", "23514", () => q("update public.profiles set display_name = $1", ["x".repeat(81)]));
    await expectErr("ubah owner_id ditolak", "*", () => q("update public.profiles set owner_id = $1", [OTHER]));
    await expectErr("pemilik tak bisa DELETE profil", "42501", () => q("delete from public.profiles"));
    await expectErr("tak bisa INSERT profil untuk owner lain (RLS)", "42501", () => q("insert into public.profiles(owner_id, display_name) values ($1, 'x')", [OTHER]));
  });
  await as("authenticated", OTHER, async () => {
    eq("owner lain tak membaca profil pemilik", (await q("select count(*)::int n from public.profiles"))[0].n, 0);
    eq("owner lain tak bisa mengubah profil pemilik", (await q("update public.profiles set display_name = 'Hacked' where owner_id = $1 returning 1 x", [OWNER])).length, 0);
    await q("insert into public.profiles(owner_id, display_name) values ($1, 'Intruder')", [OTHER]);
    eq("owner lain hanya melihat profilnya sendiri", (await q("select display_name from public.profiles"))[0].display_name, "Intruder");
    await expectErr("owner_id default auth.uid() tak bisa disalahgunakan (duplikat)", "23505", () => q("insert into public.profiles(display_name) values ('dua')"));
  });
  eq("nama pemilik tidak berubah oleh owner lain", (await q("select display_name from public.profiles where owner_id = $1", [OWNER]))[0].display_name, "Salman Faishal");
  await as("anon", null, async () => {
    await expectErr("anon tak bisa SELECT profiles", "42501", () => q("select 1 from public.profiles"));
    await expectErr("anon tak bisa INSERT profiles", "42501", () => q("insert into public.profiles(owner_id, display_name) values ($1,'x')", [OWNER]));
    await expectErr("anon tak bisa UPDATE profiles", "42501", () => q("update public.profiles set display_name = 'x'"));
  });
  eq("profiles: authenticated tanpa hak delete", (await q("select has_table_privilege('authenticated','public.profiles','delete') d")).map((r) => r.d), [false]);
  eq("profiles: anon tanpa hak apa pun", (await q("select has_table_privilege('anon','public.profiles','select') s, has_table_privilege('anon','public.profiles','insert') i")), [{ s: false, i: false }]);
}

console.log("== DB-006: backup_runs tidak bisa ditulis klien ==");
await as("authenticated", OWNER, async () => {
  await expectErr("authenticated INSERT backup_runs ditolak", "42501", () => q("insert into public.backup_runs(owner_id,kind,status) values ($1,'manual','ok')", [OWNER]));
  await expectErr("authenticated UPDATE backup_runs ditolak", "42501", () => q("update public.backup_runs set status='ok'"));
  await expectErr("authenticated DELETE backup_runs ditolak", "42501", () => q("delete from public.backup_runs"));
  eq("authenticated tetap bisa MEMBACA backup_runs miliknya", (await q("select count(*)::int n from public.backup_runs"))[0].n, 1);
});
await as("service_role", null, async () => {
  await q("insert into public.backup_runs(owner_id,kind,status) values ($1,'weekly','ok')", [OWNER]);
  ok("service_role (job backup) tetap bisa menulis backup_runs");
});

console.log("== izin EXECUTE fungsi/RPC (DB-009) ==");
{
  const fns = await q(`select p.oid, p.proname n, p.prosecdef def, p.proconfig cfg,
      has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth,
      has_function_privilege('supabase_auth_admin', p.oid, 'execute') authadm,
      exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') pub
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'`);
  const byName = Object.fromEntries(fns.map((f) => [f.n, f]));
  eq("tidak ada fungsi public yang dapat di-EXECUTE oleh PUBLIC", fns.filter((f) => f.pub).map((f) => f.n), []);
  eq("fungsi yang boleh anon = keepalive + capture_transaction (token-gated, migrasi 11)", fns.filter((f) => f.anon).map((f) => f.n).sort(), ["capture_transaction", "keepalive"]);
  eq("RPC untuk authenticated", fns.filter((f) => f.auth).map((f) => f.n).sort(), ["archive_transfer","jakarta_today","keepalive","record_transfer"]);
  eq("hook hanya untuk supabase_auth_admin", [byName.hook_before_user_created.anon, byName.hook_before_user_created.auth, byName.hook_before_user_created.authadm], [false, false, true]);
  eq("SECURITY DEFINER hanya keepalive + capture_transaction", fns.filter((f) => f.def).map((f) => f.n).sort(), ["capture_transaction", "keepalive"]);
  eq("authenticated TIDAK bisa capture_transaction", byName.capture_transaction.auth, false);
  eq("semua fungsi memakai search_path kosong", fns.filter((f) => !(f.cfg ?? []).some((c) => c.startsWith("search_path="))).map((f) => f.n), []);
}
await as("authenticated", OWNER, async () => {
  await expectErr("authenticated tak bisa memanggil fungsi trigger sebagai RPC", "42501", () => q("select public.forbid_owner_change()"));
  await q("insert into public.accounts(name,type) values ('A tes default jakarta_today','cash')"); ok("insert accounts (default jakarta_today + trigger) tetap jalan untuk authenticated");
});

console.log("== idempotensi migrasi 7-9: data & pilihan pemilik tidak berubah ==");
{
  const snapAll = async () => {
    const out = {};
    for (const t of [...ALL, "owner_allowlist"]) out[t] = (await q(`select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from public.${t} x`))[0].h;
    return out;
  };
  const shape = async () => ({
    constraints: (await q("select count(*)::int n from pg_constraint where connamespace='public'::regnamespace"))[0].n,
    policies: (await q("select count(*)::int n from pg_policies where schemaname='public'"))[0].n,
    triggers: (await q("select count(*)::int n from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace='public'::regnamespace and not t.tgisinternal"))[0].n,
    backupPol: (await q("select string_agg(policyname||':'||cmd, ',' order by policyname) s from pg_policies where tablename='backup_runs'"))[0].s,
  });
  const beforeData = await snapAll(), beforeShape = await shape();
  for (const m of migrations) await db.exec(readFileSync(join(sdir, "migrations", m), "utf8"));
  eq("seluruh migrasi dijalankan lagi: data tidak berubah", await snapAll(), beforeData);
  eq("... jumlah constraint/policy/trigger tidak bertambah", await shape(), beforeShape);
  await as("authenticated", OWNER, async () => {
    await expectErr("... backup_runs tetap tidak bisa ditulis klien setelah re-run", "42501", () => q("insert into public.backup_runs(owner_id,kind,status) values ($1,'manual','ok')", [OWNER]));
  });
}

console.log("== Slice 2: pola tulis adapter (Habits, Goals, Journal, Health, Assets) ==");
await as("authenticated", OWNER, async () => {
  const K1 = "aaaaaaaa-1111-4111-8111-000000000001", K2 = "aaaaaaaa-1111-4111-8111-000000000002";
  const hb = (await q("insert into public.habits(name,target,days,kind) values ($1,$2,$3::smallint[],$4) returning id,days,kind", ["Run", "30 min", "{1,3,5}", "build"]))[0];
  eq("habit: days smallint[] dan kind build tersimpan", [hb.days, hb.kind], [[1, 3, 5], "build"]);
  await expectErr("habit: hari di luar 0-6 ditolak", "23514", () => q("insert into public.habits(name,days) values ('x','{7}')"));
  await expectErr("habit: jenis di luar build/reduce ditolak", "23514", () => q("insert into public.habits(name,kind) values ('x','bangun')"));
  await q("insert into public.habit_checkins(habit_id,checkin_date,note,checked_at) values ($1,'2026-12-12','ok','2026-12-12T09:41:00+07:00')", [hb.id]);
  eq("check-in: waktu Jakarta tersimpan sebagai timestamptz", (await q("select to_char(checked_at at time zone 'Asia/Jakarta','HH24:MI') t from public.habit_checkins where habit_id=$1 and checkin_date='2026-12-12'", [hb.id]))[0].t, "09:41");
  await expectErr("check-in ganda -> 23505 (adapter membaca baris yang ada)", "23505", () => q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2026-12-12')", [hb.id]));
  await q("update public.habits set archived_at = now() where id = $1", [hb.id]); ok("habit: diarsipkan (update) diizinkan");
  await expectErr("habit: DELETE keras ditolak (arsip saja)", "42501", () => q("delete from public.habits where id = $1", [hb.id]));

  await q("insert into public.journal_entries(id,entry_date,title,body,mood,tags) values ($1,'2026-12-12','t','isi proposal',3,$2::text[])", [K1, "{work,win}"]);
  await expectErr("jurnal: id kunci idempotensi yang sama -> 23505 (adapter memutar ulang)", "23505", () => q("insert into public.journal_entries(id,entry_date,title,body) values ($1,'2026-12-12','t','isi')", [K1]));
  await expectErr("jurnal: isi kosong ditolak", "23514", () => q("insert into public.journal_entries(entry_date,body) values ('2026-12-12','  ')"));
  await expectErr("jurnal: mood di luar 0-5 ditolak", "23514", () => q("insert into public.journal_entries(entry_date,body,mood) values ('2026-12-12','x',6)"));
  eq("jurnal: tag text[] kembali sebagai array", (await q("select tags from public.journal_entries where id=$1", [K1]))[0].tags, ["work", "win"]);
  await q("update public.journal_entries set archived_at = now() where id = $1", [K1]); ok("jurnal: diarsipkan (update) diizinkan");
  await expectErr("jurnal: DELETE keras ditolak", "42501", () => q("delete from public.journal_entries where id = $1", [K1]));

  await expectErr("goal nilai tanpa target ditolak", "23514", () => q("insert into public.goals(name,method) values ('g','value')"));
  const g = (await q("insert into public.goals(id,name,method,status,target_value,current_value,unit,due_date) values ($1,'Run','value','active',100,10.5,'km',null) returning target_value,current_value", [K2]))[0];
  eq("goal: numeric(18,2) kembali sebagai teks angka (adapter memakai Number)", [Number(g.target_value), Number(g.current_value)], [100, 10.5]);
  const gm = (await q("insert into public.milestones(goal_id,title,sort_order) values ($1,'Langkah',0) returning id", [K2]))[0].id;
  await q("update public.milestones set done_at='2026-12-13T12:00:00+07:00' where id=$1", [gm]);
  eq("milestone: tanggal selesai Jakarta", (await q("select to_char(done_at at time zone 'Asia/Jakarta','YYYY-MM-DD') d from public.milestones where id=$1", [gm]))[0].d, "2026-12-13");
  await q("update public.milestones set archived_at=now() where id=$1", [gm]); ok("milestone: arsip (update) diizinkan");
  await expectErr("milestone: DELETE keras ditolak", "42501", () => q("delete from public.milestones where id = $1", [gm]));
  await expectErr("riwayat goal: DELETE keras ditolak", "42501", () => q("delete from public.goal_logs"));
  await expectErr("goal: DELETE keras ditolak", "42501", () => q("delete from public.goals where id = $1", [K2]));

  await q("insert into public.health_logs(kind,log_date,value,unit,label) values ('water','2026-12-13',0.25,'L','')");
  await q("update public.health_logs set value=0.5 where kind='water' and log_date='2026-12-13' and archived_at is null");
  eq("kesehatan: air hari ini satu baris diperbarui", (await q("select count(*)::int n, max(value) v from public.health_logs where kind='water' and log_date='2026-12-13'"))[0], { n: 1, v: "0.50" });
  await expectErr("kesehatan: jenis tak dikenal ditolak", "23514", () => q("insert into public.health_logs(kind,log_date,value) values ('mood','2026-12-13',1)"));
  await expectErr("kesehatan: nilai negatif ditolak", "23514", () => q("insert into public.health_logs(kind,log_date,value) values ('weight','2026-12-13',-1)"));
  await expectErr("kesehatan: DELETE keras ditolak", "42501", () => q("delete from public.health_logs"));

  await q("insert into public.assets(name,bought_on,price,warranty_until,next_service_date,estimated_value) values ('Laptop',null,15000000,null,null,null)"); ok("aset: tanggal/nominal kosong (NULL) diterima");
  await expectErr("aset: harga negatif ditolak", "23514", () => q("insert into public.assets(name,price) values ('x',-1)"));
  await expectErr("aset: DELETE keras ditolak", "42501", () => q("delete from public.assets"));
});

console.log("== migrasi 11: catat cepat dari HP (capture_transaction) ==");
{
  const TOK = "Tok" + "abcdefghijklmnopqrstuvwxyz0123456789ABCD";   // >= 32 karakter
  const TOK2 = "Two" + "zyxwvutsrqponmlkjihgfedcba9876543210DCBA";
  const sha = (t) => `encode(sha256(convert_to('${t}','UTF8')),'hex')`;
  await db.exec(`insert into public.capture_tokens(owner_id,label,token_hash) values ('${OWNER}','iphone',${sha(TOK)}),('${OWNER}','rate',${sha(TOK2)})`);
  const acc = (await q("select id, name from public.accounts where owner_id=$1 and archived_at is null order by created_at limit 1", [OWNER]))[0];
  const exp = (await q("select name from public.categories where owner_id=$1 and kind='expense' and parent_id is null and archived_at is null order by created_at limit 1", [OWNER]))[0].name;
  await db.exec(`insert into public.categories(owner_id,name,kind) values ('${OWNER}','Uncategorized','expense'),('${OWNER}','Other','income') on conflict do nothing`);
  await db.exec(`insert into public.accounts(owner_id,name,type) values ('${OTHER}','Rekening Orang Lain','bank') on conflict do nothing`);
  const cap = (tok, op, kind, amt, a = acc.name, c = exp, note = "kopi", date = null) =>
    q("select public.capture_transaction(p_token => $1, p_op_id => $2::uuid, p_kind => $3, p_amount => $4::bigint, p_account => $5, p_category => $6, p_note => $7, p_date => $8::date) r", [tok, op, kind, amt, a, c, note, date]).then((r) => r[0].r);
  const before = (await q("select count(*)::int n from public.transactions"))[0].n;
  const OP1 = "aaaaaaaa-0000-4000-8000-000000000001";
  const todayJkt = (await q("select public.jakarta_today()::text d"))[0].d;

  await as("anon", null, async () => {
    const r = await cap(TOK, OP1, "expense", 25000);
    eq("pengeluaran tercatat (created, akun & kategori benar)", [r.ok, r.created, r.amount, r.account, r.category, r.kind], [true, true, 25000, acc.name, exp, "expense"]);
  });
  const row = (await q("select owner_id, type, amount, note, category_id is not null cat, transfer_group_id from public.transactions where id=$1", [OP1]))[0];
  eq("baris milik pemilik token, jenis expense, catatan bertanda '· HP'", [row.owner_id, row.type, Number(row.amount), row.note, row.cat, row.transfer_group_id], [OWNER, "expense", 25000, "kopi · HP", true, null]);
  await as("anon", null, async () => {
    const again = await cap(TOK, OP1, "expense", 25000);
    eq("kirim ulang kunci yang sama: created=false", again.created, false);
    await expectErr("kunci sama untuk nominal berbeda ditolak", "23505", () => cap(TOK, OP1, "expense", 26000));
    const inc = await cap(TOK, "aaaaaaaa-0000-4000-8000-000000000002", "income", 100000, acc.name, "kategori-tak-ada");
    eq("kategori tak dikenal -> cadangan 'Other' (pemasukan)", [inc.created, inc.category], [true, "Other"]);
    const exp2 = await cap(TOK, "aaaaaaaa-0000-4000-8000-000000000003", "expense", 5000, acc.name, "kategori-tak-ada");
    eq("kategori tak dikenal -> cadangan 'Uncategorized' (pengeluaran)", exp2.category, "Uncategorized");
    const pre = await cap(TOK, "aaaaaaaa-0000-4000-8000-000000000004", "expense", 1000, acc.name.toUpperCase());
    eq("nama akun tanpa beda huruf besar/kecil", pre.account, acc.name);
    eq("tanggal kosong = hari ini (Jakarta)", pre.date, todayJkt);
  });
  await as("anon", null, async () => {
    const tol1 = await cap(TOK, "aaaaaaaa-0000-4000-8000-000000000040", "  Expense ", 1000);
    const tol2 = await cap(TOK, "aaaaaaaa-0000-4000-8000-000000000041", "PEMASUKAN", 1000);
    eq("jenis toleran: spasi/huruf besar dan sinonim Indonesia", [tol1.kind, tol2.kind], ["expense", "income"]);
    await expectErr("pesan galat berbahasa Inggris (token)", "Invalid token.", () => cap("x".repeat(40), "aaaaaaaa-0000-4000-8000-000000000042", "expense", 1000));
    await expectErr("pesan galat berbahasa Inggris (jenis)", "Type must be", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000043", "salah", 1000));
    await expectErr("pesan galat berbahasa Inggris (akun kosong)", "Account not found or ambiguous: (empty)", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000044", "expense", 1000, null));
    await expectErr("token salah ditolak", "28000", () => cap("x".repeat(40), "aaaaaaaa-0000-4000-8000-000000000010", "expense", 1000));
    await expectErr("token terlalu pendek ditolak", "28000", () => cap("pendek", "aaaaaaaa-0000-4000-8000-000000000011", "expense", 1000));
    await expectErr("token kosong ditolak", "28000", () => cap(null, "aaaaaaaa-0000-4000-8000-000000000012", "expense", 1000));
    await expectErr("jenis transfer ditolak (hanya income/expense)", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000013", "transfer", 1000));
    await expectErr("nominal 0 ditolak", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000014", "expense", 0));
    await expectErr("nominal negatif ditolak", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000015", "expense", -5));
    await expectErr("nominal di atas batas Rp 100 juta ditolak", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000016", "expense", 100000001));
    await expectErr("tanggal terlalu lampau ditolak", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000017", "expense", 1000, acc.name, exp, "x", "2020-01-01"));
    await expectErr("tanggal jauh di depan ditolak", "22023", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000018", "expense", 1000, acc.name, exp, "x", "2099-01-01"));
    await expectErr("akun tak dikenal ditolak", "23503", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000019", "expense", 1000, "akun-tak-ada"));
    await expectErr("akun milik orang lain tak bisa dituju", "23503", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000020", "expense", 1000, "Rekening Orang Lain"));
    const noop = await cap(TOK, null, "expense", 1000);
    eq("tanpa p_op_id: server membuat id sendiri", [noop.created, /^[0-9a-f-]{36}$/.test(noop.id)], [true, true]);
    await expectErr("anon tak bisa membaca capture_tokens", "42501", () => q("select * from public.capture_tokens"));
    await expectErr("anon tak bisa membaca capture_events", "42501", () => q("select * from public.capture_events"));
    await expectErr("anon tak bisa membaca transactions", "42501", () => q("select * from public.transactions"));
    await expectErr("anon tak bisa menulis transactions langsung", "42501", () => q("insert into public.transactions(owner_id,tx_date,type,account_id,amount,category_id) values ($1,'2026-12-12','expense',$2,1,null)", [OWNER, acc.id]));
  });
  await as("authenticated", OWNER, async () => {
    await expectErr("authenticated tak bisa membaca capture_tokens", "42501", () => q("select * from public.capture_tokens"));
    await expectErr("authenticated tak bisa memanggil capture_transaction", "42501", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000021", "expense", 1000));
  });
  eq("kunci yang sama tidak menggandakan baris", (await q("select count(*)::int n from public.transactions where id=$1", [OP1]))[0].n, 1);
  const n1 = (await q("select count(*)::int n from public.transactions"))[0].n;
  eq("hanya 7 transaksi sah yang masuk (penolakan tidak menulis apa pun)", n1 - before, 7);
  eq("hash tersimpan, token asli tidak", (await q("select count(*)::int n from public.capture_tokens where token_hash = $1", [TOK])).map((r) => r.n), [0]);

  await db.exec(`update public.capture_tokens set revoked_at = now() where label = 'iphone'`);
  await as("anon", null, async () => {
    await expectErr("token yang dicabut ditolak", "28000", () => cap(TOK, "aaaaaaaa-0000-4000-8000-000000000030", "expense", 1000));
    for (let i = 0; i < 60; i++) await cap(TOK2, `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`, "expense", 1000);
    ok("60 catatan per 10 menit diterima");
    await expectErr("catatan ke-61 dalam 10 menit ditolak (batas laju)", "54000", () => cap(TOK2, "bbbbbbbb-0000-4000-8000-999999999999", "expense", 1000));
  });
  eq("last_used_at terisi untuk token yang dipakai", (await q("select count(*)::int n from public.capture_tokens where last_used_at is not null"))[0].n, 2);
}

console.log("== TIDAK bisa diuji di PGlite (wajib di Supabase staging; lihat supabase/README.md 'Staging test checklist') ==");
console.log("  - klaim JWT nyata (request.jwt.claims JSON), peran supabase_admin/authenticator, PostgREST, default ACL Supabase");
console.log("  - hook Before User Created terpasang di Auth, alur OAuth Google; concurrency dua koneksi pada advisory lock record_transfer");

console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`);
process.exit(fail ? 1 : 0);
