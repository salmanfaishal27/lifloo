-- LIFLOO migrasi 2/5 — tabel keuangan. Rupiah = bigint (tanpa sen). Data keuangan: FK ON DELETE RESTRICT,
-- "hapus" = isi archived_at (hak DELETE dicabut di migrasi 5).

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  type text not null check (type in ('bank','cash','ewallet','savings','investment','other')),
  opening_balance bigint not null default 0,            -- boleh negatif (kartu kredit)
  opening_date date not null default public.jakarta_today(),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index if not exists accounts_name_active on public.accounts (owner_id, lower(name)) where archived_at is null;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('income','expense')),
  parent_id uuid references public.categories(id) on delete restrict,   -- 1 tingkat (subkategori)
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint categories_not_self_parent check (parent_id is null or parent_id <> id)
);
create unique index if not exists categories_name_active on public.categories
  (owner_id, kind, lower(name), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where archived_at is null;
create index if not exists categories_parent on public.categories (parent_id) where parent_id is not null;

-- Subkategori harus satu tingkat saja, satu pemilik, dan sejenis dengan induknya.
create or replace function public.categories_validate() returns trigger
language plpgsql set search_path = '' as $$
declare p public.categories;
begin
  if new.parent_id is not null then
    select * into p from public.categories where id = new.parent_id;
    if not found then raise exception 'Kategori induk tidak ditemukan.' using errcode = '23503'; end if;
    if p.parent_id is not null then raise exception 'Subkategori hanya satu tingkat.' using errcode = '23514'; end if;
    if p.kind <> new.kind then raise exception 'Jenis subkategori harus sama dengan induknya.' using errcode = '23514'; end if;
    if p.owner_id <> new.owner_id then raise exception 'Kategori induk milik pemilik lain.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists categories_validate_trg on public.categories;
create trigger categories_validate_trg before insert or update on public.categories
  for each row execute function public.categories_validate();

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  amount bigint not null check (amount > 0),
  due_date date not null,
  frequency text not null check (frequency in ('once','monthly','quarterly','yearly')),
  is_subscription boolean not null default false,
  paid boolean not null default false,
  paid_on date,
  category_id uuid references public.categories(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint bills_paid_consistent check ((paid and paid_on is not null) or (not paid and paid_on is null))
);
create index if not exists bills_due on public.bills (owner_id, due_date) where archived_at is null;

-- Utang/cicilan (FR-FIN-010, Should). Pembayaran = transaksi expense dengan debt_id.
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  direction text not null default 'owed_by_me' check (direction in ('owed_by_me','owed_to_me')),
  principal bigint not null check (principal > 0),
  installment_amount bigint check (installment_amount > 0),
  installment_count int check (installment_count > 0),
  due_day smallint check (due_day between 1 and 31),
  start_date date,
  status text not null default 'active' check (status in ('active','paid_off')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

-- Target tabungan (FR-FIN-011, Should). Kontribusi = transaksi dengan savings_goal_id.
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  target_amount bigint not null check (target_amount > 0),
  target_date date,
  account_id uuid references public.accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

-- Transfer = DUA baris (out + in) berbagi transfer_group_id; dibuat hanya lewat record_transfer().
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),         -- juga dapat dipakai klien sebagai idempotency key
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  tx_date date not null,
  type text not null check (type in ('income','expense','transfer')),
  account_id uuid not null references public.accounts(id) on delete restrict,
  category_id uuid references public.categories(id) on delete restrict,
  amount bigint not null check (amount > 0 and amount <= 1000000000000),   -- FR-FIN-013
  transfer_group_id uuid,
  transfer_direction text check (transfer_direction in ('out','in')),
  note text not null default '' check (length(note) <= 500),
  bill_id uuid references public.bills(id) on delete restrict,
  debt_id uuid references public.debts(id) on delete restrict,
  savings_goal_id uuid references public.savings_goals(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint tx_shape check (
    (type = 'transfer' and transfer_group_id is not null and transfer_direction is not null and category_id is null)
    or (type in ('income','expense') and transfer_group_id is null and transfer_direction is null and category_id is not null)
  )
);
create unique index if not exists tx_transfer_leg on public.transactions (transfer_group_id, transfer_direction)
  where transfer_group_id is not null;
create index if not exists tx_owner_date on public.transactions (owner_id, tx_date desc);
create index if not exists tx_account_date on public.transactions (account_id, tx_date desc);
create index if not exists tx_category_date on public.transactions (category_id, tx_date) where category_id is not null;
create index if not exists tx_bill on public.transactions (bill_id) where bill_id is not null;
create index if not exists tx_debt on public.transactions (debt_id) where debt_id is not null;
create index if not exists tx_savings on public.transactions (savings_goal_id) where savings_goal_id is not null;

-- Validasi lintas tabel: akun/kategori milik pemilik yang sama, akun aktif (saat insert),
-- jenis kategori cocok dengan jenis transaksi (FR-FIN-004).
create or replace function public.tx_validate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.accounts a where a.id = new.account_id and a.owner_id = new.owner_id) then
    raise exception 'Akun tidak ditemukan.' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' and exists (select 1 from public.accounts a where a.id = new.account_id and a.archived_at is not null) then
    raise exception 'Akun sudah diarsipkan.' using errcode = '23514';
  end if;
  if new.type in ('income','expense') and not exists
     (select 1 from public.categories c where c.id = new.category_id and c.kind = new.type and c.owner_id = new.owner_id) then
    raise exception 'Jenis kategori tidak cocok dengan jenis transaksi.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists tx_validate_trg on public.transactions;
