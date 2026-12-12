-- LIFLOO migrasi 1/5 — fungsi bantu + allowlist satu email (hook "Before User Created").
-- Aman dijalankan ulang (create or replace / if not exists).
-- TIDAK ada alamat email di berkas ini: pemilik mengisi tabel owner_allowlist sendiri (lihat supabase/README.md).

-- Pemicu updated_at (dipasang ke semua tabel di migrasi 5).
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- "Hari ini" menurut Asia/Jakarta, terlepas dari zona waktu server (UTC di Supabase).
create or replace function public.jakarta_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Jakarta')::date
$$;

-- Allowlist: tepat satu baris yang diisi pemilik saat setup. Disimpan huruf kecil.
create table if not exists public.owner_allowlist (
  email text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  created_at timestamptz not null default now()
);
alter table public.owner_allowlist enable row level security;

-- Hanya satu baris yang boleh ada (single-user).
create unique index if not exists owner_allowlist_single on public.owner_allowlist ((true));

-- Hanya layanan Auth yang boleh membaca; peran aplikasi tidak punya akses sama sekali.
revoke all on public.owner_allowlist from public, anon, authenticated;
grant select on public.owner_allowlist to supabase_auth_admin;
drop policy if exists allowlist_auth_admin_read on public.owner_allowlist;
create policy allowlist_auth_admin_read on public.owner_allowlist
  for select to supabase_auth_admin using (true);

-- Hook Before User Created: tolak semua email di luar allowlist. Gagal-tertutup:
-- bila tabel kosong atau email kosong, pendaftaran ditolak.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(event->'user'->>'email', '')));
begin
  if v_email <> '' and exists (select 1 from public.owner_allowlist where email = v_email) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'message', 'Pendaftaran tidak diizinkan.', 'http_code', 403));
end $$;

grant usage on schema public to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- Keep-alive ringan untuk proyek Free (dipanggil harian oleh GitHub Actions).
-- Membaca satu baris tabel tetapi hanya mengembalikan waktu server; tidak membocorkan data.
create or replace function public.keepalive() returns timestamptz
language plpgsql security definer stable set search_path = '' as $$
begin
  perform 1 from public.owner_allowlist limit 1;
  return now();
end $$;
revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
