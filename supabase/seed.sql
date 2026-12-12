-- ============================================================================
-- LIFLOO — DATA CONTOH untuk proyek UJI saja.  >>> JANGAN JALANKAN DI PRODUKSI <<<
-- Dibangkitkan oleh supabase/tools/generate-seed.ts dari lib/adapters/memory/seed.ts. Jangan sunting manual.
-- Prasyarat: (1) tepat SATU pengguna sudah ada di auth.users (login Google sekali di proyek uji);
--            (2) sesi ini diberi tanda uji:  set lifloo.env = 'test';   (di editor SQL, jalankan bersama berkas ini)
-- Tugas/proyek/inbox/catatan Knowledge TIDAK ada di sini (hidup di Notion).
-- ============================================================================
do $$ begin
  if coalesce(current_setting('lifloo.env', true), '') <> 'test' then
    raise exception 'seed.sql hanya untuk proyek UJI. Jalankan  set lifloo.env = ''test'';  lebih dulu bila yakin.';
  end if;
  if (select count(*) from auth.users) <> 1 then
    raise exception 'Butuh tepat satu pengguna di auth.users (pemilik uji).';
  end if;
end $$;

create temp table _seed_owner as select id from auth.users limit 1;
create function pg_temp.sid(k text) returns uuid language sql immutable as $f$ select md5('lifloo-seed:' || k)::uuid $f$;

insert into public.accounts (owner_id, id, name, type, purpose, opening_balance, opening_date, sort_order, archived_at) values
  ((select id from _seed_owner), pg_temp.sid('a1'), 'BCA Main', 'bank', 'spendable', 12500000, '2026-01-01', 0, null),
  ((select id from _seed_owner), pg_temp.sid('a2'), 'Cash Wallet', 'cash', 'spendable', 850000, '2026-01-01', 1, null),
  ((select id from _seed_owner), pg_temp.sid('a3'), 'GoPay', 'ewallet', 'spendable', 325000, '2026-01-01', 2, null),
  ((select id from _seed_owner), pg_temp.sid('a4'), 'Emergency Fund (Jago)', 'savings', 'emergency', 20000000, '2026-01-01', 3, null),
  ((select id from _seed_owner), pg_temp.sid('a5'), 'Old Mandiri Account', 'bank', 'other', 0, '2026-01-01', 4, now());

insert into public.categories (owner_id, id, name, kind, parent_id, sort_order, is_essential, is_fixed, is_debt) values
  ((select id from _seed_owner), pg_temp.sid('cat:Food & Drink'), 'Food & Drink', 'expense', null, 0, true, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Transport'), 'Transport', 'expense', null, 1, true, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Bills'), 'Bills', 'expense', null, 2, true, true, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Entertainment'), 'Entertainment', 'expense', null, 3, false, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Shopping'), 'Shopping', 'expense', null, 4, false, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Health'), 'Health', 'expense', null, 5, true, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Debt & Installments'), 'Debt & Installments', 'expense', null, 6, true, true, true),
  ((select id from _seed_owner), pg_temp.sid('cat:Salary'), 'Salary', 'income', null, 7, false, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Freelance'), 'Freelance', 'income', null, 8, false, false, false),
  ((select id from _seed_owner), pg_temp.sid('cat:Other'), 'Other', 'income', null, 9, false, false, false);

insert into public.categories (owner_id, id, name, kind, parent_id, sort_order) values
  ((select id from _seed_owner), pg_temp.sid('cat:Food & Drink/Restaurants'), 'Restaurants', 'expense', pg_temp.sid('cat:Food & Drink'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Food & Drink/Groceries'), 'Groceries', 'expense', pg_temp.sid('cat:Food & Drink'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Transport/Fuel'), 'Fuel', 'expense', pg_temp.sid('cat:Transport'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Transport/Ride-hailing'), 'Ride-hailing', 'expense', pg_temp.sid('cat:Transport'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Transport/Parking'), 'Parking', 'expense', pg_temp.sid('cat:Transport'), 2),
  ((select id from _seed_owner), pg_temp.sid('cat:Bills/Electricity'), 'Electricity', 'expense', pg_temp.sid('cat:Bills'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Bills/Internet'), 'Internet', 'expense', pg_temp.sid('cat:Bills'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Bills/Phone credit'), 'Phone credit', 'expense', pg_temp.sid('cat:Bills'), 2),
  ((select id from _seed_owner), pg_temp.sid('cat:Entertainment/Streaming'), 'Streaming', 'expense', pg_temp.sid('cat:Entertainment'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Entertainment/Outings'), 'Outings', 'expense', pg_temp.sid('cat:Entertainment'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Shopping/Clothing'), 'Clothing', 'expense', pg_temp.sid('cat:Shopping'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Shopping/Household'), 'Household', 'expense', pg_temp.sid('cat:Shopping'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Health/Medicine'), 'Medicine', 'expense', pg_temp.sid('cat:Health'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Health/Doctor'), 'Doctor', 'expense', pg_temp.sid('cat:Health'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Debt & Installments/Phone installment'), 'Phone installment', 'expense', pg_temp.sid('cat:Debt & Installments'), 0);

insert into public.budgets (owner_id, period, category_id, amount) values
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Food & Drink'), 2500000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Transport'), 800000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Bills'), 1800000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Entertainment'), 250000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Shopping'), 250000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Health'), 400000);

