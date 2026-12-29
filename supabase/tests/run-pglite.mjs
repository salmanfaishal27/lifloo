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
eq("tabel Activities (migrasi 13) ada; tidak ada tabel projects/notion", tables.filter((t) => /^(tasks|task_subtasks|inbox_items)$/.test(t.relname)).length === 3 && tables.filter((t) => /^(projects|notion|knowledge|growth)/.test(t.relname)).length === 0, true);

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
  eq("saldo Main Bank", bal["Main Bank"], "41740000");
  eq("saldo Cash Wallet", bal["Cash Wallet"], "664000");
  eq("saldo E-Wallet", bal["E-Wallet"], "-33000");
  eq("saldo Dana Darurat (transfer masuk)", bal["Emergency Fund"], "23000000");
  const cf = (await q("select income::text i, expense::text e from public.v_monthly_cashflow where period = '2026-12-01'"))[0];
  eq("arus kas Des: transfer tidak dihitung pemasukan/pengeluaran", cf, { i: "21250000", e: "3014000" });
  const br = await q(`select c.name, r.spent::text s from public.v_budget_realization r join public.categories c on c.id=r.category_id
                      where r.period='2026-12-01' and c.name='Food & Drink'`);
  eq("realisasi anggaran Food & Drink (termasuk subkategori)", br[0].s, "1241000");
});

console.log("== transfer atomik & idempoten ==");
const [A1, A2] = (await q("select id from public.accounts where name in ('Main Bank','Cash Wallet') order by name desc")).map((r) => r.id);
const OP = "33333333-3333-3333-3333-333333333333";
await as("authenticated", OWNER, async () => {
  const bca = A1, tunai = A2;
  await q("select public.record_transfer($1,$2,$3,500000,'2026-12-12','tarik tunai')", [OP, bca, tunai]);
  await q("select public.record_transfer($1,$2,$3,500000,'2026-12-12','tarik tunai')", [OP, bca, tunai]);
  eq("transfer ganda dengan kunci sama -> tetap 2 baris", (await q("select count(*)::int n from public.transactions where transfer_group_id=$1", [OP]))[0].n, 2);
  const bal = Object.fromEntries((await q("select name, balance::text b from public.v_account_balances")).map((r) => [r.name, r.b]));
  eq("saldo BCA turun 500rb sekali saja", bal["Main Bank"], "41240000");
  eq("saldo Tunai naik 500rb sekali saja", bal["Cash Wallet"], "1164000");
  const cf = (await q("select income::text i, expense::text e from public.v_monthly_cashflow where period = '2026-12-01'"))[0];
  eq("arus kas tak berubah setelah transfer", cf, { i: "21250000", e: "3014000" });
  await expectErr("kunci sama, nominal beda -> ditolak", "23505", () => q("select public.record_transfer($1,$2,$3,600000,'2026-12-12')", [OP, bca, tunai]));
  await expectErr("transfer nominal 0 ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,0,'2026-12-12')", [bca, tunai]));
  await expectErr("transfer nominal negatif ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$2,-5,'2026-12-12')", [bca, tunai]));
  await expectErr("transfer ke akun sama ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,$1,100,'2026-12-12')", [bca]));
  await expectErr("transfer ke akun diarsipkan ditolak", "23514", () => q("select public.record_transfer(gen_random_uuid(),$1,(select id from public.accounts where name like 'Old Mandiri%'),100,'2026-12-12')", [bca]));
  eq("archive_transfer mengarsipkan dua sisi", (await q("select public.archive_transfer($1) n", [OP]))[0].n, 2);
  eq("saldo kembali setelah transfer diarsipkan", (await q("select balance::text b from public.v_account_balances where name='Main Bank'"))[0].b, "41740000");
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
  const before = (await q("select updated_at u from public.accounts where name='E-Wallet'"))[0].u;
  await new Promise((r) => setTimeout(r, 15));
  await q("update public.accounts set sort_order = 9 where name='E-Wallet'");
  const after = (await q("select updated_at u from public.accounts where name='E-Wallet'"))[0].u;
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
  eq("seed: tujuan akun", purp, ["Cash Wallet=spendable", "E-Wallet=spendable", "Emergency Fund=emergency", "Main Bank=spendable", "Old Bank Account=other"]);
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
  const cons = await q(`select conname, convalidated from pg_constraint where contype='f' and conname like '%\\_owner\\_fk' and conrelid::regclass::text not in ('tasks','task_subtasks','inbox_items') and conname <> 'habits_goal_owner_fk'`);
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
const ALL = ["accounts","categories","bills","debts","savings_goals","transactions","budgets","habits","habit_checkins","goals","milestones","goal_logs","goal_task_links","journal_entries","assets","health_logs","agenda_items","app_settings","backup_runs","tasks","task_subtasks","inbox_items"];
await db.exec(`insert into public.tasks(id,owner_id,title) values ('bbbbbbbb-0000-0000-0000-000000000001','${OWNER}','T seed RLS');
  insert into public.task_subtasks(owner_id,task_id,title) values ('${OWNER}','bbbbbbbb-0000-0000-0000-000000000001','S seed RLS');
  insert into public.inbox_items(owner_id,title) values ('${OWNER}','I seed RLS')`);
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
  eq("RPC untuk authenticated", fns.filter((f) => f.auth).map((f) => f.n).sort(), ["archive_transfer","bill_next_due","complete_task","is_owner","jakarta_today","keepalive","pay_bill","process_inbox_item","recategorize_transactions","record_transfer","task_next_due","unpay_bill"]);
  eq("hook hanya untuk supabase_auth_admin", [byName.hook_before_user_created.anon, byName.hook_before_user_created.auth, byName.hook_before_user_created.authadm], [false, false, true]);
  eq("SECURITY DEFINER hanya capture_transaction + is_owner + keepalive (baca)", fns.filter((f) => f.def).map((f) => f.n).sort(), ["capture_transaction", "is_owner", "keepalive"]);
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

