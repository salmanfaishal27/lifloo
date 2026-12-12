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

insert into public.accounts (owner_id, id, name, type, opening_balance, opening_date, sort_order, archived_at) values
  ((select id from _seed_owner), pg_temp.sid('a1'), 'BCA Utama', 'bank', 12500000, '2026-01-01', 0, null),
  ((select id from _seed_owner), pg_temp.sid('a2'), 'Dompet Tunai', 'cash', 850000, '2026-01-01', 1, null),
  ((select id from _seed_owner), pg_temp.sid('a3'), 'GoPay', 'ewallet', 325000, '2026-01-01', 2, null),
  ((select id from _seed_owner), pg_temp.sid('a4'), 'Dana Darurat (Jago)', 'savings', 20000000, '2026-01-01', 3, null),
  ((select id from _seed_owner), pg_temp.sid('a5'), 'Rekening Lama Mandiri', 'bank', 0, '2026-01-01', 4, now());

insert into public.categories (owner_id, id, name, kind, parent_id, sort_order) values
  ((select id from _seed_owner), pg_temp.sid('cat:Makan & Minum'), 'Makan & Minum', 'expense', null, 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Transportasi'), 'Transportasi', 'expense', null, 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Tagihan'), 'Tagihan', 'expense', null, 2),
  ((select id from _seed_owner), pg_temp.sid('cat:Hiburan'), 'Hiburan', 'expense', null, 3),
  ((select id from _seed_owner), pg_temp.sid('cat:Belanja'), 'Belanja', 'expense', null, 4),
  ((select id from _seed_owner), pg_temp.sid('cat:Kesehatan'), 'Kesehatan', 'expense', null, 5),
  ((select id from _seed_owner), pg_temp.sid('cat:Gaji'), 'Gaji', 'income', null, 6),
  ((select id from _seed_owner), pg_temp.sid('cat:Freelance'), 'Freelance', 'income', null, 7),
  ((select id from _seed_owner), pg_temp.sid('cat:Lainnya'), 'Lainnya', 'income', null, 8);

insert into public.categories (owner_id, id, name, kind, parent_id, sort_order) values
  ((select id from _seed_owner), pg_temp.sid('cat:Makan & Minum/Restoran'), 'Restoran', 'expense', pg_temp.sid('cat:Makan & Minum'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Makan & Minum/Belanja dapur'), 'Belanja dapur', 'expense', pg_temp.sid('cat:Makan & Minum'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Transportasi/BBM'), 'BBM', 'expense', pg_temp.sid('cat:Transportasi'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Transportasi/Ojek online'), 'Ojek online', 'expense', pg_temp.sid('cat:Transportasi'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Transportasi/Parkir'), 'Parkir', 'expense', pg_temp.sid('cat:Transportasi'), 2),
  ((select id from _seed_owner), pg_temp.sid('cat:Tagihan/Listrik'), 'Listrik', 'expense', pg_temp.sid('cat:Tagihan'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Tagihan/Internet'), 'Internet', 'expense', pg_temp.sid('cat:Tagihan'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Tagihan/Pulsa'), 'Pulsa', 'expense', pg_temp.sid('cat:Tagihan'), 2),
  ((select id from _seed_owner), pg_temp.sid('cat:Hiburan/Streaming'), 'Streaming', 'expense', pg_temp.sid('cat:Hiburan'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Hiburan/Wisata'), 'Wisata', 'expense', pg_temp.sid('cat:Hiburan'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Belanja/Pakaian'), 'Pakaian', 'expense', pg_temp.sid('cat:Belanja'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Belanja/Rumah tangga'), 'Rumah tangga', 'expense', pg_temp.sid('cat:Belanja'), 1),
  ((select id from _seed_owner), pg_temp.sid('cat:Kesehatan/Obat'), 'Obat', 'expense', pg_temp.sid('cat:Kesehatan'), 0),
  ((select id from _seed_owner), pg_temp.sid('cat:Kesehatan/Dokter'), 'Dokter', 'expense', pg_temp.sid('cat:Kesehatan'), 1);

insert into public.budgets (owner_id, period, category_id, amount) values
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Makan & Minum'), 2500000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Transportasi'), 800000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Tagihan'), 1800000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Hiburan'), 250000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Belanja'), 250000),
  ((select id from _seed_owner), '2026-12-01'::date, pg_temp.sid('cat:Kesehatan'), 400000);

