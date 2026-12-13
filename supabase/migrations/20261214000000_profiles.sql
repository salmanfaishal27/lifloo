-- LIFLOO migrasi 12 — profil pemilik (nama tampilan dari database, bukan teks tetap di aplikasi).
-- Idempoten dan aditif: hanya membuat tabel baru + satu baris seed. TIDAK mengubah email, id auth, owner_id,
-- atau tabel/policy yang sudah ada. Tidak ada DROP TABLE / TRUNCATE / DELETE.

create table if not exists public.profiles (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Owner-only: select / insert / update. Tidak ada policy delete (dan hak delete dicabut di bawah).
drop policy if exists profiles_select_owner on public.profiles;
create policy profiles_select_owner on public.profiles
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists profiles_insert_owner on public.profiles;
create policy profiles_insert_owner on public.profiles
  for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists profiles_update_owner on public.profiles;
create policy profiles_update_owner on public.profiles
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- updated_at otomatis + owner_id tak bisa diubah (fungsi dari migrasi sebelumnya).
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists profiles_forbid_owner_change on public.profiles;
create trigger profiles_forbid_owner_change before update on public.profiles
  for each row execute function public.forbid_owner_change();

-- Hak: anon tidak boleh menyentuh apa pun; pengguna login hanya baca/tambah/ubah (tanpa hapus).
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

-- Seed idempoten: satu baris untuk pemilik (pengguna tertua). Tidak menimpa baris yang sudah ada.
insert into public.profiles (owner_id, display_name)
select id, 'Salman Faishal' from auth.users order by created_at nulls last, id limit 1
on conflict (owner_id) do nothing;
