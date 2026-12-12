-- LIFLOO migrasi 7 — integritas referensial lintas-owner (audit DB-001).
-- Hanya menambah; tidak mengubah migrasi lama. Aman dijalankan ulang.
--
-- MASALAH   : sembilan relasi hanya FK id biasa. Pemeriksaan FK berjalan di luar RLS, jadi baris milik
--             pemilik A dapat menunjuk id baris milik pemilik B (terbukti di audit: X1-X10).
-- SOLUSI    : unique (id, owner_id) pada tabel induk + FK komposit (<kolom>, owner_id) dari anak.
--             FK komposit MATCH SIMPLE: kolom nullable yang NULL tidak diperiksa (perilaku sama seperti FK lama).
--             FK id-saja yang lama dibiarkan (tidak dihapus; redundan tetapi tidak berbahaya).
-- DATA LAMA : FK dibuat NOT VALID (langsung berlaku untuk tulis baru) lalu divalidasi. Bila data lama
--             ternyata melanggar, migrasi TIDAK gagal dan tidak mengubah data: constraint dibiarkan NOT VALID
--             dan dikeluarkan WARNING; perbaiki datanya lalu jalankan ulang berkas ini untuk memvalidasi.
-- REGRESI   : rendah. ON DELETE RESTRICT sama seperti FK lama; owner_id tidak bisa diubah (trigger), jadi
--             ON UPDATE tak relevan. Tambahan biaya: satu indeks unik per tabel induk.
--
-- Relasi yang sudah dijaga trigger/FK (transactions->accounts/categories, budgets->categories,
-- categories->parent, goal_task_links->milestone) TIDAK diduplikasi di sini.

-- 1. Kunci unik (id, owner_id) di tabel induk (target FK komposit).
do $$
declare r record;
begin
  for r in select * from (values
      ('accounts','accounts_id_owner_key'), ('categories','categories_id_owner_key'),
      ('bills','bills_id_owner_key'), ('debts','debts_id_owner_key'),
      ('savings_goals','savings_goals_id_owner_key'), ('habits','habits_id_owner_key'),
      ('goals','goals_id_owner_key')
    ) as v(tbl, cname) loop
    if not exists (select 1 from pg_constraint where conname = r.cname and conrelid = format('public.%I', r.tbl)::regclass) then
      execute format('alter table public.%I add constraint %I unique (id, owner_id)', r.tbl, r.cname);
    end if;
  end loop;
end $$;

-- 2. FK komposit anak -> induk (id, owner_id).
do $$
declare r record;
begin
  for r in select * from (values
      ('transactions',    'bill_id',          'bills',         'transactions_bill_owner_fk'),
      ('transactions',    'debt_id',          'debts',         'transactions_debt_owner_fk'),
      ('transactions',    'savings_goal_id',  'savings_goals', 'transactions_savings_owner_fk'),
      ('habit_checkins',  'habit_id',         'habits',        'habit_checkins_habit_owner_fk'),
      ('milestones',      'goal_id',          'goals',         'milestones_goal_owner_fk'),
      ('goal_logs',       'goal_id',          'goals',         'goal_logs_goal_owner_fk'),
      ('goal_task_links', 'goal_id',          'goals',         'goal_task_links_goal_owner_fk'),
      ('goals',           'linked_account_id','accounts',      'goals_account_owner_fk'),
      ('savings_goals',   'account_id',       'accounts',      'savings_goals_account_owner_fk'),
      ('bills',           'category_id',      'categories',    'bills_category_owner_fk')
    ) as v(child, col, parent, cname) loop
    if not exists (select 1 from pg_constraint where conname = r.cname and conrelid = format('public.%I', r.child)::regclass) then
      execute format(
        'alter table public.%I add constraint %I foreign key (%I, owner_id) references public.%I (id, owner_id) on delete restrict not valid',
        r.child, r.cname, r.col, r.parent);
    end if;
  end loop;
end $$;

-- 3. Validasi data lama (tanpa menggagalkan migrasi; lihat catatan di atas).
do $$
declare r record;
begin
  for r in select c.conname, c.conrelid::regclass as tbl from pg_constraint c
           where c.contype = 'f' and not c.convalidated and c.connamespace = 'public'::regnamespace
             and c.conname in ('transactions_bill_owner_fk','transactions_debt_owner_fk','transactions_savings_owner_fk',
               'habit_checkins_habit_owner_fk','milestones_goal_owner_fk','goal_logs_goal_owner_fk','goal_task_links_goal_owner_fk',
               'goals_account_owner_fk','savings_goals_account_owner_fk','bills_category_owner_fk') loop
    begin
      execute format('alter table %s validate constraint %I', r.tbl, r.conname);
    exception when foreign_key_violation then
      raise warning 'Data lama melanggar % pada %; constraint tetap NOT VALID (berlaku untuk tulis baru). Perbaiki data lalu jalankan ulang migrasi ini.', r.conname, r.tbl;
    end;
  end loop;
end $$;