insert into public.transactions (owner_id, id, tx_date, type, account_id, category_id, amount, transfer_group_id, transfer_direction, note) values
  ((select id from _seed_owner), pg_temp.sid('t1'), '2026-12-01'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Gaji'), 18500000, null, null, 'Gaji Desember'),
  ((select id from _seed_owner), pg_temp.sid('t2'), '2026-12-02'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Makan & Minum/Restoran'), 85000, null, null, 'Makan siang tim'),
  ((select id from _seed_owner), pg_temp.sid('t3'), '2026-12-02'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Makan & Minum/Belanja dapur'), 412000, null, null, 'Belanja mingguan'),
  ((select id from _seed_owner), pg_temp.sid('t4'), '2026-12-03'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Tagihan/Listrik'), 350000, null, null, 'Token listrik'),
  ((select id from _seed_owner), pg_temp.sid('t5'), '2026-12-03'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Tagihan/Internet'), 385000, null, null, 'Internet bulanan'),
  ((select id from _seed_owner), pg_temp.sid('t6'), '2026-12-04'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Transportasi/Ojek online'), 120000, null, null, 'Ojek ke kantor klien'),
  ((select id from _seed_owner), pg_temp.sid('t7:out'), '2026-12-05'::date, 'transfer', pg_temp.sid('a1'), null, 3000000, pg_temp.sid('tg:t7'), 'out', 'Setor dana darurat'),
  ((select id from _seed_owner), pg_temp.sid('t7:in'), '2026-12-05'::date, 'transfer', pg_temp.sid('a4'), null, 3000000, pg_temp.sid('tg:t7'), 'in', 'Setor dana darurat'),
  ((select id from _seed_owner), pg_temp.sid('t8'), '2026-12-05'::date, 'expense', pg_temp.sid('a2'), pg_temp.sid('cat:Makan & Minum/Restoran'), 186000, null, null, 'Makan malam keluarga'),
  ((select id from _seed_owner), pg_temp.sid('t9'), '2026-12-06'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Hiburan/Streaming'), 55000, null, null, 'Langganan musik'),
  ((select id from _seed_owner), pg_temp.sid('t10'), '2026-12-07'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Belanja/Pakaian'), 298000, null, null, 'Kemeja kerja'),
  ((select id from _seed_owner), pg_temp.sid('t11'), '2026-12-08'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Kesehatan/Dokter'), 240000, null, null, 'Konsultasi dokter umum'),
  ((select id from _seed_owner), pg_temp.sid('t12'), '2026-12-08'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Freelance'), 2750000, null, null, 'Proyek landing page'),
  ((select id from _seed_owner), pg_temp.sid('t13'), '2026-12-09'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Transportasi/BBM'), 175000, null, null, 'BBM motor'),
  ((select id from _seed_owner), pg_temp.sid('t14'), '2026-12-10'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Makan & Minum/Belanja dapur'), 460000, null, null, 'Belanja mingguan'),
  ((select id from _seed_owner), pg_temp.sid('t15'), '2026-12-11'::date, 'expense', pg_temp.sid('a3'), pg_temp.sid('cat:Makan & Minum/Restoran'), 98000, null, null, 'Kopi & makan siang'),
  ((select id from _seed_owner), pg_temp.sid('t16'), '2026-12-11'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Hiburan/Wisata'), 150000, null, null, 'Tiket pameran'),
  ((select id from _seed_owner), pg_temp.sid('t17'), '2026-11-01'::date, 'income', pg_temp.sid('a1'), pg_temp.sid('cat:Gaji'), 18500000, null, null, 'Gaji November'),
  ((select id from _seed_owner), pg_temp.sid('t18'), '2026-11-04'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Belanja/Rumah tangga'), 1050000, null, null, 'Perlengkapan rumah'),
  ((select id from _seed_owner), pg_temp.sid('t19'), '2026-11-12'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Makan & Minum/Belanja dapur'), 2100000, null, null, 'Belanja bulanan'),
  ((select id from _seed_owner), pg_temp.sid('t20'), '2026-11-20'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Tagihan/Listrik'), 1250000, null, null, 'Listrik & internet'),
  ((select id from _seed_owner), pg_temp.sid('t21'), '2026-11-24'::date, 'expense', pg_temp.sid('a1'), pg_temp.sid('cat:Transportasi/BBM'), 640000, null, null, 'BBM & parkir');

insert into public.bills (owner_id, id, name, amount, due_date, frequency, is_subscription, paid, paid_on) values
  ((select id from _seed_owner), pg_temp.sid('c1'), 'Listrik PLN (pascabayar)', 350000, '2026-12-20'::date, 'monthly', false, false, null),
  ((select id from _seed_owner), pg_temp.sid('c2'), 'Internet rumah', 385000, '2026-12-03'::date, 'monthly', false, true, '2026-12-03'::date),
  ((select id from _seed_owner), pg_temp.sid('c3'), 'Netflix', 186000, '2026-12-15'::date, 'monthly', true, false, null),
  ((select id from _seed_owner), pg_temp.sid('c4'), 'Spotify', 55000, '2026-12-06'::date, 'monthly', true, true, '2026-12-06'::date),
  ((select id from _seed_owner), pg_temp.sid('c5'), 'Cicilan ponsel (7/12)', 725000, '2026-12-10'::date, 'monthly', false, false, null),
  ((select id from _seed_owner), pg_temp.sid('c6'), 'Premi asuransi kesehatan', 1450000, '2026-12-28'::date, 'quarterly', false, false, null),
  ((select id from _seed_owner), pg_temp.sid('c7'), 'Domain & hosting', 480000, '2027-01-05'::date, 'yearly', true, false, null);

insert into public.habits (owner_id, id, name, target, days, kind) values
  ((select id from _seed_owner), pg_temp.sid('h1'), 'Olahraga 30 menit', '30 menit', array[0,1,3,5]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h2'), 'Baca buku 20 menit', '20 menit', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h3'), 'Meditasi pagi', '10 menit', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h4'), 'Jurnal malam', '1 entri', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h5'), 'Minum 2 liter air', '2 liter', array[0,1,2,3,4,5,6]::smallint[], 'build'),
  ((select id from _seed_owner), pg_temp.sid('h6'), 'Kurangi scroll medsos', 'Maks. 60 menit', array[0,1,2,3,4,5,6]::smallint[], 'reduce');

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
  ((select id from _seed_owner), pg_temp.sid('h2'), '2026-12-11'::date, 'Selesai bab 4, catatan di Knowledge', '2026-12-11 07:17:00+07'::timestamptz),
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
  ((select id from _seed_owner), pg_temp.sid('g1'), 'Dana darurat 6× pengeluaran bulanan', 'Menyiapkan bantalan keuangan untuk 6 bulan pengeluaran rutin.', 'Keuangan', 'active', '2027-06-30'::date, 'value', 60000000, null, 'Rp', pg_temp.sid('a4')),
  ((select id from _seed_owner), pg_temp.sid('g2'), 'Luncurkan produk sampingan (MVP)', 'Dari riset sampai pengguna berbayar pertama.', 'Karier', 'active', '2027-03-31'::date, 'milestone', null, null, '', null),
  ((select id from _seed_owner), pg_temp.sid('g3'), 'Lari 10 km tanpa berhenti', 'Meningkatkan jarak lari bertahap setiap pekan.', 'Kesehatan', 'active', '2027-03-31'::date, 'value', 10, 7, 'km', null),
  ((select id from _seed_owner), pg_temp.sid('g4'), 'Belajar bahasa Jepang (setara N5)', '', 'Belajar', 'paused', '2027-09-30'::date, 'milestone', null, null, '', null),
  ((select id from _seed_owner), pg_temp.sid('g5'), 'Liburan keluarga ke Jepang', '', 'Keluarga', 'planned', '2027-10-30'::date, 'milestone', null, null, '', null);

insert into public.milestones (owner_id, id, goal_id, title, due_date, done_at, sort_order) values
  ((select id from _seed_owner), pg_temp.sid('m1'), pg_temp.sid('g2'), 'Riset pasar', '2026-11-05'::date, '2026-11-05 00:00:00+07'::timestamptz, 0),
  ((select id from _seed_owner), pg_temp.sid('m2'), pg_temp.sid('g2'), 'Prototipe klik', '2026-12-01'::date, '2026-12-01 00:00:00+07'::timestamptz, 1),
  ((select id from _seed_owner), pg_temp.sid('m3'), pg_temp.sid('g2'), 'Uji dengan 10 pengguna', '2026-12-28'::date, null, 2),
  ((select id from _seed_owner), pg_temp.sid('m4'), pg_temp.sid('g2'), 'Rilis publik', '2027-02-15'::date, null, 3),
  ((select id from _seed_owner), pg_temp.sid('m5'), pg_temp.sid('g2'), 'Pelanggan berbayar pertama', '2027-03-31'::date, null, 4),
  ((select id from _seed_owner), pg_temp.sid('m6'), pg_temp.sid('g4'), 'Hiragana & katakana', '2026-10-15'::date, '2026-10-20 00:00:00+07'::timestamptz, 0),
  ((select id from _seed_owner), pg_temp.sid('m7'), pg_temp.sid('g4'), '500 kosakata dasar', '2027-03-01'::date, null, 1),
  ((select id from _seed_owner), pg_temp.sid('m8'), pg_temp.sid('g4'), 'Ikut tes percobaan', '2027-08-01'::date, null, 2);

insert into public.goal_logs (owner_id, goal_id, log_date, text) values
  ((select id from _seed_owner), pg_temp.sid('g1'), '2026-12-05'::date, 'Saldo bertambah Rp 3.000.000 (transfer)'),
  ((select id from _seed_owner), pg_temp.sid('g2'), '2026-12-01'::date, 'Milestone "Prototipe klik" selesai'),
  ((select id from _seed_owner), pg_temp.sid('g3'), '2026-12-07'::date, 'Jarak terjauh diperbarui ke 7 km'),
  ((select id from _seed_owner), pg_temp.sid('g4'), '2026-11-20'::date, 'Status diubah ke Dijeda');

insert into public.goal_task_links (owner_id, goal_id, notion_page_id) values
  ((select id from _seed_owner), pg_temp.sid('g2'), md5('lifloo-seed:notion:k3'));

insert into public.journal_entries (owner_id, id, entry_date, title, body, mood, tags) values
  ((select id from _seed_owner), pg_temp.sid('j1'), '2026-12-11'::date, 'Hari yang produktif', 'Draf proposal klien hampir selesai dan olahraga sore terasa ringan. Perlu lebih disiplin menutup laptop sebelum jam 9 malam.', 4, array['kerja','syukur']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j2'), '2026-12-10'::date, 'Capek tapi lega', 'Laporan pajak sudah setengah jalan. Tidur kurang, jadi besok mulai lebih pagi dan skip kopi sore.', 3, array['keuangan','kesehatan']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j3'), '2026-12-08'::date, 'Proyek landing page selesai', 'Klien puas dan pembayaran masuk. Rayakan dengan makan malam sederhana bersama keluarga.', 5, array['kerja','syukur']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j4'), '2026-12-05'::date, 'Kurang tidur', 'Begadang karena menonton terlalu lama. Mood turun sepanjang hari. Rencana: layar mati jam 22.30.', 2, array['kesehatan']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j5'), '2026-12-01'::date, 'Awal bulan baru', 'Menyusun anggaran Desember dan menetapkan tiga prioritas bulan ini: SPT, proposal klien, dana darurat.', 4, array['review','keuangan']::text[]),
  ((select id from _seed_owner), pg_temp.sid('j6'), '2026-11-29'::date, 'Review mingguan', 'Habit baca konsisten, olahraga baru 2 dari 4 sesi. Pekan depan jadwalkan lari pagi hari Minggu.', 3, array['review']::text[]);

insert into public.assets (owner_id, id, name, bought_on, price, warranty_until, next_service_date, next_service_title, estimated_value) values
  ((select id from _seed_owner), pg_temp.sid('s1'), 'Laptop kerja 14"', '2024-03-12'::date, 17500000, '2026-03-12'::date, '2027-01-10'::date, 'Bersihkan kipas & pasta termal', 11000000),
  ((select id from _seed_owner), pg_temp.sid('s2'), 'Sepeda motor Vario 150', '2022-08-20'::date, 24500000, '2024-08-20'::date, '2026-12-09'::date, 'Pajak/STNK tahunan', 17500000),
  ((select id from _seed_owner), pg_temp.sid('s3'), 'Kulkas 2 pintu', '2023-05-02'::date, 5200000, '2028-05-02'::date, '2027-05-02'::date, 'Cek freon & seal pintu', 4000000),
  ((select id from _seed_owner), pg_temp.sid('s4'), 'Kamera mirrorless', '2025-01-18'::date, 14800000, '2027-01-18'::date, '2027-02-01'::date, 'Bersihkan sensor', 12500000);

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
  ((select id from _seed_owner), 'exercise', '2026-12-11'::date, 35, 'menit', 'Lari ringan'),
  ((select id from _seed_owner), 'exercise', '2026-12-09'::date, 45, 'menit', 'Latihan beban'),
  ((select id from _seed_owner), 'exercise', '2026-12-07'::date, 40, 'menit', 'Lari');

insert into public.agenda_items (owner_id, item_date, item_time, title, done) values
  ((select id from _seed_owner), '2026-12-12'::date, '08:00'::time, 'Rutinitas pagi', true),
  ((select id from _seed_owner), '2026-12-12'::date, '10:00'::time, 'Sesi kerja fokus: proposal klien', false),
  ((select id from _seed_owner), '2026-12-12'::date, '13:00'::time, 'Administrasi pribadi', false),
  ((select id from _seed_owner), '2026-12-12'::date, '19:00'::time, 'Review harian', false),
  ((select id from _seed_owner), '2026-12-13'::date, '07:00'::time, 'Lari pagi 5 km', false),
  ((select id from _seed_owner), '2026-12-13'::date, '12:00'::time, 'Makan siang keluarga', false),
  ((select id from _seed_owner), '2026-12-14'::date, '10:00'::time, 'Rapat klien (daring)', false),
  ((select id from _seed_owner), '2026-12-14'::date, '16:00'::time, 'Kirim proposal Q1', false),
  ((select id from _seed_owner), '2026-12-15'::date, '14:00'::time, 'Teknisi servis AC datang', false),
  ((select id from _seed_owner), '2026-12-18'::date, '19:00'::time, 'Makan malam ulang tahun Ibu', false),
  ((select id from _seed_owner), '2026-12-20'::date, '09:00'::time, 'Review mingguan', false),
  ((select id from _seed_owner), '2026-12-24'::date, '18:00'::time, 'Misa/kumpul keluarga', false);

insert into public.app_settings (owner_id, key, value) values
  ((select id from _seed_owner), 'prefs', '{"timezone":"Asia/Jakarta","dateFormat":"short","currency":"IDR","density":"nyaman","autosave":true,"backupSchedule":"mingguan","aiEnabled":false,"aiScope":{"tx":false,"task":false,"jr":false,"hab":false}}'::jsonb),
  ((select id from _seed_owner), 'widgets', '[{"id":"activity","on":true},{"id":"priority","on":true},{"id":"finance","on":true},{"id":"habits","on":true},{"id":"goals","on":true},{"id":"upcoming","on":true},{"id":"cal","on":true},{"id":"focus","on":true},{"id":"focusmode","on":true},{"id":"briefing","on":true},{"id":"inbox","on":true},{"id":"quote","on":true},{"id":"vision","on":true},{"id":"links","on":true},{"id":"values","on":true}]'::jsonb),
  ((select id from _seed_owner), 'top3', '{"day":[["d1","Kirim proposal klien Q1"],["d2","Selesaikan SPT"],["d3","Lari 5 km"]],"week":[["w1","Uji prototipe dengan 5 pengguna"],["w2","Setor dana darurat tambahan"],["w3","Review mingguan & rencana pekan depan"]]}'::jsonb),
  ((select id from _seed_owner), 'focusRefs', '["d1"]'::jsonb),
  ((select id from _seed_owner), 'links', '[["ChatGPT","https://chatgpt.com"],["Google Agenda","https://calendar.google.com"],["Supabase","https://supabase.com"],["Google Gemini","https://gemini.google.com"],["n8n","https://n8n.io"],["YouTube","https://youtube.com"]]'::jsonb);

drop table _seed_owner;