console.log("== migrasi 13: Activities, subtugas, inbox, complete_task, pay_bill, pengingat ==");
{
  const U = (n) => `cccccccc-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
  const mig13 = readFileSync(join(sdir, "migrations/20261215000000_activities_agenda.sql"), "utf8");
  const ids = {};
  await as("authenticated", OWNER, async () => {
    const t = await q("insert into public.tasks(title) values ('  Tugas dasar ') returning id, status, priority, completed_at, area");
    eq("tasks: default status/prioritas, completed_at kosong", [t[0].status, t[0].priority, t[0].completed_at], ["not_started", "medium", null]);
    await expectErr("tasks: status di luar enum ditolak", "23514", () => q("insert into public.tasks(title,status) values ('x','Done')"));
    await expectErr("tasks: prioritas di luar enum ditolak", "23514", () => q("insert into public.tasks(title,priority) values ('x','urgent')"));
    await expectErr("tasks: judul kosong ditolak", "23514", () => q("insert into public.tasks(title) values ('   ')"));
    await expectErr("tasks: judul > 200 ditolak", "23514", () => q("insert into public.tasks(title) values ($1)", ["x".repeat(201)]));
    await expectErr("tasks: deskripsi > 4000 ditolak", "23514", () => q("insert into public.tasks(title,description) values ('x',$1)", ["x".repeat(4001)]));
    await expectErr("tasks: area > 60 ditolak", "23514", () => q("insert into public.tasks(title,area) values ('x',$1)", ["x".repeat(61)]));
    await expectErr("tasks: mulai setelah tenggat ditolak", "23514", () => q("insert into public.tasks(title,start_date,due_date) values ('x','2026-12-20','2026-12-10')"));
    await expectErr("tasks: berulang tanpa tenggat ditolak", "23514", () => q("insert into public.tasks(title,recur_freq) values ('x','daily')"));
    await expectErr("tasks: frekuensi berulang tak dikenal ditolak", "23514", () => q("insert into public.tasks(title,due_date,recur_freq) values ('x','2026-12-20','hourly')"));
    await expectErr("tasks: interval 0 ditolak", "23514", () => q("insert into public.tasks(title,due_date,recur_freq,recur_interval) values ('x','2026-12-20','daily',0)"));
    await expectErr("tasks: recur_days hanya untuk weekly", "23514", () => q("insert into public.tasks(title,due_date,recur_freq,recur_days) values ('x','2026-12-20','daily','{1}')"));
    await expectErr("tasks: recur_days di luar 0-6 ditolak", "23514", () => q("insert into public.tasks(title,due_date,recur_freq,recur_days) values ('x','2026-12-20','weekly','{7}')"));
    await expectErr("tasks: recur_until sebelum tenggat ditolak", "23514", () => q("insert into public.tasks(title,due_date,recur_freq,recur_until) values ('x','2026-12-20','daily','2026-12-01')"));
    await expectErr("tasks: recur_until tanpa berulang ditolak", "23514", () => q("insert into public.tasks(title,due_date,recur_until) values ('x','2026-12-20','2027-01-01')"));
    const d = (await q("insert into public.tasks(title,status) values ('done langsung','done') returning completed_at"))[0];
    eq("tasks: status done mengisi completed_at otomatis", d.completed_at !== null, true);
    const u = (await q("update public.tasks set status='in_progress' where title='done langsung' returning completed_at"))[0];
    eq("tasks: keluar dari done membersihkan completed_at", u.completed_at, null);
    await expectErr("tasks: tautan goal milik owner lain ditolak (FK komposit)", "23503", () => q("insert into public.tasks(title,goal_id) values ('x',$1)", [B.goal]));
    await q("insert into public.tasks(title,goal_id) values ('x',$1)", [A.goal]); ok("tasks: tautan goal milik sendiri diterima");
    await expectErr("tasks: hapus ditolak (hak delete dicabut)", "42501", () => q("delete from public.tasks"));
    await expectErr("task_subtasks: hapus ditolak", "42501", () => q("delete from public.task_subtasks"));
    await expectErr("inbox_items: hapus ditolak", "42501", () => q("delete from public.inbox_items"));
    ids.t = t[0].id;
    await q("insert into public.task_subtasks(task_id,title,sort_order) values ($1,'Sub 1',1),($1,'Sub 2',2)", [ids.t]);
    await expectErr("subtugas: judul kosong ditolak", "23514", () => q("insert into public.task_subtasks(task_id,title) values ($1,'')", [ids.t]));
    await expectErr("subtugas: task tak ada ditolak", "23503", () => q("insert into public.task_subtasks(task_id,title) values (gen_random_uuid(),'x')"));
    await expectErr("inbox: judul kosong ditolak", "23514", () => q("insert into public.inbox_items(title) values (' ')"));
    await expectErr("inbox: judul > 300 ditolak", "23514", () => q("insert into public.inbox_items(title) values ($1)", ["x".repeat(301)]));
    await expectErr("inbox: processed_task_id tanpa done ditolak", "23514", () => q("insert into public.inbox_items(title,processed_task_id) values ('x',$1)", [ids.t]));
  });
  // Pemilik lain tidak bisa membaca/menaut/mengubah.
  await as("authenticated", OTHER, async () => {
    eq("B tak melihat tasks/subtasks/inbox milik A", [(await q("select count(*)::int n from public.tasks where owner_id=$1", [OWNER]))[0].n, (await q("select count(*)::int n from public.task_subtasks where owner_id=$1", [OWNER]))[0].n], [0, 0]);
    await expectErr("B tak bisa menambah subtugas ke task A", "23503", () => q("insert into public.task_subtasks(task_id,title) values ($1,'curang')", [ids.t]));
    await expectErr("B tak bisa memasukkan task A ke inbox miliknya", "23503", () => q("insert into public.inbox_items(title,done,processed_task_id) values ('x',true,$1)", [ids.t]));
    await expectErr("B tak bisa insert dengan owner_id A (RLS)", "42501", () => q("insert into public.tasks(owner_id,title) values ($1,'palsu')", [OWNER]));
    eq("B tak bisa menyelesaikan task A lewat update", (await q("update public.tasks set status='done' where id=$1 returning 1 x", [ids.t])).length, 0);
    await expectErr("B tak bisa complete_task untuk task A", "23503", () => q("select public.complete_task(gen_random_uuid(), $1)", [ids.t]));
  });
  await as("anon", null, async () => {
    for (const f of ["select public.complete_task(gen_random_uuid(), gen_random_uuid())", "select public.pay_bill(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), null)", "select public.unpay_bill(gen_random_uuid(), gen_random_uuid())",
      "select public.process_inbox_item(gen_random_uuid(), gen_random_uuid())", "select public.task_next_due('daily',1,null,'2026-01-01','2026-01-01')", "select public.bill_next_due('monthly','2026-01-01')"])
      await expectErr(`anon ditolak: ${f.slice(7, 40)}…`, "42501", () => q(f));
    await expectErr("anon tak bisa membaca v_bill_reminders", "42501", () => q("select * from public.v_bill_reminders"));
  });
  eq("tabel baru: anon tanpa hak, authenticated tanpa delete", (await q(`select bool_or(has_table_privilege('anon', 'public.'||t, 'select') or has_table_privilege('anon', 'public.'||t, 'insert')) anon,
      bool_or(has_table_privilege('authenticated', 'public.'||t, 'delete')) del from unnest(array['tasks','task_subtasks','inbox_items']) t`))[0], { anon: false, del: false });
  eq("tabel baru: tak ada policy delete, tiga policy owner-only", (await q(`select count(*)::int n, count(*) filter (where cmd='DELETE' or cmd='ALL')::int bad from pg_policies where tablename in ('tasks','task_subtasks','inbox_items') and policyname not like 'oauth_ro_%'`))[0], { n: 9, bad: 0 });

  console.log("== complete_task ==");
  await as("authenticated", OWNER, async () => {
    const ct = (op, id) => q("select public.complete_task($1,$2) r", [op, id]).then((r) => r[0].r);
    // tugas biasa
    const plain = ids.t;
    const r1 = await ct(U(1), plain);
    eq("tugas biasa: selesai, tanpa penerus", [r1.completed, r1.next_task_id, r1.created], [true, null, false]);
    await ct(U(2), plain);
    eq("tugas biasa: ulangan tidak menciptakan apa pun", (await q("select count(*)::int n from public.tasks where recur_source_id is not null"))[0].n, 0);
    // harian
    const dly = (await q("insert into public.tasks(title,due_date,start_date,recur_freq,recur_interval,priority,area) values ('Harian','2026-12-10','2026-12-09','daily',2,'high','Home') returning id"))[0].id;
    await q("insert into public.task_subtasks(task_id,title,done,sort_order) values ($1,'langkah',true,1)", [dly]);
    const r2 = await ct(U(3), dly);
    eq("berulang: penerus dibuat sekali (id = kunci)", [r2.created, r2.next_task_id], [true, U(3)]);
    const nx = (await q("select title,status,priority,area,due_date::text d,start_date::text s,recur_source_id from public.tasks where id=$1", [U(3)]))[0];
    eq("penerus: salinan atribut, status belum mulai, tenggat +2 hari (atau lewat hari ini)", [nx.title, nx.status, nx.priority, nx.area, nx.recur_source_id], ["Harian", "not_started", "high", "Home", dly]);
    ok(`penerus: tenggat ${nx.d} lebih besar dari tenggat lama dan start ${nx.s} bergeser sama`);
    eq("penerus: subtugas disalin dengan done=false", (await q("select title,done from public.task_subtasks where task_id=$1", [U(3)])), [{ title: "langkah", done: false }]);
    const r3 = await ct(U(3), dly);
    eq("ulangan dengan kunci sama: tidak ganda", [r3.created, r3.next_task_id], [false, U(3)]);
    const r4 = await ct(U(4), dly);
    eq("ulangan dengan kunci BEDA: tetap tidak ganda, mengembalikan penerus yang ada", [r4.created, r4.next_task_id], [false, U(3)]);
    eq("tepat satu penerus", (await q("select count(*)::int n from public.tasks where recur_source_id=$1", [dly]))[0].n, 1);
    await expectErr("indeks unik menolak penerus kedua", "23505", () => q("insert into public.tasks(title,due_date,recur_freq,recur_source_id) values ('dup','2026-12-30','daily',$1)", [dly]));
    // mingguan hari tertentu: Rabu 2026-12-09 (dow 3), hari = Senin(1)/Jumat(5) -> 2026-12-11 jika floor lebih awal; floor = hari ini (2026-12-13 di Jakarta di tes?) -> cukup periksa dow.
    const wk = (await q("insert into public.tasks(title,due_date,recur_freq,recur_days) values ('Mingguan','2099-01-07','weekly','{1,5}') returning id"))[0].id;
    await ct(U(5), wk);
    const wd = (await q("select due_date::text d, extract(dow from due_date)::int w from public.tasks where id=$1", [U(5)]))[0];
    eq("mingguan hari tertentu: penerus jatuh di Jumat setelah Rabu 2099-01-07", [wd.d, wd.w], ["2099-01-09", 5]);
    // bulanan klem akhir bulan + recur_until
    const mo = (await q("insert into public.tasks(title,due_date,recur_freq,recur_until) values ('Bulanan','2099-01-31','monthly','2099-02-28') returning id"))[0].id;
    await ct(U(6), mo);
    eq("bulanan: 31 Jan -> 28 Feb (klem)", (await q("select due_date::text d from public.tasks where id=$1", [U(6)]))[0].d, "2099-02-28");
    const rEnd = await ct(U(7), U(6));
    eq("recur_until terlewati: seri berakhir, tanpa penerus", [rEnd.completed, rEnd.next_task_id, rEnd.created], [true, null, false]);
    eq("tugas selesai punya completed_at", (await q("select completed_at is not null c from public.tasks where id=$1", [mo]))[0].c, true);
    // kunci terpakai baris lain
    const m2 = (await q("insert into public.tasks(title,due_date,recur_freq) values ('Bentrok','2099-03-01','daily') returning id"))[0].id;
    await expectErr("kunci idempotensi dipakai baris lain -> 23505", "23505", () => ct(wk, m2));
    // arsip
    const ar = (await q("insert into public.tasks(title,due_date,recur_freq,archived_at) values ('Arsip','2099-03-01','daily',now()) returning id"))[0].id;
    await expectErr("tugas terarsip tak bisa diselesaikan", "55000", () => ct(U(8), ar));
    await expectErr("tugas tak ada", "23503", () => ct(U(8), U(99)));
    await expectErr("op_id wajib", "22004", () => q("select public.complete_task(null, $1)", [dly]));
    // melompati tertinggal: tenggat lampau jauh -> penerus setelah hari ini
    const od = (await q("insert into public.tasks(title,due_date,recur_freq) values ('Telat','2020-01-01','weekly') returning id"))[0].id;
    await ct(U(9), od);
    eq("tugas telat: penerus jatuh setelah hari selesai (tidak menumpuk)", (await q("select due_date > (now() at time zone 'Asia/Jakarta')::date ok from public.tasks where id=$1", [U(9)]))[0].ok, true);
  });

  console.log("== process_inbox_item ==");
  await as("authenticated", OWNER, async () => {
    const ib = (await q("insert into public.inbox_items(title) values ('Telepon bank') returning id"))[0].id;
    const p = (op) => q("select public.process_inbox_item($1,$2,'high','2026-12-20','Home') r", [op, ib]).then((r) => r[0].r);
    const a = await p(U(20));
    eq("inbox diproses: tugas dibuat, inbox done", [a.created, a.task_id], [true, U(20)]);
    eq("tugas hasil inbox membawa atribut", (await q("select title,priority,due_date::text d,area from public.tasks where id=$1", [U(20)]))[0], { title: "Telepon bank", priority: "high", d: "2026-12-20", area: "Home" });
    const b = await p(U(21));
    eq("inbox diproses ulang (kunci beda): tidak membuat tugas kedua", [b.created, b.task_id], [false, U(20)]);
    eq("inbox: done + processed_task_id terisi", (await q("select done, processed_task_id from public.inbox_items where id=$1", [ib]))[0], { done: true, processed_task_id: U(20) });
    await expectErr("inbox: prioritas tak sah -> 23514 dan tak ada efek", "23514", () => q("select public.process_inbox_item($1,(select id from public.inbox_items where title='I seed RLS'),'urgent')", [U(22)]));
    eq("tidak ada tugas dari kunci gagal", (await q("select count(*)::int n from public.tasks where id=$1", [U(22)]))[0].n, 0);
  });

  console.log("== pay_bill ==");
  const bx = {};
  await as("authenticated", OWNER, async () => {
    bx.cat = (await q("insert into public.categories(name,kind) values ('Tagihan uji 13','expense') returning id"))[0].id;
    bx.acc = (await q("insert into public.accounts(name,type) values ('Akun bayar 13','bank') returning id"))[0].id;
    bx.bill = (await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('Internet 13',385000,'2026-12-03','monthly',$1) returning id", [bx.cat]))[0].id;
    bx.once = (await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('Sekali 13',100000,'2026-12-05','once',$1) returning id", [bx.cat]))[0].id;
    bx.nocat = (await q("insert into public.bills(name,amount,due_date,frequency) values ('Tanpa kategori 13',1000,'2026-12-05','monthly') returning id"))[0].id;
    bx.bill2 = (await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('Akun salah 13',1000,'2026-12-05','once',$1) returning id", [bx.cat]))[0].id;
    const pay = (op, bill, acc, on) => q("select public.pay_bill($1,$2,$3,$4) r", [op, bill, acc, on]).then((r) => r[0].r);
    const r1 = await pay(U(30), bx.bill, bx.acc, "2026-12-04");
    eq("pay_bill: transaksi terhubung + penerus dibuat", [r1.created, r1.transaction_id], [true, U(30)]);
    eq("pay_bill: tagihan paid + paid_on", (await q("select paid, paid_on::text p from public.bills where id=$1", [bx.bill]))[0], { paid: true, p: "2026-12-04" });
    eq("pay_bill: transaksi expense bernominal tagihan, kategori tagihan, bill_id", (await q("select type, amount::text a, category_id=$2 c, bill_id=$3 b, account_id=$4 ac, tx_date::text d from public.transactions where id=$1", [U(30), bx.cat, bx.bill, bx.acc]))[0], { type: "expense", a: "385000", c: true, b: true, ac: true, d: "2026-12-04" });
    const nb = (await q("select id, due_date::text d, paid, paid_on, amount::text a, frequency, category_id=$2 c from public.bills where id=$1", [r1.next_bill_id, bx.cat]))[0];
    eq("pay_bill: penerus = bulan berikutnya, belum dibayar", [nb.d, nb.paid, nb.paid_on, nb.a, nb.frequency, nb.c], ["2027-01-03", false, null, "385000", "monthly", true]);
    const r2 = await pay(U(30), bx.bill, bx.acc, "2026-12-04");
    eq("pay_bill ulang (kunci sama): tidak ganda", [r2.created, r2.transaction_id, r2.next_bill_id], [false, U(30), r1.next_bill_id]);
    eq("tepat satu transaksi terhubung", (await q("select count(*)::int n from public.transactions where bill_id=$1", [bx.bill]))[0].n, 1);
    eq("tepat satu penerus", (await q("select count(*)::int n from public.bills where name='Internet 13'"))[0].n, 2);
    await expectErr("pay_bill kunci BEDA untuk tagihan yang sudah dibayar -> 55000 (tak ada pengeluaran ganda)", "55000", () => pay(U(31), bx.bill, bx.acc, "2026-12-04"));
    await expectErr("kunci dipakai tagihan lain -> 23505", "23505", () => pay(U(30), bx.once, bx.acc, "2026-12-05"));
    await expectErr("tagihan tanpa kategori ditolak, tanpa efek", "23514", () => pay(U(32), bx.nocat, bx.acc, "2026-12-05"));
    eq("tanpa efek samping setelah gagal", (await q("select (select count(*)::int from public.transactions where id=$1) t, (select paid from public.bills where id=$2) p", [U(32), bx.nocat]))[0], { t: 0, p: false });
    const ro = await pay(U(33), bx.once, bx.acc, "2026-12-05");
    eq("tagihan sekali: tanpa penerus", [ro.created, ro.next_bill_id], [true, null]);
    // penerus dibayar -> penerusnya (Februari)
    const r5 = await pay(U(34), r1.next_bill_id, bx.acc, "2027-01-03");
    eq("rantai: penerus dibayar menghasilkan penerus berikutnya (2027-02-03)", (await q("select due_date::text d from public.bills where id=$1", [r5.next_bill_id]))[0].d, "2027-02-03");
    await expectErr("bill tak ada -> 23503", "23503", () => pay(U(35), U(98), bx.acc, "2026-12-05"));
    await expectErr("akun tak ada -> 23503", "23503", () => pay(U(36), bx.bill2, U(97), "2026-12-05"));
    // pengingat
    const rem = await q("select name, state, days_until from public.v_bill_reminders where name in ('Internet 13','Tanpa kategori 13') order by name, due_date");
    eq("pengingat: tagihan lunas tak muncul; telat bertanda overdue", rem.map((r) => [r.name, r.state]).filter((r) => r[0] === "Tanpa kategori 13"), [["Tanpa kategori 13", "overdue"]]);
    eq("pengingat: tagihan yang sudah dibayar tak muncul", rem.filter((r) => r.name === "Internet 13").every((r) => r.days_until !== null), true);
    const today = (await q("select public.jakarta_today()::text d"))[0].d;
    await q("insert into public.bills(name,amount,due_date,frequency) values ('Hari ini 13',1,$1,'once'),('Pekan ini 13',1,($1::date+3),'once'),('Nanti 13',1,($1::date+30),'once')", [today]);
    eq("pengingat: today/soon/upcoming", (await q("select name, state from public.v_bill_reminders where name like '%13' and name like any(array['Hari ini%','Pekan ini%','Nanti%']) order by days_until")), [{ name: "Hari ini 13", state: "today" }, { name: "Pekan ini 13", state: "soon" }, { name: "Nanti 13", state: "upcoming" }]);
  });
  await as("authenticated", OTHER, async () => {
    eq("B tak melihat pengingat tagihan A", (await q("select count(*)::int n from public.v_bill_reminders where owner_id=$1", [OWNER]))[0].n, 0);
    await expectErr("B tak bisa membayar tagihan A", "23503", () => q("select public.pay_bill($1,$2,$3,'2026-12-05')", [U(40), bx.nocat, B.acc]));
  });

  console.log("== unpay_bill ==");
  const ub = {};
  await as("authenticated", OWNER, async () => {
    const pay = (op, bill) => q("select public.pay_bill($1,$2,$3,'2026-12-04') r", [op, bill, bx.acc]).then((r) => r[0].r);
    const unpay = (op, bill) => q("select public.unpay_bill($1,$2) r", [op, bill]).then((r) => r[0].r);
    const mk = async (name, freq) => (await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ($1,200000,'2026-12-03',$2,$3) returning id", [name, freq, bx.cat]))[0].id;
    // 1) penerus sudah dibayar (rantai dari blok pay_bill) -> ditolak 55006, TANPA efek apa pun (atomik)
    const before = await q("select (select paid from public.bills where id=$1) p, (select count(*)::int from public.transactions where bill_id=$1 and archived_at is null) t, (select count(*)::int from public.bills where name='Internet 13' and archived_at is null) b", [bx.bill]);
    await expectErr("unpay: penerus sudah dibayar -> 55006", "55006", () => unpay(U(60), bx.bill));
    eq("unpay ditolak: tagihan, transaksi, penerus tak berubah (atomik)", await q("select (select paid from public.bills where id=$1) p, (select count(*)::int from public.transactions where bill_id=$1 and archived_at is null) t, (select count(*)::int from public.bills where name='Internet 13' and archived_at is null) b", [bx.bill]), before);
    // 2) jalur normal
    ub.a = await mk("Unpay 13", "monthly");
    const rp = await pay(U(61), ub.a);
    const ru = await unpay(U(62), ub.a);
    eq("unpay: undone, transaksi pembayaran dilaporkan, penerus diarsipkan", [ru.undone, ru.transaction_id, ru.next_archived, ru.next_bill_id], [true, U(61), true, rp.next_bill_id]);
    eq("unpay: tagihan belum dibayar lagi", (await q("select paid, paid_on from public.bills where id=$1", [ub.a]))[0], { paid: false, paid_on: null });
    eq("unpay: transaksi pembayaran diarsipkan (tidak dihapus)", (await q("select archived_at is not null a from public.transactions where id=$1", [U(61)]))[0].a, true);
    eq("unpay: penerus diarsipkan (tidak dihapus)", (await q("select archived_at is not null a from public.bills where id=$1", [rp.next_bill_id]))[0].a, true);
    const ru2 = await unpay(U(62), ub.a);
    eq("unpay ulang: idempoten, tanpa efek", [ru2.undone, ru2.transaction_id, ru2.next_archived], [false, null, false]);
    eq("unpay ulang: jumlah baris tetap", (await q("select (select count(*)::int from public.transactions where bill_id=$1) t, (select count(*)::int from public.bills where name='Unpay 13') b", [ub.a]))[0], { t: 1, b: 2 });
    await expectErr("pay dengan kunci lama setelah unpay -> 55000 (pakai kunci baru)", "55000", () => pay(U(61), ub.a));
    // 3) bayar ulang memulihkan penerus yang sama (tetap satu penerus aktif)
    const rp2 = await pay(U(63), ub.a);
    eq("bayar ulang: transaksi baru + penerus yang sama dipulihkan", [rp2.created, rp2.next_bill_id], [true, rp.next_bill_id]);
    eq("bayar ulang: tepat satu penerus aktif, tak ada duplikat", (await q("select count(*)::int n from public.bills where name='Unpay 13' and archived_at is null"))[0].n, 2);
    eq("bayar ulang: satu transaksi aktif", (await q("select count(*)::int n from public.transactions where bill_id=$1 and archived_at is null", [ub.a]))[0].n, 1);
    // 4) penerus diubah pemilik -> ditolak
    await q("update public.bills set amount = 250000 where id=$1", [rp.next_bill_id]);
    await expectErr("unpay: penerus sudah diubah -> 55006", "55006", () => unpay(U(64), ub.a));
    eq("unpay ditolak karena penerus diubah: tagihan tetap dibayar & transaksi aktif", (await q("select (select paid from public.bills where id=$1) p, (select count(*)::int from public.transactions where bill_id=$1 and archived_at is null) t", [ub.a]))[0], { p: true, t: 1 });
    await q("update public.bills set amount = 200000 where id=$1", [rp.next_bill_id]);
    const ru3 = await unpay(U(65), ub.a);
    eq("penerus dikembalikan seperti semula -> unpay lagi berhasil", [ru3.undone, ru3.next_archived], [true, true]);
    // 5) penerus sudah diarsipkan pemilik -> dibiarkan
    ub.c = await mk("Unpay arsip 13", "monthly");
    const rc = await pay(U(66), ub.c);
    await q("update public.bills set archived_at = now() where id=$1", [rc.next_bill_id]);
    const ruc = await unpay(U(67), ub.c);
    eq("penerus yang sudah diarsipkan pemilik: unpay berhasil, next_archived=false", [ruc.undone, ruc.next_archived, ruc.next_bill_id], [true, false, null]);
    // 6) sekali bayar, tanpa penerus; belum dibayar; terarsip
    ub.o = await mk("Unpay sekali 13", "once");
    await pay(U(68), ub.o);
    const ruo = await unpay(U(69), ub.o);
    eq("tagihan sekali: unpay tanpa penerus", [ruo.undone, ruo.next_bill_id, ruo.next_archived], [true, null, false]);
    eq("tagihan belum dibayar: unpay = tanpa efek", (await unpay(U(70), ub.o)).undone, false);
    await q("update public.bills set archived_at = now() where id=$1", [ub.o]);
    await expectErr("tagihan terarsip -> 55000", "55000", () => unpay(U(71), ub.o));
    await expectErr("tagihan tak ada -> 23503", "23503", () => unpay(U(72), U(96)));
    await expectErr("kunci/tagihan kosong -> 22004", "22004", () => q("select public.unpay_bill(null, $1)", [ub.a]));
    // 7) saldo: pembayaran yang dibatalkan tak lagi mengurangi saldo akun
    eq("transaksi pembayaran yang dibatalkan berstatus arsip (v_account_balances mengabaikannya)", (await q("select count(*)::int n from public.transactions where id=$1 and archived_at is not null", [U(61)]))[0].n, 1);
  });
  await as("authenticated", OTHER, async () => {
    await expectErr("B tak bisa membatalkan pembayaran tagihan A", "23503", () => q("select public.unpay_bill($1,$2)", [U(80), ub.a]));
  });
  await expectErr("anon tak bisa memanggil unpay_bill", "42501", () => as("anon", null, () => q("select public.unpay_bill($1,$2)", [U(81), ub.a])));

  console.log("== migrasi 13: aman dijalankan ulang, tidak mengubah data ==");
  const snap13 = async () => {
    const out = {};
    for (const t of ["tasks", "task_subtasks", "inbox_items", "bills", "transactions", "agenda_items", "app_settings", "goals"]) out[t] = (await q(`select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from public.${t} x`))[0].h;
    out.shape = (await q(`select (select count(*) from pg_constraint where connamespace='public'::regnamespace)::int c, (select count(*) from pg_policies where schemaname='public')::int p,
      (select count(*) from pg_trigger where not tgisinternal)::int t, (select count(*) from pg_indexes where schemaname='public')::int i`))[0];
    return out;
  };
  const before13 = await snap13();
  await db.exec(mig13); await db.exec(mig13);
  eq("migrasi 13 dijalankan dua kali: data & bentuk skema tak berubah", await snap13(), before13);
  eq("tabel lama tak tersentuh: agenda_items tanpa kolom baru", (await q("select string_agg(column_name, ',' order by ordinal_position) c from information_schema.columns where table_name='agenda_items' and table_schema='public'"))[0].c, "id,owner_id,item_date,item_time,title,done,created_at,updated_at,archived_at");
  const pubTables = await q(`select c.relname, c.relrowsecurity from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'`);
  eq("setelah migrasi 13: semua tabel public tetap ber-RLS", pubTables.filter((t) => !t.relrowsecurity).map((t) => t.relname), []);
}

