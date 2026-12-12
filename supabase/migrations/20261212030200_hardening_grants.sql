-- LIFLOO migrasi 9 — hak akses (audit DB-006, DB-009). Aman dijalankan ulang; tidak mengubah data.
--
-- DB-006 (Low) backup_runs dapat ditulis klien.
--   Masalah : peran authenticated punya INSERT/UPDATE -> klien dapat memalsukan riwayat backup "ok".
--   Solusi  : cabut INSERT/UPDATE; policy diganti SELECT-only. Penulis sah = job backup (service_role, bypass RLS).
--   Regresi : tidak ada pemakai klien saat ini. CATATAN: menjalankan ulang HANYA migrasi 5 akan memberi
--             hak itu kembali; jalankan migrasi berurutan (migrasi ini berada setelahnya).
revoke insert, update on public.backup_runs from authenticated;
drop policy if exists backup_runs_owner on public.backup_runs;
drop policy if exists backup_runs_owner_read on public.backup_runs;
create policy backup_runs_owner_read on public.backup_runs
  for select to authenticated using (owner_id = (select auth.uid()));

-- DB-009 (Low) EXECUTE fungsi non-RPC terbuka untuk PUBLIC/anon.
--   Masalah : fungsi trigger dan jakarta_today() dapat dipanggil anon (memperluas permukaan RPC PostgREST).
--   Solusi  : cabut dari PUBLIC dan anon (anon dicabut eksplisit karena default ACL Supabase memberi grant langsung).
--             authenticated tetap boleh jakarta_today() karena dipakai sebagai default kolom accounts.opening_date.
--             Fungsi trigger tidak perlu EXECUTE saat trigger menyala (hanya dicek saat CREATE TRIGGER).
--   Regresi : rendah; diuji di PGlite. PERLU DIVERIFIKASI di Supabase staging (default ACL asli) - lihat supabase/README.md.
revoke execute on function public.jakarta_today() from public, anon;
grant execute on function public.jakarta_today() to authenticated, supabase_auth_admin;
do $$
declare f text;
begin
  foreach f in array array[
    'set_updated_at','categories_validate','tx_validate','tx_transfer_pair_guard',
    'budgets_validate','bills_validate','forbid_owner_change'
  ] loop
    execute format('revoke execute on function public.%I() from public, anon', f);
  end loop;
end $$;

-- service_role (job backup) tetap boleh memanggil semuanya (sama seperti migrasi 5; fungsi baru ikut tercakup).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
