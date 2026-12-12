-- LIFLOO migrasi 3/5 — habit, goals, jurnal, aset, kesehatan, agenda, pengaturan, riwayat backup.
-- TIDAK ADA tabel tasks/projects/inbox: tugas hidup hanya di Notion (keputusan pemilik).
-- Relasi tugas <-> goal disimpan di goal_task_links (merujuk ID halaman Notion).

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  target text not null default '',
  days smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(days) between 1 and 7 and days <@ array[0,1,2,3,4,5,6]::smallint[]),   -- 0 = Minggu
  kind text not null default 'build' check (kind in ('build','reduce')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

-- Check-in: dihapus (bukan diarsipkan) saat dibatalkan, jadi tidak ada archived_at.
create table if not exists public.habit_checkins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  habit_id uuid not null references public.habits(id) on delete restrict,
  checkin_date date not null,
  note text not null default '' check (length(note) <= 500),
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint habit_checkin_unique unique (habit_id, checkin_date)       -- FR-HAB-004: satu per habit per hari
);
create index if not exists habit_checkins_date on public.habit_checkins (owner_id, checkin_date desc);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  description text not null default '',
  category text not null default '',
  status text not null default 'planned' check (status in ('planned','active','paused','done','cancelled')),
  due_date date,
  method text not null check (method in ('milestone','value')),
  target_value numeric(18,2) check (target_value > 0),
  current_value numeric(18,2) check (current_value >= 0),
  unit text not null default '',
  linked_account_id uuid references public.accounts(id) on delete restrict,   -- nilai = saldo akun (dihitung)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint goals_value_needs_target check (method <> 'value' or target_value is not null)
);

create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  goal_id uuid not null references public.goals(id) on delete restrict,
  title text not null check (length(btrim(title)) > 0),
  due_date date,
  done_at timestamptz,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint milestones_goal_id_id unique (goal_id, id)        -- target FK komposit goal_task_links
);
create index if not exists milestones_goal on public.milestones (goal_id);

create table if not exists public.goal_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  goal_id uuid not null references public.goals(id) on delete restrict,
  log_date date not null,
  text text not null check (length(btrim(text)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists goal_logs_goal on public.goal_logs (goal_id, log_date desc);

-- Tautan goal/milestone -> halaman tugas di Notion (FR-TASK-006). Satu tugas paling banyak satu tautan.
-- notion_page_id: 32 heksadesimal huruf kecil TANPA tanda hubung (normalisasi di adapter).
-- Tidak ada FK ke Notion: tautan bisa yatim bila tugas dihapus di Notion (dibersihkan oleh job rekonsiliasi).
create table if not exists public.goal_task_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  goal_id uuid not null references public.goals(id) on delete restrict,
  milestone_id uuid,
  notion_page_id text not null check (notion_page_id ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goal_task_links_milestone_fk foreign key (goal_id, milestone_id)
    references public.milestones (goal_id, id) on delete restrict,   -- milestone harus milik goal yang sama
  constraint goal_task_links_task_unique unique (notion_page_id)
);
create index if not exists goal_task_links_goal on public.goal_task_links (goal_id);

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  entry_date date not null,
  title text not null default '',
  body text not null check (length(btrim(body)) > 0),
  mood smallint not null default 0 check (mood between 0 and 5),         -- 0 = belum diisi
  tags text[] not null default '{}',
  search tsvector generated always as (to_tsvector('simple', coalesce(title, '') || ' ' || body)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists journal_search on public.journal_entries using gin (search);
create index if not exists journal_date on public.journal_entries (owner_id, entry_date desc);


create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  bought_on date,
  price bigint check (price >= 0),
  warranty_until date,
  next_service_date date,
  next_service_title text not null default '',
  estimated_value bigint check (estimated_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

-- Kesehatan: satu tabel log (weight kg, sleep jam, water liter, exercise menit).
create table if not exists public.health_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  kind text not null check (kind in ('weight','sleep','water','exercise')),
  log_date date not null,
  value numeric(8,2) not null check (value >= 0),
  unit text not null default '',
  label text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists health_logs_kind_date on public.health_logs (owner_id, kind, log_date desc);

create table if not exists public.agenda_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  item_date date not null,
  item_time time,
  title text not null check (length(btrim(title)) > 0),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists agenda_date on public.agenda_items (owner_id, item_date) where archived_at is null;

create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  key text not null check (length(btrim(key)) > 0),
  value jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_settings_key_unique unique (owner_id, key)
);

-- Riwayat backup. Ditulis oleh job backup (kunci secret, melewati RLS) -> owner_id wajib diisi eksplisit.
create table if not exists public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  kind text not null check (kind in ('weekly','monthly','manual','restore_test')),
  status text not null check (status in ('running','ok','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  schema_version text,
  row_counts jsonb not null default '{}'::jsonb,
  notion_task_count int check (notion_task_count >= 0),
  checksum text,
  drive_file_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists backup_runs_started on public.backup_runs (owner_id, started_at desc);