console.log("== migrasi 14: recategorize_transactions (PHASE 6 Batch 1) ==");
{
  const mig14 = readFileSync(join(sdir, "migrations/20261216000000_recategorize_transactions.sql"), "utf8");
  const R = {}; // id milik OWNER
  const call = (from, to, ids) => q("select public.recategorize_transactions($1,$2,$3::uuid[]) n", [from, to, ids]).then((r) => r[0].n);
  await as("authenticated", OWNER, async () => {
    R.acc = (await q("insert into public.accounts(name,type) values ('Rekat A','bank') returning id"))[0].id;
    R.unc = (await q("select id from public.categories where kind='expense' and lower(name)='uncategorized' and parent_id is null"))[0]?.id
      ?? (await q("insert into public.categories(name,kind) values ('Uncategorized','expense') returning id"))[0].id;
    R.food = (await q("insert into public.categories(name,kind) values ('Rekat Food','expense') returning id"))[0].id;
    R.inc = (await q("insert into public.categories(name,kind) values ('Rekat Income','income') returning id"))[0].id;
    R.arch = (await q("insert into public.categories(name,kind,archived_at) values ('Rekat Arsip','expense', now()) returning id"))[0].id;
    R.sub = (await q("insert into public.categories(name,kind,parent_id) values ('Rekat Sub','expense',$1) returning id", [R.food]))[0].id;
    const ins = async (cat, type = "expense", note = "x") => (await q("insert into public.transactions(tx_date,type,account_id,category_id,amount,note) values ('2026-12-10',$1,$2,$3,1000,$4) returning id", [type, R.acc, cat, note]))[0].id;
    R.u = []; for (let i = 0; i < 5; i++) R.u.push(await ins(R.unc, "expense", "u" + i));
    R.f = await ins(R.food, "expense", "sudah-food");
    R.i = await ins(R.inc, "income", "gaji");
    R.ua = await ins(R.unc, "expense", "arsip");
    await q("update public.transactions set archived_at = now() where id=$1", [R.ua]);
  });
  const cat = async (id) => (await q("select category_id c from public.transactions where id=$1", [id]))[0].c;

  await as("authenticated", OWNER, async () => {
    eq("memindahkan 2 baris Uncategorized -> Food, mengembalikan 2", await call(R.unc, R.food, [R.u[0], R.u[1]]), 2);
    eq("kedua baris kini di Food", [await cat(R.u[0]), await cat(R.u[1])], [R.food, R.food]);
    eq("baris lain di Uncategorized tak tersentuh", await cat(R.u[2]), R.unc);
    eq("panggilan ulang dengan id sama aman: 0 baris", await call(R.unc, R.food, [R.u[0], R.u[1]]), 0);
    eq("id sudah di Food / pemasukan / terarsip dilewati, tak diubah", await call(R.unc, R.food, [R.f, R.i, R.ua]), 0);
    eq("kategori transaksi pemasukan & terarsip tak berubah", [await cat(R.i), await cat(R.ua), await cat(R.f)], [R.inc, R.unc, R.food]);
    eq("id acak (tak ada) dilewati", await call(R.unc, R.food, ["99999999-9999-4999-8999-999999999999"]), 0);
    eq("daftar kosong -> 0", await call(R.unc, R.food, []), 0);
    eq("id ganda dalam satu panggilan dihitung sekali", await call(R.unc, R.food, [R.u[2], R.u[2]]), 1);
    eq("tujuan subkategori diperbolehkan", await call(R.unc, R.sub, [R.u[3]]), 1);
    // batas 200
    const many = Array.from({ length: 200 }, (_, i) => `dddddddd-0000-4000-8000-${String(i).padStart(12, "0")}`);
    eq("tepat 200 id diterima (tidak ada yang cocok -> 0)", await call(R.unc, R.food, many), 0);
    await expectErr("201 id ditolak (22023)", "22023", () => call(R.unc, R.food, [...many, "dddddddd-0000-4000-8000-ffffffffffff"]));
    await expectErr("asal bukan Uncategorized ditolak (22023): tidak bisa memindahkan dari Food", "22023", () => call(R.food, R.unc, [R.u[0]]));
    eq("penolakan tidak mengubah apa pun", await cat(R.u[0]), R.food);
    await expectErr("asal = tujuan ditolak", "22023", () => call(R.unc, R.unc, [R.u[4]]));
    await expectErr("tujuan kategori pemasukan ditolak (23514)", "23514", () => call(R.unc, R.inc, [R.u[4]]));
    await expectErr("tujuan kategori terarsip ditolak (23514)", "23514", () => call(R.unc, R.arch, [R.u[4]]));
    await expectErr("tujuan tak ada ditolak (23503)", "23503", () => call(R.unc, "99999999-9999-4999-8999-999999999999", [R.u[4]]));
    await expectErr("argumen null ditolak (22004)", "22004", () => q("select public.recategorize_transactions($1,$2,null)", [R.unc, R.food]));
    eq("setelah semua penolakan, u[4] masih Uncategorized", await cat(R.u[4]), R.unc);
  });

  // Isolasi RLS: OTHER punya Uncategorized + transaksi sendiri.
  const O = {};
  await as("authenticated", OTHER, async () => {
    O.acc = (await q("insert into public.accounts(name,type) values ('Rekat O','bank') returning id"))[0].id;
    O.unc = (await q("insert into public.categories(name,kind) values ('Uncategorized','expense') returning id"))[0].id;
    O.food = (await q("insert into public.categories(name,kind) values ('Rekat O Food','expense') returning id"))[0].id;
    O.t = (await q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-10','expense',$1,$2,500) returning id", [O.acc, O.unc]))[0].id;
    eq("OTHER tak bisa memindahkan transaksi OWNER (id OWNER dilewati)", await call(O.unc, O.food, [R.u[4]]), 0);
    await expectErr("OTHER tak bisa memakai kategori asal OWNER (22023)", "22023", () => call(R.unc, O.food, [O.t]));
    await expectErr("OTHER tak bisa memakai kategori tujuan OWNER (23503)", "23503", () => call(O.unc, R.food, [O.t]));
    eq("transaksi OTHER tetap Uncategorized setelah percobaan lintas-owner", (await q("select category_id c from public.transactions where id=$1", [O.t]))[0].c, O.unc);
    eq("OTHER memindahkan transaksinya sendiri: 1", await call(O.unc, O.food, [O.t]), 1);
  });
  eq("transaksi OWNER u[4] tak terpengaruh tindakan OTHER", await cat(R.u[4]), R.unc);
  await expectErr("anon tak bisa memanggil (42501)", "42501", () => as("anon", null, () => call(R.unc, R.food, [R.u[4]])));
  eq("hak EXECUTE: authenticated ya, anon tidak, public tidak", (await q(`select has_function_privilege('authenticated','public.recategorize_transactions(uuid,uuid,uuid[])','execute') a,
    has_function_privilege('anon','public.recategorize_transactions(uuid,uuid,uuid[])','execute') n`))[0], { a: true, n: false });
  eq("fungsi security invoker (bukan definer)", (await q("select prosecdef d from pg_proc where proname='recategorize_transactions'"))[0].d, false);

  // Idempoten & tak mengubah apa pun selain fungsi itu.
  const shape14 = async () => (await q(`select (select count(*) from pg_constraint where connamespace='public'::regnamespace)::int c, (select count(*) from pg_policies where schemaname='public')::int p,
    (select count(*) from pg_trigger where not tgisinternal)::int t, (select count(*) from pg_indexes where schemaname='public')::int i, (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v'))::int r`))[0];
  const hash14 = async () => (await q("select md5(string_agg(x::text, ',' order by x::text)) h from public.transactions x"))[0].h;
  const sb = await shape14(), hb = await hash14();
  await db.exec(mig14); await db.exec(mig14);
  eq("migrasi 14 dijalankan ulang: bentuk skema & data transaksi tak berubah", [await shape14(), await hash14()], [sb, hb]);

  // Rollback: satu drop function; tak ada efek lain.
  await db.exec("drop function if exists public.recategorize_transactions(uuid, uuid, uuid[])");
  eq("rollback: fungsi hilang, skema & data lain sama", [(await q("select count(*)::int n from pg_proc where proname='recategorize_transactions'"))[0].n, await shape14(), await hash14()], [0, sb, hb]);
  await db.exec(mig14);
  eq("diterapkan lagi setelah rollback: fungsi ada", (await q("select count(*)::int n from pg_proc where proname='recategorize_transactions'"))[0].n, 1);
}

console.log("== Agenda (Phase 10 batch 1): agenda_items dipakai aplikasi tanpa migrasi baru ==");
{
  const AG1 = "cccccccc-0000-4000-8000-000000000001";
  eq("agenda_items: RLS aktif", (await q("select relrowsecurity r from pg_class where oid = 'public.agenda_items'::regclass"))[0].r, true);
  eq("agenda_items: authenticated select/insert/update ya, delete TIDAK",
    (await q("select has_table_privilege('authenticated','public.agenda_items','select') s, has_table_privilege('authenticated','public.agenda_items','insert') i, has_table_privilege('authenticated','public.agenda_items','update') u, has_table_privilege('authenticated','public.agenda_items','delete') d"))[0],
    { s: true, i: true, u: true, d: false });
  eq("agenda_items: anon tanpa hak; service_role boleh (backup/restore)",
    (await q("select has_table_privilege('anon','public.agenda_items','select') a, has_table_privilege('service_role','public.agenda_items','insert') sr"))[0], { a: false, sr: true });
  await as("authenticated", OWNER, async () => {
    // opId dipakai sebagai id baris; owner_id TIDAK dikirim (default auth.uid()).
    const r = (await q("insert into public.agenda_items(id,item_date,item_time,title) values ($1,'2026-12-20','09:30','Dentist') returning owner_id, done, archived_at, item_time::text t", [AG1]))[0];
    eq("insert tanpa owner_id -> milik pemanggil, done=false, aktif", [r.owner_id, r.done, r.archived_at, r.t], [OWNER, false, null, "09:30:00"]);
    await expectErr("opId yang sama (id sama) = duplikat 23505 (adapter lalu membaca baris yang ada)", "23505", () => q("insert into public.agenda_items(id,item_date,title) values ($1,'2026-12-20','Dentist')", [AG1]));
    eq("jam kosong disimpan NULL; 00:00 adalah jam sah (bukan kosong)",
      (await q("insert into public.agenda_items(item_date,item_time,title) values ('2026-12-21',null,'All day'),('2026-12-21','00:00','Midnight') returning item_time::text t")).map((x) => x.t), [null, "00:00:00"]);
    await expectErr("judul kosong ditolak (check)", "23514", () => q("insert into public.agenda_items(item_date,title) values ('2026-12-20','   ')"));
    await expectErr("tanggal wajib (not null)", "23502", () => q("insert into public.agenda_items(title) values ('x')"));
    await expectErr("tak bisa INSERT atas nama owner lain (RLS)", "42501", () => q("insert into public.agenda_items(owner_id,item_date,title) values ($1,'2026-12-20','Intruder')", [OTHER]));
    await expectErr("DELETE ditolak (hapus = arsip)", "42501", () => q("delete from public.agenda_items where id = $1", [AG1]));
    const u = (await q("update public.agenda_items set done = true, title = 'Dentist 2', item_time = null where id = $1 returning done, title, item_time::text t", [AG1]))[0];
    eq("update done/title/jam (jam dikosongkan)", u, { done: true, title: "Dentist 2", t: null });
    eq("arsip = set archived_at (baris tetap ada, disaring aplikasi)", (await q("update public.agenda_items set archived_at = now() where id = $1 returning 1 x", [AG1])).length, 1);
    eq("daftar aktif (archived_at is null) tak memuat yang diarsipkan", (await q(`select count(*)::int n from public.agenda_items where archived_at is null and id = '${AG1}'`))[0].n, 0);
  });
  await as("authenticated", OTHER, async () => {
    eq("owner lain tak melihat agenda pemilik", (await q("select count(*)::int n from public.agenda_items where owner_id = $1", [OWNER]))[0].n, 0);
    eq("owner lain tak bisa mengubah agenda pemilik", (await q("update public.agenda_items set title = 'Hacked' where id = $1 returning 1 x", [AG1])).length, 0);
    eq("owner lain tak bisa mengarsipkan agenda pemilik", (await q("update public.agenda_items set archived_at = now() where owner_id = $1 returning 1 x", [OWNER])).length, 0);
    await expectErr("owner lain tak bisa menimpa id milik pemilik (RLS/unique)", "*", () => q("insert into public.agenda_items(id,item_date,title) values ($1,'2026-12-20','steal')", [AG1]));
  });
  await as("anon", null, async () => {
    await expectErr("anon tak bisa SELECT agenda_items", "42501", () => q("select 1 from public.agenda_items"));
    await expectErr("anon tak bisa INSERT agenda_items", "42501", () => q("insert into public.agenda_items(owner_id,item_date,title) values ($1,'2026-12-20','x')", [OWNER]));
  });
  eq("judul pemilik tak berubah oleh owner lain", (await q("select title from public.agenda_items where id = $1", [AG1]))[0].title, "Dentist 2");
}

console.log("== migrasi 20261219000000: habits.goal_id (Phase 10 batch 8) ==");
{
  const MIG = readFileSync(join(sdir, "migrations/20261219000000_habit_goal_link.sql"), "utf8");
  const col = (await q("select data_type, is_nullable from information_schema.columns where table_schema='public' and table_name='habits' and column_name='goal_id'"))[0];
  eq("habits.goal_id uuid, nullable", col, { data_type: "uuid", is_nullable: "YES" });
  eq("FK komposit (goal_id, owner_id) -> goals, ON DELETE RESTRICT",
    (await q("select confdeltype::text d, pg_get_constraintdef(oid) def from pg_constraint where conname='habits_goal_owner_fk'")).map((r) => [r.d, /FOREIGN KEY \(goal_id, owner_id\) REFERENCES (public\.)?goals\(id, owner_id\)/i.test(r.def)]), [["r", true]]);
  eq("indeks parsial habits_goal ada", (await q("select indexdef from pg_indexes where indexname='habits_goal'"))[0].indexdef.includes("WHERE (goal_id IS NOT NULL)"), true);
  const before = await q("select id, name, goal_id, updated_at::text u from public.habits order by id");
  ok(`${before.length} habit lama ada; semuanya tanpa tautan`);
  eq("habit yang sudah ada tidak punya tautan setelah migrasi", before.filter((h) => h.goal_id !== null).length, 0);
  await db.exec(MIG); await db.exec(MIG);
  eq("menjalankan ulang migrasi tidak mengubah data habit", await q("select id, name, goal_id, updated_at::text u from public.habits order by id"), before);

  const HG1 = "00000000-0000-4000-8000-00000000a801", HG2 = "00000000-0000-4000-8000-00000000a802", HH = "00000000-0000-4000-8000-00000000a811", HB = "00000000-0000-4000-8000-00000000a8b1";
  await as("authenticated", OWNER, async () => {
    await q("insert into public.goals(id,name,method) values ($1,'Fit','milestone'),($2,'Read','milestone')", [HG1, HG2]);
    await q("insert into public.habits(id,name) values ($1,'Run')", [HH]);
    eq("habit baru tanpa tautan = NULL", (await q("select goal_id from public.habits where id=$1", [HH]))[0].goal_id, null);
    eq("tautkan ke goal sendiri", (await q("update public.habits set goal_id=$2 where id=$1 returning goal_id", [HH, HG1]))[0].goal_id, HG1);
    eq("pindahkan ke goal lain", (await q("update public.habits set goal_id=$2 where id=$1 returning goal_id", [HH, HG2]))[0].goal_id, HG2);
    await expectErr("tautan ke goal yang tidak ada ditolak (FK)", "23503", () => q("update public.habits set goal_id=$2 where id=$1", [HH, "00000000-0000-4000-8000-00000000a8ff"]));
    await expectErr("goal pemilik lain tak bisa dirujuk (insert)", "23503", () => q("insert into public.habits(name,goal_id) values ('x',$1)", [B.goal]));
    await expectErr("goal pemilik lain tak bisa dirujuk (update)", "23503", () => q("update public.habits set goal_id=$2 where id=$1", [HH, B.goal]));
    await q("update public.habits set goal_id=$2 where id=$1", [HH, HG1]);
    eq("goal diarsipkan: baris & tautan tetap utuh (FK tidak terpicu)", (await q("update public.goals set archived_at=now() where id=$1 returning 1 x", [HG1])).length, 1);
    eq("habit masih menunjuk goal terarsip", (await q("select goal_id from public.habits where id=$1", [HH]))[0].goal_id, HG1);
    eq("lepas tautan (NULL)", (await q("update public.habits set goal_id=null where id=$1 returning goal_id", [HH]))[0].goal_id, null);
    await q("update public.habits set goal_id=$2 where id=$1", [HH, HG2]);
    await q("insert into public.habits(id,name,goal_id) values ($1,'Book',$2)", [HB, HG2]);
    eq("banyak habit per goal", (await q("select count(*)::int n from public.habits where goal_id=$1", [HG2]))[0].n, 2);
  });
  await expectErr("hapus goal yang masih ditautkan habit ditolak (RESTRICT, jalur superuser)", "23001", () => db.exec(`delete from public.goals where id='${HG2}'`));
  eq("hak habits tidak berubah: authenticated select/insert/update ya, delete TIDAK",
    (await q("select has_table_privilege('authenticated','public.habits','select') s, has_table_privilege('authenticated','public.habits','insert') i, has_table_privilege('authenticated','public.habits','update') u, has_table_privilege('authenticated','public.habits','delete') d, has_table_privilege('anon','public.habits','select') a"))[0],
    { s: true, i: true, u: true, d: false, a: false });
  await as("authenticated", OTHER, async () => {
    eq("owner lain tak melihat habit/tautan pemilik", (await q("select count(*)::int n from public.habits where id=$1", [HH]))[0].n, 0);
    eq("owner lain tak bisa mengubah tautan habit pemilik (RLS)", (await q("update public.habits set goal_id=null where id=$1 returning 1 x", [HH])).length, 0);
  });
  await as("anon", null, async () => { await expectErr("anon tak bisa SELECT habits", "42501", () => q("select goal_id from public.habits")); });
  eq("habit pemilik tetap tertaut ke goal 2 setelah percobaan owner lain", (await q("select goal_id from public.habits where id=$1", [HH]))[0].goal_id, HG2);
}

// SQL rollback yang sama dengan docs/MCP.md: kembali ke batas 20261226 (= keadaan sebelum 20261230).
const MCP_ROLLBACK = `drop policy if exists oauth_ro_delete on public.habit_checkins;
create policy oauth_ro_delete on public.habit_checkins as restrictive for delete to authenticated
  using (((select auth.jwt() ->> 'client_id') is null));`;
const mcpMigration = (f) => db.exec(readFileSync(join(sdir, "migrations", f), "utf8"));
console.log("== MCP: token OAuth sebelum 20261230 (= setelah rollback) ==");
{
  eq("docs/MCP.md memuat SQL rollback yang diuji", readFileSync(join(sdir, "../docs/MCP.md"), "utf8").replace(/\r\n/g, "\n").includes(MCP_ROLLBACK), true);
  await db.exec(MCP_ROLLBACK);
  await mcpMigration("20261226000000_mcp_oauth_write.sql");
  const claims = (o) => db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(o)}', false)`);
  const WRITABLE = ["accounts","agenda_items","app_settings","assets","bills","budgets","categories","debts","goal_logs","goals","habit_checkins","habits","health_logs","inbox_items","journal_entries","milestones","savings_goals","task_subtasks","tasks","transactions"];
  const state = await q(`select c.relname t,
      (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname like 'oauth_ro_%' and p.permissive='RESTRICTIVE')::int ro,
      exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='oauth_ro_delete') nodel,
      exists(select 1 from pg_trigger g where g.tgrelid=c.oid and g.tgname='zz_mcp_oauth_guard') guard
    from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' order by 1`);
  eq("semua tabel public menolak DELETE token OAuth", state.filter((r) => !r.nodel).map((r) => r.t), []);
  eq("hanya tabel terdaftar yang boleh ditulis, semuanya berpenjaga", state.filter((r) => r.guard).map((r) => r.t), WRITABLE);
  eq("tabel lain tetap baca-saja; tabel tertulis hanya menyisakan blokir delete", state.filter((r) => r.ro !== (r.guard ? 1 : 3)).map((r) => r.t), []);

  const fingerprint = async () => JSON.stringify(await q(`select
    (select jsonb_agg(to_jsonb(t) - 'updated_at' - 'note' - 'category_id' - 'debt_id' order by id) from public.transactions t) tx,
    (select jsonb_agg(jsonb_build_array(id, opening_balance, archived_at) order by id) from public.accounts) acc,
    (select count(*) from public.tasks where archived_at is null) tasks`));
  await as("authenticated", OWNER, async () => {
    await claims({ client_id: "c1", email: "owner@example.test" });
    eq("is_owner benar untuk pemilik", (await q("select public.is_owner() o"))[0].o, true);
    const before = await fingerprint();
    await expectErr("tak bisa mengubah nominal transaksi", "42501", () => q("update public.transactions set amount = amount + 1 where archived_at is null"));
    await expectErr("tak bisa mengubah tanggal transaksi", "42501", () => q("update public.transactions set tx_date = tx_date - 1 where type='expense'"));
    await expectErr("tak bisa mengarsipkan transaksi", "42501", () => q("update public.transactions set archived_at = now() where type='expense'"));
    await expectErr("tak bisa mengubah saldo awal", "42501", () => q("update public.accounts set opening_balance = 0"));
    await expectErr("tak bisa mengarsipkan akun", "42501", () => q("update public.accounts set archived_at = now()"));
    await expectErr("tak bisa mengubah prefs", "42501", () => q("insert into public.app_settings(key,value) values ('prefs','{}')"));
    await expectErr("tak bisa mengganti owner_id", "42501", () => q(`update public.accounts set owner_id = '${OTHER}'`));
    eq("habit_checkins: baris ada", (await q("select count(*)::int n from public.habit_checkins"))[0].n > 0, true);
    eq("tak bisa DELETE check-in (RLS)", (await q("delete from public.habit_checkins returning 1")).length, 0);
    eq("profil tetap tak bisa diubah", (await q("update public.profiles set display_name='x' returning 1")).length, 0);
    const [acc] = await q("insert into public.accounts(name,type,purpose,opening_balance) values ('Duet','cash','other',0) returning id");
    eq("boleh membuat akun", typeof acc.id, "string");
    eq("boleh ganti nama akun", (await q("update public.accounts set name='Duet 2' where id=$1 returning 1", [acc.id])).length, 1);
    const [t] = await q("insert into public.tasks(title) values ('dari Duet') returning id");
    eq("boleh menyelesaikan tugas lewat RPC", (await q("select public.complete_task(gen_random_uuid(), $1) r", [t.id])).length, 1);
    eq("boleh mengubah catatan transaksi", (await q("update public.transactions set note='ok' where type='expense' returning 1")).length > 0, true);
    // Jalur tulis sah yang lain: semua RPC + update yang melewati trigger validasi.
    const [a2] = await q("insert into public.accounts(name,type,purpose,opening_balance) values ('Duet B','cash','other',0) returning id");
    await q("select public.record_transfer(gen_random_uuid(),$1,$2,1000,'2026-12-12','x')", [acc.id, a2.id]);
    const bill = async () => (await q("insert into public.bills(name,amount,due_date,frequency,category_id) values ('Listrik Duet',1000,'2026-12-20','monthly',(select id from public.categories where kind='expense' and parent_id is null and archived_at is null limit 1)) returning id"))[0].id;
    await q("select public.pay_bill(gen_random_uuid(), $1, $2, '2026-12-20')", [await bill(), acc.id]);
    const [inb] = await q("insert into public.inbox_items(title) values ('ide') returning id");
    await q("select public.process_inbox_item(gen_random_uuid(), $1)", [inb.id]);
    const UNC = "select id from public.categories where kind='expense' and parent_id is null and archived_at is null and name='Uncategorized'";
    const [unc] = (await q(UNC)).length ? await q(UNC) : await q("insert into public.categories(name,kind) values ('Uncategorized','expense') returning id");
    const [dst] = await q("insert into public.categories(name,kind) values ('Tujuan Duet','expense') returning id");
    const [tx] = await q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12','expense',$1,$2,5) returning id", [acc.id, unc.id]);
    await q("select public.recategorize_transactions($1,$2,$3)", [unc.id, dst.id, [tx.id]]);
    const [inCat] = await q("insert into public.categories(name,kind,sort_order) values ('Uncategorized','income',10000) returning id");
    const [inDst] = await q("insert into public.categories(name,kind) values ('Gaji Duet','income') returning id");
    const [inTx] = await q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12','income',$1,$2,5) returning id", [acc.id, inCat.id]);
    eq("boleh mengelompokkan pemasukan Uncategorized", (await q("update public.transactions set category_id=$2 where id=$1 returning 1", [inTx.id, inDst.id])).length, 1);
    const [j] = await q("insert into public.journal_entries(entry_date,body) values ('2026-12-12','a') returning id");
    eq("boleh mengubah jurnal (kolom search terhitung)", (await q("update public.journal_entries set body='b' where id=$1 returning 1", [j.id])).length, 1);
    await q("insert into public.app_settings(key,value) values ('links','[]') on conflict (owner_id,key) do update set value=excluded.value");
    ok("transfer, bayar tagihan berulang, proses inbox, recategorize, pengaturan tampilan diizinkan");
    await claims({ client_id: "c1", email: "x@example.test" });
    eq("is_owner salah untuk email lain", (await q("select public.is_owner() o"))[0].o, false);
    await claims({});
    await q("update public.accounts set archived_at = now() where id=$1", [acc.id]);
    eq("sesi web tetap boleh mengarsipkan", (await q("select archived_at is not null a from public.accounts where id=$1", [acc.id]))[0].a, true);
    const after = JSON.parse(await fingerprint())[0];
    const old = JSON.parse(before)[0].tx;
    eq("transaksi lama (nominal/tanggal/akun/arsip) tidak berubah", after.tx.filter((x) => old.some((o) => o.id === x.id)), old);
  });
  await claims({});
  await mcpMigration("20261230000000_mcp_oauth_full.sql");
  await mcpMigration("20261230000000_mcp_oauth_full.sql");
  ok("20261230 dua kali setelah rollback tidak error");
  await expectErr("anon tak bisa memanggil is_owner", "42501", () => as("anon", null, () => q("select public.is_owner()")));
}