create trigger tx_validate_trg before insert or update on public.transactions
  for each row execute function public.tx_validate();

-- Pasangan transfer harus utuh saat commit: tepat dua baris (out/in), akun berbeda,
-- nominal & tanggal sama, status arsip sama. Ditunda ke akhir transaksi agar kedua baris boleh disisipkan berurutan.
create or replace function public.tx_transfer_pair_guard() returns trigger
language plpgsql set search_path = '' as $$
declare n int; o record; i record;
begin
  if new.transfer_group_id is null then return null; end if;
  select count(*) into n from public.transactions where transfer_group_id = new.transfer_group_id;
  if n <> 2 then raise exception 'Transfer harus terdiri dari dua baris (keluar dan masuk).' using errcode = '23514'; end if;
  select * into o from public.transactions where transfer_group_id = new.transfer_group_id and transfer_direction = 'out';
  select * into i from public.transactions where transfer_group_id = new.transfer_group_id and transfer_direction = 'in';
  if o.id is null or i.id is null then raise exception 'Transfer harus punya sisi keluar dan masuk.' using errcode = '23514'; end if;
  if o.account_id = i.account_id then raise exception 'Akun asal dan tujuan harus berbeda.' using errcode = '23514'; end if;
  if o.amount <> i.amount or o.tx_date <> i.tx_date or (o.archived_at is null) <> (i.archived_at is null) then
    raise exception 'Kedua sisi transfer harus sama nominal, tanggal, dan status arsip.' using errcode = '23514';
  end if;
  return null;
end $$;
drop trigger if exists tx_transfer_pair_guard_trg on public.transactions;
create constraint trigger tx_transfer_pair_guard_trg after insert or update on public.transactions
  deferrable initially deferred for each row execute function public.tx_transfer_pair_guard();

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  period date not null check (period = date_trunc('month', period)::date),   -- tanggal 1 bulan itu
  category_id uuid not null references public.categories(id) on delete restrict,
  amount bigint not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index if not exists budgets_unique_active on public.budgets (owner_id, period, category_id) where archived_at is null;

create or replace function public.budgets_validate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.categories c where c.id = new.category_id and c.kind = 'expense' and c.owner_id = new.owner_id) then
    raise exception 'Anggaran hanya untuk kategori pengeluaran.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists budgets_validate_trg on public.budgets;
create trigger budgets_validate_trg before insert or update on public.budgets
  for each row execute function public.budgets_validate();