insert into public.transactions (owner_id, id, tx_date, type, account_id, category_id, amount, transfer_group_id, transfer_direction, note) values
  ((select id from _seed_owner), pg_temp.sid('t1'), '2026-12-01'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Salary'), 18500000, null, null, 'December salary'),
  ((select id from _seed_owner), pg_temp.sid('t2'), '2026-12-02'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Food & Drink/Restaurants'), 85000, null, null, 'Team lunch'),
  ((select id from _seed_owner), pg_temp.sid('t3'), '2026-12-02'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Food & Drink/Groceries'), 412000, null, null, 'Weekly groceries'),
  ((select id from _seed_owner), pg_temp.sid('t4'), '2026-12-03'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Bills/Electricity'), 350000, null, null, 'Electricity token'),
  ((select id from _seed_owner), pg_temp.sid('t5'), '2026-12-03'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Bills/Internet'), 385000, null, null, 'Monthly internet'),
  ((select id from _seed_owner), pg_temp.sid('t6'), '2026-12-04'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Transport/Ride-hailing'), 120000, null, null, 'Ride to client office'),
  ((select id from _seed_owner), pg_temp.sid('t7:out'), '2026-12-05'::date, 'transfer', pg_temp.sid('a1'), null, 3000000, pg_temp.sid('tg:t7'), 'out', 'Emergency fund deposit'),
  ((select id from _seed_owner), pg_temp.sid('t7:in'), '2026-12-05'::date, 'transfer', pg_temp.sid('a4'), null, 3000000, pg_temp.sid('tg:t7'), 'in', 'Emergency fund deposit'),
  ((select id from _seed_owner), pg_temp.sid('t8'), '2026-12-05'::date, 'expense', pg_temp.sid('a2'), pg_temp.sid('cat:Food & Drink/Restaurants'), 186000, null, null, 'Family dinner'),
  ((select id from _seed_owner), pg_temp.sid('t9'), '2026-12-06'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Entertainment/Streaming'), 55000, null, null, 'Music subscription'),
  ((select id from _seed_owner), pg_temp.sid('t10'), '2026-12-07'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Shopping/Clothing'), 298000, null, null, 'Work shirt'),
  ((select id from _seed_owner), pg_temp.sid('t11'), '2026-12-08'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Health/Doctor'), 240000, null, null, 'GP consultation'),
  ((select id from _seed_owner), pg_temp.sid('t12'), '2026-12-08'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Freelance'), 2750000, null, null, 'Landing page project'),
  ((select id from _seed_owner), pg_temp.sid('t13'), '2026-12-09'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Transport/Fuel'), 175000, null, null, 'Motorbike fuel'),
  ((select id from _seed_owner), pg_temp.sid('t14'), '2026-12-10'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Food & Drink/Groceries'), 460000, null, null, 'Weekly groceries'),
  ((select id from _seed_owner), pg_temp.sid('t15'), '2026-12-11'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Food & Drink/Restaurants'), 98000, null, null, 'Coffee & lunch'),
  ((select id from _seed_owner), pg_temp.sid('t16'), '2026-12-11'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Entertainment/Outings'), 150000, null, null, 'Exhibition ticket'),
  ((select id from _seed_owner), pg_temp.sid('t17'), '2026-11-01'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Salary'), 18500000, null, null, 'November salary'),
  ((select id from _seed_owner), pg_temp.sid('t18'), '2026-11-04'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Shopping/Household'), 1050000, null, null, 'Home supplies'),
  ((select id from _seed_owner), pg_temp.sid('t19'), '2026-11-12'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Food & Drink/Groceries'), 2100000, null, null, 'Monthly groceries'),
  ((select id from _seed_owner), pg_temp.sid('t20'), '2026-11-20'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Bills/Electricity'), 1250000, null, null, 'Electricity & internet'),
  ((select id from _seed_owner), pg_temp.sid('t21'), '2026-11-24'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Transport/Fuel'), 640000, null, null, 'Fuel & parking');

insert into public.bills (owner_id, id, name, amount, due_date, frequency, is_subscription, paid, paid_on, category_id) values
  ((select id from _seed_owner), pg_temp.sid('c1'), 'PLN electricity (postpaid)', 350000, '2026-12-20'::date, 'monthly', false, false, null, pg_temp.sid('cat:Bills')),
  ((select id from _seed_owner), pg_temp.sid('c2'), 'Home internet', 385000, '2026-12-03'::date, 'monthly', false, true, '2026-12-03'::date, pg_temp.sid('cat:Bills')),
  ((select id from _seed_owner), pg_temp.sid('c3'), 'Netflix', 186000, '2026-12-15'::date, 'monthly', true, false, null, pg_temp.sid('cat:Entertainment')),
  ((select id from _seed_owner), pg_temp.sid('c4'), 'Spotify', 55000, '2026-12-06'::date, 'monthly', true, true, '2026-12-06'::date, pg_temp.sid('cat:Entertainment')),
  ((select id from _seed_owner), pg_temp.sid('c5'), 'Phone installment (7/12)', 725000, '2026-12-10'::date, 'monthly', false, false, null, pg_temp.sid('cat:Debt & Installments')),
  ((select id from _seed_owner), pg_temp.sid('c6'), 'Health insurance premium', 1450000, '2026-12-28'::date, 'quarterly', false, false, null, pg_temp.sid('cat:Health')),
  ((select id from _seed_owner), pg_temp.sid('c7'), 'Domain & hosting', 480000, '2027-01-05'::date, 'yearly', true, false, null, pg_temp.sid('cat:Bills'));

insert into public.habits (owner_id, id, name, target, days, kind) values
  ((select id from _seed_owner), pg_temp.sid('h1'), 'Exercise 30 min', '30 min', array[0,1,3,5]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h2'), 'Read 20 min', '20 min', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h3'), 'Morning meditation', '10 min', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h4'), 'Evening journal', '1 entry', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h5'), 'Drink 2 L of water', '2 L', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h6'), 'Cut social media scrolling', 'Max. 60 min', array[0,1,2,3,4,5,6]::smallint[], 'reduce');

insert into public.habit_checkins (owner_id, habit_id, checkin_date, note, checked_at) values
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-12-11'::date, '', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-12-02'::date, '', '2026-12-02 07:30:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-30'::date, '', '2026-11-30 07:44:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-29'::date, '', '2026-11-29 07:51:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-27'::date, '', '2026-11-27 07:15:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-25'::date, '', '2026-11-25 07:29:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-23'::date, '', '2026-11-23 07:43:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-22'::date, '', '2026-11-22 07:50:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-20'::date, '', '2026-11-20 07:14:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-18'::date, '', '2026-11-18 07:28:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-15'::date, '', '2026-11-15 07:49:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h1'), '2026-11-13'::date, '', '2026-11-13 07:13:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-11'::date, 'Finished chapter 4, notes in Knowledge', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-10'::date, '', '2026-12-10 07:24:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-08'::date, '', '2026-12-08 07:38:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-06'::date, '', '2026-12-06 07:52:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-05'::date, '', '2026-12-05 07:59:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-03'::date, '', '2026-12-03 07:23:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-02'::date, '', '2026-12-02 07:30:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-01'::date, '', '2026-12-01 07:37:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-30'::date, '', '2026-11-30 07:44:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-28'::date, '', '2026-11-28 07:58:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-27'::date, '', '2026-11-27 07:15:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-26'::date, '', '2026-11-26 07:22:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-25'::date, '', '2026-11-25 07:29:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-23'::date, '', '2026-11-23 07:43:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-22'::date, '', '2026-11-22 07:50:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-21'::date, '', '2026-11-21 07:57:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-20'::date, '', '2026-11-20 07:14:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-18'::date, '', '2026-11-18 07:28:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-17'::date, '', '2026-11-17 07:35:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-16'::date, '', '2026-11-16 07:42:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-15'::date, '', '2026-11-15 07:49:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-11-13'::date, '', '2026-11-13 07:13:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-12'::date, '', '2026-12-12 07:10:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-11'::date, '', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-10'::date, '', '2026-12-10 07:24:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-08'::date, '', '2026-12-08 07:38:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-06'::date, '', '2026-12-06 07:52:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-05'::date, '', '2026-12-05 07:59:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-02'::date, '', '2026-12-02 07:30:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-12-01'::date, '', '2026-12-01 07:37:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-30'::date, '', '2026-11-30 07:44:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-29'::date, '', '2026-11-29 07:51:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-27'::date, '', '2026-11-27 07:15:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-26'::date, '', '2026-11-26 07:22:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-25'::date, '', '2026-11-25 07:29:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-24'::date, '', '2026-11-24 07:36:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-22'::date, '', '2026-11-22 07:50:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-21'::date, '', '2026-11-21 07:57:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-20'::date, '', '2026-11-20 07:14:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-19'::date, '', '2026-11-19 07:21:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-17'::date, '', '2026-11-17 07:35:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-16'::date, '', '2026-11-16 07:42:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-15'::date, '', '2026-11-15 07:49:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h3'), '2026-11-14'::date, '', '2026-11-14 07:56:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-11'::date, '', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-10'::date, '', '2026-12-10 07:24:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-08'::date, '', '2026-12-08 07:38:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-06'::date, '', '2026-12-06 07:52:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-03'::date, '', '2026-12-03 07:23:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-02'::date, '', '2026-12-02 07:30:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-12-01'::date, '', '2026-12-01 07:37:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-29'::date, '', '2026-11-29 07:51:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-28'::date, '', '2026-11-28 07:58:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-27'::date, '', '2026-11-27 07:15:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-26'::date, '', '2026-11-26 07:22:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-24'::date, '', '2026-11-24 07:36:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-23'::date, '', '2026-11-23 07:43:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-22'::date, '', '2026-11-22 07:50:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-21'::date, '', '2026-11-21 07:57:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-19'::date, '', '2026-11-19 07:21:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-18'::date, '', '2026-11-18 07:28:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-17'::date, '', '2026-11-17 07:35:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-16'::date, '', '2026-11-16 07:42:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-14'::date, '', '2026-11-14 07:56:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h4'), '2026-11-13'::date, '', '2026-11-13 07:13:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-12'::date, '', '2026-12-12 07:10:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-11'::date, '', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-10'::date, '', '2026-12-10 07:24:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-08'::date, '', '2026-12-08 07:38:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-06'::date, '', '2026-12-06 07:52:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-05'::date, '', '2026-12-05 07:59:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-03'::date, '', '2026-12-03 07:23:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-12-01'::date, '', '2026-12-01 07:37:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-30'::date, '', '2026-11-30 07:44:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-29'::date, '', '2026-11-29 07:51:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-28'::date, '', '2026-11-28 07:58:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-26'::date, '', '2026-11-26 07:22:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-25'::date, '', '2026-11-25 07:29:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-24'::date, '', '2026-11-24 07:36:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-23'::date, '', '2026-11-23 07:43:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-21'::date, '', '2026-11-21 07:57:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-20'::date, '', '2026-11-20 07:14:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-19'::date, '', '2026-11-19 07:21:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-18'::date, '', '2026-11-18 07:28:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-16'::date, '', '2026-11-16 07:42:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-15'::date, '', '2026-11-15 07:49:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-14'::date, '', '2026-11-14 07:56:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h5'), '2026-11-13'::date, '', '2026-11-13 07:13:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-11'::date, '', '2026-12-11 07:17:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-10'::date, '', '2026-12-10 07:24:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-09'::date, '', '2026-12-09 07:31:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-08'::date, '', '2026-12-08 07:38:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-07'::date, '', '2026-12-07 07:45:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-05'::date, '', '2026-12-05 07:59:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-04'::date, '', '2026-12-04 07:16:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-03'::date, '', '2026-12-03 07:23:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-12-02'::date, '', '2026-12-02 07:30:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-30'::date, '', '2026-11-30 07:44:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-29'::date, '', '2026-11-29 07:51:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-28'::date, '', '2026-11-28 07:58:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-27'::date, '', '2026-11-27 07:15:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-25'::date, '', '2026-11-25 07:29:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-24'::date, '', '2026-11-24 07:36:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-23'::date, '', '2026-11-23 07:43:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-22'::date, '', '2026-11-22 07:50:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-20'::date, '', '2026-11-20 07:14:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-19'::date, '', '2026-11-19 07:21:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-18'::date, '', '2026-11-18 07:28:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-17'::date, '', '2026-11-17 07:35:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-15'::date, '', '2026-11-15 07:49:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-14'::date, '', '2026-11-14 07:56:00+07'::timestamptz),
  ((select id from _seed_owner), pg_temp.sid('h6'), '2026-11-13'::date, '', '2026-11-13 07:13:00+07'::timestamptz);

insert into public.goals (owner_id, id, name, description, category, status, due_date, method, target_value, current_value, unit, linked_account_id) values
  ((select id from _seed_owner), pg_temp.sid('g1'), 'Emergency fund: 6× monthly expenses', 'Build a financial cushion covering 6 months of regular expenses.', 'Finance', 'active', '2027-06-30'::date, 'value', 60000000, null, 'Rp', pg_temp.sid('a4')),
  ((select id from _seed_owner), pg_temp.sid('g2'), 'Launch side product (MVP)', 'From research to the first paying user.', 'Career', 'active', '2027-03-31'::date, 'milestone', null, null, '', null),
  ((select id from _seed_owner), pg_temp.sid('g3'), 'Run 10 km without stopping', 'Gradually increase running distance each week.', 'Health', 'active', '2027-03-31'::date, 'value', 10, 7, 'km', null),
  ((select id from _seed_owner), pg_temp.sid('g4'), 'Learn Japanese (N5 level)', '', 'Learning', 'paused', '2027-09-30'::date, 'milestone', null, null, '', null),
  ((select id from _seed_owner), pg_temp.sid('g5'), 'Family trip to Japan', '', 'Family', 'planned', '2027-10-30'::date, 'milestone', null, null, '', null);

insert into public.milestones (owner_id, id, goal_id, title, due_date, done_at, sort_order) values
  ((select id from _seed_owner), pg_temp.sid('m1'), pg_temp.sid('g2'), 'Market research', '2026-11-05'::date, '2026-11-05 00:00:00+07'::timestamptz, 0),
  ((select id from _seed_owner), pg_temp.sid('m2'), pg_temp.sid('g2'), 'Clickable prototype', '2026-12-01'::date, '2026-12-01 00:00:00+07'::timestamptz, 1),
  ((select id from _seed_owner), pg_temp.sid('m3'), pg_temp.sid('g2'), 'Test with 10 users', '2026-12-28'::date, null, 2),
  ((select id from _seed_owner), pg_temp.sid('m4'), pg_temp.sid('g2'), 'Public release', '2027-02-15'::date, null, 3),
  ((select id from _seed_owner), pg_temp.sid('m5'), pg_temp.sid('g2'), 'First paying customer', '2027-03-31'::date, null, 4),
  ((select id from _seed_owner), pg_temp.sid('m6'), pg_temp.sid('g4'), 'Hiragana & katakana', '2026-10-15'::date, '2026-10-20 00:00:00+07'::timestamptz, 0),
  ((select id from _seed_owner), pg_temp.sid('m7'), pg_temp.sid('g4'), '500 basic vocabulary words', '2027-03-01'::date, null, 1),
  ((select id from _seed_owner), pg_temp.sid('m8'), pg_temp.sid('g4'), 'Take a practice test', '2027-08-01'::date, null, 2);

insert into public.goal_logs (owner_id, goal_id, log_date, text) values
  ((select id from _seed_owner), pg_temp.sid('g1'), '2026-12-05'::date, 'Balance increased by Rp 3,000,000 (transfer)'),
  ((select id from _seed_owner), pg_temp.sid('g2'), '2026-12-01'::date, 'Milestone "Clickable prototype" done'),
  ((select id from _seed_owner), pg_temp.sid('g3'), '2026-12-07'::date, 'Longest distance updated to 7 km'),
  ((select id from _seed_owner), pg_temp.sid('g4'), '2026-11-20'::date, 'Status changed to Paused');

insert into public.goal_task_links (owner_id, goal_id, notion_page_id) values
  ((select id from _seed_owner), pg_temp.sid('g2'), md5('lifloo-seed:notion:k3'));

insert into public.journal_entries (owner_id, id, entry_date, title, body, mood, tags) values
  ((select id from _seed_owner), pg_temp.sid('j1'), '2026-12-11'::date, 'A productive day', 'The client proposal draft is almost done and the afternoon workout felt easy. Need to be stricter about closing the laptop before 9 pm.', 4, array['work','gratitude']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j2'), '2026-12-10'::date, 'Tired but relieved', 'Tax return is halfway done. Short on sleep, so tomorrow starts earlier with no afternoon coffee.', 3, array['finance','health']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j3'), '2026-12-08'::date, 'Landing page project finished', 'The client is happy and payment came in. Celebrating with a simple family dinner.', 5, array['work','gratitude']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j4'), '2026-12-05'::date, 'Not enough sleep', 'Stayed up watching too long. Mood was low all day. Plan: screens off by 10:30 pm.', 2, array['health']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j5'), '2026-12-01'::date, 'Start of a new month', 'Drew up the December budget and set three priorities for the month: tax return, client proposal, emergency fund.', 4, array['review','finance']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j6'), '2026-11-29'::date, 'Weekly review', 'Reading habit is consistent; only 2 of 4 workouts done. Next week, schedule a Sunday morning run.', 3, array['review']::text[]);

insert into public.assets (owner_id, id, name, bought_on, price, warranty_until, next_service_date, next_service_title, estimated_value) values
  ((select id from _seed_owner), pg_temp.sid('s1'), 'Work laptop 14"', '2024-03-12'::date, 17500000, '2026-03-12'::date, '2027-01-10'::date, 'Clean fan & reapply thermal paste', 11000000),
  ((select id from _seed_owner), pg_temp.sid('s2'), 'Honda Vario 150 motorbike', '2022-08-20'::date, 24500000, '2024-08-20'::date, '2026-12-09'::date, 'Annual vehicle tax / registration', 17500000),
  ((select id from _seed_owner), pg_temp.sid('s3'), 'Two-door fridge', '2023-05-02'::date, 5200000, '2028-05-02'::date, '2027-05-02'::date, 'Check refrigerant & door seal', 4000000),
  ((select id from _seed_owner), pg_temp.sid('s4'), 'Mirrorless camera', '2025-01-18'::date, 14800000, '2027-01-18'::date, '2027-02-01'::date, 'Clean sensor', 12500000);

insert into public.health_logs (owner_id, kind, log_date, value, unit, label) values
  ((select id from _seed_owner), 'weight', '2026-11-14'::date, 69.2, 'kg', ''),
  ((select id from _seed_owner), 'weight', '2026-11-21'::date, 69, 'kg', ''),
  ((select id from _seed_owner), 'weight', '2026-11-28'::date, 68.8, 'kg', ''),
  ((select id from _seed_owner), 'weight', '2026-12-02'::date, 68.9, 'kg', ''),
  ((select id from _seed_owner), 'weight', '2026-12-07'::date, 68.6, 'kg', ''),
  ((select id from _seed_owner), 'weight', '2026-12-11'::date, 68.4, 'kg', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-06'::date, 7, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-07'::date, 6.5, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-08'::date, 7.5, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-09'::date, 5.5, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-10'::date, 7.2, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-11'::date, 7.8, 'jam', ''),
  ((select id from _seed_owner), 'sleep', '2026-12-12'::date, 7.3, 'jam', ''),
  ((select id from _seed_owner), 'water', '2026-12-12'::date, 1.6, 'liter', ''),
  ((select id from _seed_owner), 'exercise', '2026-12-11'::date, 35, 'min', 'Light run'),
  ((select id from _seed_owner), 'exercise', '2026-12-09'::date, 45, 'min', 'Strength training'),
  ((select id from _seed_owner), 'exercise', '2026-12-07'::date, 40, 'min', 'Run');

insert into public.agenda_items (owner_id, item_date, item_time, title, done) values
  ((select id from _seed_owner), '2026-12-12'::date, '08:00'::time, 'Morning routine', true),
  ((select id from _seed_owner), '2026-12-12'::date, '10:00'::time, 'Focus session: client proposal', false),
  ((select id from _seed_owner), '2026-12-12'::date, '13:00'::time, 'Personal admin', false),
  ((select id from _seed_owner), '2026-12-12'::date, '19:00'::time, 'Daily review', false),
  ((select id from _seed_owner), '2026-12-13'::date, '07:00'::time, 'Morning 5 km run', false),
  ((select id from _seed_owner), '2026-12-13'::date, '12:00'::time, 'Family lunch', false),
  ((select id from _seed_owner), '2026-12-14'::date, '10:00'::time, 'Client meeting (online)', false),
  ((select id from _seed_owner), '2026-12-14'::date, '16:00'::time, 'Send Q1 proposal', false),
  ((select id from _seed_owner), '2026-12-15'::date, '14:00'::time, 'AC technician visit', false),
  ((select id from _seed_owner), '2026-12-18'::date, '19:00'::time, 'Mom''s birthday dinner', false),
  ((select id from _seed_owner), '2026-12-20'::date, '09:00'::time, 'Weekly review', false),
  ((select id from _seed_owner), '2026-12-24'::date, '18:00'::time, 'Mass / family gathering', false);

insert into public.app_settings (owner_id, key, value) values
  ((select id from _seed_owner), 'prefs', '{"timezone":"Asia/Jakarta","dateFormat":"short","currency":"IDR","density":"nyaman","autosave":true,"backupSchedule":"mingguan","aiEnabled":false,"aiScope":{"tx":false,"task":false,"jr":false,"hab":false}}'::jsonb),
  ((select id from _seed_owner), 'widgets', '[{"id":"activity","on":true},{"id":"priority","on":true},{"id":"finance","on":true},{"id":"finhealth","on":true},{"id":"habits","on":true},{"id":"goals","on":true},{"id":"upcoming","on":true},{"id":"cal","on":true},{"id":"focus","on":true},{"id":"focusmode","on":true},{"id":"briefing","on":true},{"id":"inbox","on":true},{"id":"quote","on":true},{"id":"vision","on":true},{"id":"links","on":true},{"id":"values","on":true}]'::jsonb),
  ((select id from _seed_owner), 'top3', '{"day":[["d1","Send Q1 client proposal"],["d2","Finish tax return"],["d3","Run 5 km"]],"week":[["w1","Test prototype with 5 users"],["w2","Add to emergency fund"],["w3","Weekly review & plan for next week"]]}'::jsonb),
  ((select id from _seed_owner), 'focusRefs', '["d1"]'::jsonb),
  ((select id from _seed_owner), 'links', '[["ChatGPT","https://chatgpt.com"],["Google Calendar","https://calendar.google.com"],["Supabase","https://supabase.com"],["Google Gemini","https://gemini.google.com"],["n8n","https://n8n.io"],["YouTube","https://youtube.com"]]'::jsonb),
  ((select id from _seed_owner), 'financeHealth', '{"minDays":14,"billDays":14,"saveGood":20,"saveRisk":5,"emTarget":6,"emRisk":1,"budNear":80,"budPace":110,"projWatch":100,"projRisk":125,"cashGood":1.5,"cashRisk":1,"debtWatch":15,"debtRisk":35,"essWatch":60,"essRisk":75,"trendPct":25,"trendMin":100000}'::jsonb);

drop table _seed_owner;
