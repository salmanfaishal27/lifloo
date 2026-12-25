-- MCP langkah 1 (baca-saja). Terapkan SEBELUM mengaktifkan OAuth Server. Aman dijalankan ulang.
--
-- Access token OAuth Supabase sama kuatnya dengan sesi login biasa: tanpa ini pemegang token bisa
-- menulis langsung lewat Data API dan RPC, melewati server MCP. Kebijakan RESTRICTIVE di bawah
-- menolak semua INSERT/UPDATE/DELETE untuk token yang membawa klaim `client_id` (= token OAuth).
-- Sesi web tidak membawa klaim itu, jadi tidak terpengaruh. Tabel baru di masa depan wajib ikut
-- diberi kebijakan ini (diuji di supabase/tests/run-pglite.mjs).

-- Allowlist diperiksa ulang pada setiap permintaan MCP (tabelnya tidak terbaca oleh authenticated).
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owner_allowlist where email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

do $$
declare
  t text;
  c constant text := '((select auth.jwt() ->> ''client_id'') is null)';
begin
  for t in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop
    execute format('drop policy if exists oauth_ro_insert on public.%I', t);
    execute format('drop policy if exists oauth_ro_update on public.%I', t);
    execute format('drop policy if exists oauth_ro_delete on public.%I', t);
    execute format('create policy oauth_ro_insert on public.%I as restrictive for insert to authenticated with check %s', t, c);
    execute format('create policy oauth_ro_update on public.%I as restrictive for update to authenticated using %s', t, c);
    execute format('create policy oauth_ro_delete on public.%I as restrictive for delete to authenticated using %s', t, c);
  end loop;
end $$;