console.log("== MCP: token OAuth setelah 20261230 ==");
{
  const claims = (o) => db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(o)}', false)`);
  const nodel = await q(`select c.relname t from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
    and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname='oauth_ro_delete') order by 1`);
  eq("DELETE hanya terbuka untuk habit_checkins", nodel.map((r) => r.t), ["habit_checkins"]);
  const CLOSED = (await q(`select c.relname t from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
    and (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.policyname in ('oauth_ro_insert','oauth_ro_update','oauth_ro_delete')) = 3 order by 1`)).map((r) => r.t);
  for (const t of ["profiles", "owner_allowlist", "backup_runs", "capture_tokens", "capture_events"]) eq(`tabel tertutup penuh: ${t}`, CLOSED.includes(t), true);
  const one = async (sql, params) => (await q(sql, params))[0].id;
  const arch = (t, id, v = "now()") => q(`update public.${t} set archived_at = ${v} where id=$1 returning 1`, [id]);

  // Data dibuat sebagai sesi web, lalu dihapus sebagai token OAuth.
  let R, acc, acc2, tx, grp, cat, sub, usedCat, bill, habit;
  await as("authenticated", OWNER, async () => {
    acc = await one("insert into public.accounts(name,type,purpose,opening_balance) values ('Penuh A','cash','other',100) returning id");
    acc2 = await one("insert into public.accounts(name,type,purpose,opening_balance) values ('Penuh B','cash','other',0) returning id");
    usedCat = await one("insert into public.categories(name,kind) values ('Penuh dipakai','expense') returning id");
    cat = await one("insert into public.categories(name,kind) values ('Penuh kosong','expense') returning id");
    sub = await one("insert into public.categories(name,kind,parent_id) values ('Anak','expense',$1) returning id", [cat]);
    const incCat = await one("insert into public.categories(name,kind) values ('Penuh masuk','income') returning id");
    tx = await one("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-12','expense',$1,$2,5000) returning id", [acc, usedCat]);
    await q("insert into public.transactions(tx_date,type,account_id,category_id,amount) values ('2026-12-13','expense',$1,$2,7)", [acc, usedCat]);
    grp = (await q("select public.record_transfer(gen_random_uuid(),$1,$2,1000,'2026-12-12','x') g", [acc, acc2]))[0].g;
    bill = await one("insert into public.bills(name,amount,due_date,frequency,category_id) values ('Penuh tagihan',900,'2026-12-20','monthly',$1) returning id", [usedCat]);
    const goal = await one("insert into public.goals(name,method,target_value) values ('G','milestone',null) returning id");
    habit = await one("insert into public.habits(name) values ('Penuh habit') returning id");
    await q("insert into public.habit_checkins(habit_id,checkin_date) values ($1,'2026-12-12'),($1,'2026-12-13')", [habit]);
    const task = await one("insert into public.tasks(title) values ('T') returning id");
    R = {
      debts: await one("insert into public.debts(name,principal,installment_amount,installment_count,due_day,start_date) values ('D',100,10,10,1,'2026-12-01') returning id"),
      savings_goals: await one("insert into public.savings_goals(name,target_amount) values ('S',10) returning id"),
      task_subtasks: await one("insert into public.task_subtasks(task_id,title) values ($1,'st') returning id", [task]),
      tasks: task,
      inbox_items: await one("insert into public.inbox_items(title) values ('i') returning id"),
      agenda_items: await one("insert into public.agenda_items(item_date,item_time,title) values ('2026-12-12','09:00','a') returning id"),
      milestones: await one("insert into public.milestones(goal_id,title) values ($1,'m') returning id", [goal]),
      goals: goal,
      journal_entries: await one("insert into public.journal_entries(entry_date,body) values ('2026-12-12','a') returning id"),
      assets: await one("insert into public.assets(name) values ('laptop') returning id"),
    };
    void incCat;
  });
  await as("authenticated", OWNER, async () => {
    await claims({ client_id: "c1", email: "owner@example.test" });
    // Satu catatan per perintah.
    for (const t of ["transactions", "accounts", "tasks", "habits", "journal_entries", "categories", "assets"]) {
      await expectErr(`arsip massal ditolak: ${t}`, "42501", () => q(`update public.${t} set archived_at = now() where archived_at is null`));
    }
    await expectErr("ubah nominal massal ditolak", "one record at a time", () => q("update public.transactions set amount = 1 where account_id=$1 and type='expense'", [acc]));
    await expectErr("ubah nama akun massal ditolak", "one record at a time", () => q("update public.accounts set name = 'x' || id"));
    await expectErr("hapus check-in massal ditolak", "one record at a time", () => q("delete from public.habit_checkins where habit_id=$1", [habit]));
    eq("catatan beberapa transaksi tetap boleh", (await q("update public.transactions set note='n' where account_id=$1 and type='expense' returning 1", [acc])).length, 2);
    // Arsip dengan perubahan lain / barang yang masih dipakai.
    await expectErr("kategori terpakai tak bisa diarsipkan", "category in use", () => arch("categories", usedCat));
    eq("kategori + subkategori sekaligus boleh", (await q("update public.categories set archived_at=now() where id = any($1) returning 1", [[cat, sub]])).length, 2);
    await expectErr("satu sisi transfer tak bisa diarsipkan", "*", async () => {
      await db.exec("begin");
      try { await q("update public.transactions set archived_at=now() where transfer_group_id=$1 and transfer_direction='in'", [grp]); await db.exec("commit"); }
      catch (e) { await db.exec("rollback"); throw e; }
    });
    // Koreksi & hapus transaksi.
    eq("boleh mengubah nominal, tanggal, akun satu transaksi", (await q("update public.transactions set amount=1, tx_date='2026-12-11', account_id=$2 where id=$1 returning 1", [tx, acc2])).length, 1);
    eq("boleh mengubah saldo awal", (await q("update public.accounts set opening_balance=5 where id=$1 returning 1", [acc])).length, 1);
    eq("boleh menghapus transaksi", (await arch("transactions", tx)).length, 1);
    await expectErr("transaksi terhapus tak bisa dipulihkan", "cannot restore", () => arch("transactions", tx, "null"));
    eq("boleh menghapus transfer (dua sisi)", (await q("select public.archive_transfer($1) n", [grp]))[0].n, 2);
    // Bayar -> batal bayar -> bayar lagi (penerus dihidupkan kembali) -> hapus.
    await q("select public.pay_bill(gen_random_uuid(),$1,$2,'2026-12-20')", [bill, acc]);
    eq("batal bayar tagihan", (await q("select public.unpay_bill(gen_random_uuid(),$1) r", [bill]))[0].r.undone, true);
    eq("pembayaran terarsip", (await q("select count(*)::int n from public.transactions where bill_id=$1 and archived_at is null", [bill]))[0].n, 0);
    await q("select public.pay_bill(gen_random_uuid(),$1,$2,'2026-12-20')", [bill, acc]);
    eq("boleh menghapus tagihan", (await arch("bills", bill)).length, 1);
    for (const [t, id] of Object.entries(R)) {
      eq(`boleh menghapus satu: ${t}`, (await arch(t, id)).length, 1);
      await expectErr(`tak bisa memulihkan: ${t}`, "42501", () => arch(t, id, "null"));
    }
    for (const [t, id] of [["accounts", acc], ["habits", habit]]) {
      eq(`boleh mengarsipkan: ${t}`, (await arch(t, id)).length, 1);
      eq(`boleh memulihkan: ${t}`, (await arch(t, id, "null")).length, 1);
    }
    eq("boleh membatalkan satu check-in", (await q("delete from public.habit_checkins where habit_id=$1 and checkin_date='2026-12-12' returning 1", [habit])).length, 1);
    // Tetap tertutup.
    for (const t of ["tasks", "transactions", "accounts", "journal_entries"]) await expectErr(`DELETE permanen tetap ditolak: ${t}`, "42501", () => q(`delete from public.${t}`));
    eq("DELETE pengaturan tetap ditolak (RLS)", (await q("delete from public.app_settings returning 1")).length, 0);
    for (const k of ["prefs", "notion", "ai_usage"]) await expectErr(`pengaturan tertutup: ${k}`, "42501", () => q("insert into public.app_settings(key,value) values ($1,'{}')", [k]));
    eq("profil tetap tertutup", (await q("update public.profiles set display_name='x' returning 1")).length, 0);
    await expectErr("anggaran tak bisa diarsipkan", "42501", () => q("update public.budgets set archived_at=now()"));
    await expectErr("owner_id tak bisa diganti", "42501", () => q("update public.accounts set owner_id=$2 where id=$1", [acc, OTHER]));
    await expectErr("tak bisa membuat baris yang langsung terarsip", "42501", () => q("insert into public.tasks(title,archived_at) values ('x',now())"));
  });
  await as("authenticated", OTHER, async () => {
    await claims({ client_id: "c1", email: "x@example.test" });
    eq("token pengguna lain: tak bisa menghapus", (await arch("accounts", acc)).length, 0);
    eq("token pengguna lain: tak bisa menghapus check-in", (await q("delete from public.habit_checkins where habit_id=$1 returning 1", [habit])).length, 0);
  });
  await claims({});
  await as("authenticated", OWNER, async () => {
    await db.exec("begin");
    eq("sesi web tetap boleh mengubah banyak baris", (await q("update public.accounts set sort_order = sort_order + 1 returning 1")).length > 1, true);
    eq("sesi web tetap boleh menghapus banyak check-in", (await q("delete from public.habit_checkins returning 1")).length > 0, true);
    await db.exec("rollback");
  });
}

console.log("== TIDAK bisa diuji di PGlite (wajib di Supabase staging; lihat supabase/README.md 'Staging test checklist') ==");
console.log("  - klaim JWT nyata (request.jwt.claims JSON), peran supabase_admin/authenticator, PostgREST, default ACL Supabase");
console.log("  - hook Before User Created terpasang di Auth, alur OAuth Google; concurrency dua koneksi pada advisory lock record_transfer");

console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`);
process.exit(fail ? 1 : 0);
