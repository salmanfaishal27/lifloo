# LIFLOO — Arsitektur Data v2 (Supabase + Cloudflare, backup ke Google Sheets/Drive, Notion untuk Knowledge)

> Status: **Draft v2.0 — dokumen desain, bukan kode.** Branch `develop`. Menggantikan v1 (Notion + Google Sheets).
> Rujukan: `docs/LIFLOO_Product_Foundation_v1.0.docx` (3.5 UX, 3.6 NFR, 3.7 MVP, 4.2 FRS, 4.3 validasi, 4.6 keputusan terbuka), `docs/IMPLEMENTATION-STATUS.md`, kode `lib/` (domain, repositories, adapters/memory, container).
> Konteks: aplikasi single-user, web responsif + PWA, Next.js 15 + Tailwind 4, Bahasa Indonesia, IDR.
> Tanggal verifikasi dokumentasi resmi: **2026-12-12** (lihat §9 dan §5). Butir yang tidak bisa diverifikasi ditandai **⚠ belum terverifikasi**.

**Keputusan pemilik (final):** database = **Supabase (Postgres)**; deployment = **Cloudflare**. Pemilik menyerahkan peran Google Drive/Sheets (kuota besar, gratis) dan Notion (gratis) kepada rekomendasi. Semua yang bertanda 🟡 adalah **usulan yang bisa diubah pemilik**.

> **Rahasia:** dokumen ini hanya menyebut *nama* variabel dan *lokasi* penyimpanan. Nilai kunci/token tidak pernah ditulis di dokumen, kode, commit, atau chat; masuk langsung ke pengaturan env (§4.4).

---

## 0. Ringkasan keputusan desain & perubahan dari v1

**Inti v2:** Supabase menjadi **satu-satunya sumber kebenaran** untuk data terstruktur. Google Sheets/Drive = **backup + salinan baca + pelaporan + impor**, bukan sumber kebenaran. Notion = **Knowledge/Growth** (teks panjang) + opsional **cermin satu arah** papan tugas. Dengan begitu tidak ada dual-write dan seluruh masalah "tanpa transaksi" di v1 (§5 lama) hilang.

| # | Topik | v1 | v2 | Alasan |
|---|---|---|---|---|
| 1 | Keuangan | Google Sheets | **Supabase** (`bigint` rupiah, FK, constraint) | Transaksi atomik, integritas, agregasi SQL |
| 2 | Tugas/proyek/inbox | Notion (final) | **Supabase**; cermin satu arah ke Notion (opsional) | Relasi ke Goals, "terlambat", dashboard di SQL; lihat §1.2 |
| 3 | Habits, Goals, Health, Assets, Bills, Settings | Sheets | **Supabase** | Sama |
| 4 | Journal | Notion | **Supabase** | Sangat pribadi, dicari dari aplikasi (FTS), tanpa pihak ketiga |
| 5 | Knowledge, Growth | Notion | **Notion** (tetap) | Teks panjang, tag, tautan |
| 6 | Sheets | Penyimpanan keuangan | **Backup terjadwal + salinan baca + impor** | Bukan sumber kebenaran |
| 7 | Transfer | Append dua baris + `_ops_log` + rekonsiliasi | **RPC Postgres satu transaksi** | Atomik native |
| 8 | Auth | Auth.js + Google, sesi JWT | **Supabase Auth + Google**, allowlist 1 email (hook + RLS) | Terintegrasi dengan RLS |
| 9 | Hosting | Belum diputuskan | **Cloudflare** (adapter OpenNext; lihat §5 — rekomendasi berbeda dari "Pages") | Temuan verifikasi §5 |
| 10 | Rahasia di server | Token Notion + service account Sheets di aplikasi | Aplikasi hanya memegang kunci **publishable** (+ `NOTION_TOKEN`); kunci **secret** & Google hanya di job backup | Hak minimum |
| 11 | Cron/backup | Endpoint `CRON_SECRET` | **GitHub Actions terjadwal** (job Node), bukan Worker | CPU Worker gratis 10 ms |
| 12 | Migrasi ke Postgres (v1 §10.2) | Rencana masa depan | Sudah jadi arsitektur; rencana keluar baru = ekspor Postgres (§10.3) | |
| 13 | Skala | Partisi tab Sheets, cache TTL | Indeks SQL; cache Next tetap | |
| 14 | Batas Sheets | 10 juta sel (v1) | **20 juta sel / 100 MB** per file menurut bantuan Drive 2026-12-12 | Verifikasi |
| 15 | Kuota API | Notion/Sheets di jalur utama | Notion hanya Knowledge/mirror; Sheets hanya job harian | Beban turun |

Yang **dipertahankan** dari v1: prinsip repository (UI hanya mengenal antarmuka), rupiah bilangan bulat, soft-delete/arsip, UI tidak optimistis untuk uang, validasi ganda (klien+server), zona waktu `Asia/Jakarta`, tak ada data ke AI tanpa izin, ekspor CSV/JSON, uji restore berkala.

---

## 1. Peta modul → penyimpanan

| Modul (menu UI) | Penyimpanan | Status | Catatan |
|---|---|---|---|
| Finance: akun, transaksi, kategori, anggaran | **Supabase** | ✅ Final (keputusan DB) | |
| Finance: utang/cicilan, tabungan (FR-FIN-010/011, Should) | Supabase | 🟡 | Tabel lanjutan (migrasi 0004) |
| Tagihan/langganan (Bills) | Supabase | 🟡 | |
| Activities: tugas, proyek (pekerjaan termasuk) | **Supabase** + cermin opsional ke Notion | 🟡 | §1.2 |
| Inbox, Agenda | Supabase | 🟡 | `inbox_items`, `agenda_items` |
| Habits + check-in | Supabase | 🟡 | Unik per habit+tanggal (FR-HAB-004) |
| Goals + milestone | Supabase | 🟡 | Relasi FK dengan tugas (FR-TASK-006) |
| Journal | **Supabase** | 🟡 | Pribadi + pencarian (FTS) |
| Knowledge (catatan, ide, referensi, tag; FR-KNOW) | **Notion** | 🟡 | `NoteRepository` |
| Growth (rencana belajar/karier) | **Notion** | 🟡 | `GrowthRepository` (skills, lamaran) |
| Health, Assets | Supabase | 🟡 | |
| Settings/preferensi, riwayat backup | Supabase (`app_settings`, `backup_runs`) | 🟡 | Tema/kepadatan per-perangkat boleh `localStorage` |
| Insights | — (turunan) | ✅ | Dihitung dari modul lain |
| Backup, salinan baca, laporan manual, impor Excel lama | **Google Sheets/Drive** | 🟡 | §8 |
| Sesi login | Supabase Auth (cookie `sb-<ref>-auth-token`) | ✅ | §4 |

**Prinsip:** (1) data inti hanya hidup di **satu** tempat (Supabase); (2) Sheets/Notion-mirror selalu salinan turunan yang boleh dibangun ulang; (3) tak ada dual-write dua arah; (4) akses lewat `lib/repositories` sehingga pemetaan bisa diubah per modul.

### 1.1 Peran Google Sheets/Drive (usulan)
(a) **Backup**: ekspor terjadwal semua tabel ke JSON/CSV bertanggal + mirror Spreadsheet; (b) **pelaporan dan analisis manual** pemilik (pivot, grafik) pada salinan baca-saja; (c) **tempat impor** data lama dari Excel pemilik (pemilik mengisi tab `import_*` → skrip impor memvalidasi → Supabase). Uji kewajaran: kuota Drive besar dan gratis cocok untuk arsip; Sheets API (300 baca + 300 tulis/menit/proyek, §9) cukup karena hanya dipakai job harian; batas sel 20 juta aman untuk satu pengguna. Sheets **tidak** dipakai di jalur baca/tulis aplikasi.

### 1.2 Tugas pekerjaan: Supabase vs Notion (pemilik awalnya ingin Notion)
| | Opsi 1 — Supabase + cermin ke Notion (**usulan**) | Opsi 2 — hanya Notion |
|---|---|---|
| Relasi ke Goals/milestone (FR-TASK-006) | FK nyata | Teks `goal_id` lintas sumber, integritas lemah |
| "Terlambat", prioritas dashboard, Insights | SQL/domain langsung, cepat | Harus query Notion (~3 req/dtk) + cache |
| Konsistensi & backup | Satu transaksi/satu backup | Dua sumber; backup Notion terpisah |
| Latensi dashboard (<3 dtk) | Satu round trip ke DB | Rawan 429/lambat |
| Tampilan Kanban Notion | Ya, lewat cermin satu arah (Supabase → Notion; mengedit di Notion **tidak** kembali) | Ya, native, bisa edit langsung |
| Kompleksitas | Tambah job/aksi mirror (opsional, ditunda) | Adapter Notion untuk tugas, lebih banyak kode lintas-sumber |

Rekomendasi: Opsi 1; mirror dibuat belakangan (langkah 9.8) hanya bila pemilik memang butuh Kanban Notion. Bila pemilik tetap memilih Opsi 2, `TaskRepository` cukup diimplementasikan oleh `adapters/notion` (antarmuka sama), dengan konsekuensi relasi Goals lemah dan angka dashboard dihitung di aplikasi.

---

## 2. Skema Postgres (Supabase)

Draf DDL; disimpan nanti sebagai `supabase/migrations/*.sql` (§11). **Bukan** dijalankan oleh dokumen ini. Konvensi:
- Semua tabel: `id uuid` (PK, default `gen_random_uuid()`), `owner_id uuid` (default `auth.uid()`, FK `auth.users`), `created_at`, `updated_at` (`timestamptz`, trigger), `archived_at` (soft-delete; kosong = aktif).
- Rupiah = `bigint` (tanpa sen), `check (amount > 0)` untuk transaksi. Tanggal kalender = `date` (hari di Asia/Jakarta); stempel waktu = `timestamptz`. Zona basis data diatur `Asia/Jakarta`; aplikasi tetap memakai `lib/domain/time.ts` (`todayInJakarta`) agar tak tergantung zona server.
- Enum disimpan `text` + `check` (lebih mudah dimigrasi daripada tipe enum). Label UI (Indonesia) dipetakan di adapter.
- Domain saat ini (`lib/domain/types.ts`) memakai nama kategori sebagai teks dan transfer sebagai **satu** objek dengan `toAccountId`; adapter memetakan ke `category_id` dan **dua baris** transfer (§6.3).

### 2.1 Migrasi 0001 — helper & allowlist

```sql
alter database postgres set timezone to 'Asia/Jakarta';   -- ⚠ cek diizinkan di proyek Supabase

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create or replace function public.jakarta_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

-- Allowlist satu email (email diisi manual lewat SQL editor, TIDAK di-commit)
create table public.owner_allowlist (email text primary key check (email = lower(email)));
alter table public.owner_allowlist enable row level security;
create policy allowlist_auth_admin_read on public.owner_allowlist
  for select to supabase_auth_admin using (true);
grant select on public.owner_allowlist to supabase_auth_admin;

-- Hook "Before User Created" (tersedia di Free; ⚠ aktifkan di Dashboard > Auth > Hooks)
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable as $$
begin
  if exists (select 1 from public.owner_allowlist where email = lower(event->'user'->>'email')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'message', 'Pendaftaran tidak diizinkan.', 'http_code', 403));
end $$;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;
```

### 2.2 Migrasi 0002 — tabel inti

```sql
-- Kolom umum ditulis penuh agar jelas; di migrasi nyata boleh dibantu template.
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  type text not null check (type in ('bank','cash','ewallet','savings','investment','other')),
  opening_balance bigint not null default 0,            -- boleh negatif (kartu kredit)
  opening_date date not null default public.jakarta_today(),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index accounts_name_active on public.accounts (owner_id, lower(name)) where archived_at is null;

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('income','expense')),
  parent_id uuid references public.categories(id),     -- 1 level (subkategori)
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index categories_name_active on public.categories
  (owner_id, kind, lower(name), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where archived_at is null;

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null,
  amount bigint not null check (amount > 0),
  due_date date not null,
  frequency text not null check (frequency in ('once','monthly','quarterly','yearly')),
  is_subscription boolean not null default false,
  paid boolean not null default false,
  paid_on date,
  category_id uuid references public.categories(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),        -- juga idempotency key dari klien
  owner_id uuid not null default auth.uid() references auth.users(id),
  tx_date date not null,
  type text not null check (type in ('income','expense','transfer')),
  account_id uuid not null references public.accounts(id),
  category_id uuid references public.categories(id),
  amount bigint not null check (amount > 0 and amount <= 1000000000000),
  transfer_group_id uuid,                               -- sama untuk pasangan dua baris
  transfer_direction text check (transfer_direction in ('out','in')),
  note text not null default '' check (length(note) <= 500),
  bill_id uuid references public.bills(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint tx_shape check (
    (type = 'transfer' and transfer_group_id is not null and transfer_direction is not null and category_id is null)
    or (type in ('income','expense') and transfer_group_id is null and transfer_direction is null and category_id is not null)
  )
);
create unique index tx_transfer_leg on public.transactions (transfer_group_id, transfer_direction)
  where transfer_group_id is not null;
create index tx_owner_date on public.transactions (owner_id, tx_date desc);
create index tx_account_date on public.transactions (account_id, tx_date desc);
create index tx_category_date on public.transactions (category_id, tx_date) where category_id is not null;

-- Validasi lintas-tabel: akun aktif; jenis kategori cocok dengan type (FR-FIN-004)
create or replace function public.tx_validate() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and exists (select 1 from public.accounts a where a.id = new.account_id and a.archived_at is not null) then
    raise exception 'Akun sudah diarsipkan.' using errcode = '23514';
  end if;
  if new.type in ('income','expense') and not exists
     (select 1 from public.categories c where c.id = new.category_id and c.kind = new.type) then
    raise exception 'Jenis kategori tidak cocok dengan jenis transaksi.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger tx_validate_trg before insert or update on public.transactions
  for each row execute function public.tx_validate();

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  period date not null check (period = date_trunc('month', period)::date),  -- tanggal 1 bulan itu
  category_id uuid not null references public.categories(id),
  amount bigint not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index budgets_unique_active on public.budgets (owner_id, period, category_id) where archived_at is null;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null, area text, notes text not null default '',
  status text not null default 'active' check (status in ('active','done','archived')),
  start_date date, target_date date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null, description text not null default '', category text,
  status text not null default 'planned' check (status in ('planned','active','paused','done','cancelled')),
  due_date date,
  method text not null check (method in ('milestone','value')),
  target_value numeric(18,2), current_value numeric(18,2), unit text,
  linked_account_id uuid references public.accounts(id),   -- nilai = saldo akun (dihitung, bukan disimpan)
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  goal_id uuid not null references public.goals(id),
  title text not null, due_date date, done_at timestamptz, sort_order int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.goal_logs (   -- catatan progres goal (domain: Goal.log)
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  goal_id uuid not null references public.goals(id),
  log_date date not null, text text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  status text not null default 'todo' check (status in ('todo','doing','done')),
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  area text,
  project_id uuid references public.projects(id),
  goal_id uuid references public.goals(id),
  milestone_id uuid references public.milestones(id),
  start_date date, due_date date,
  done_at timestamptz,
  repeat_rule text,                                    -- mis. 'FREQ=WEEKLY;BYDAY=MO'
  notion_page_id text,                                 -- hanya bila mirror Notion aktif
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);
create index tasks_open on public.tasks (owner_id, status, due_date) where archived_at is null;
create index tasks_goal on public.tasks (goal_id) where goal_id is not null;

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null, target text not null default '',
  days smallint[] not null default '{0,1,2,3,4,5,6}' check (days <@ array[0,1,2,3,4,5,6]::smallint[]),  -- 0=Minggu
  kind text not null default 'build' check (kind in ('build','reduce')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.habit_checkins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  habit_id uuid not null references public.habits(id),
  checkin_date date not null,
  note text not null default '',
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz,
  constraint habit_checkin_unique unique (habit_id, checkin_date)         -- FR-HAB-004
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  entry_date date not null,
  title text not null default '', body text not null check (length(btrim(body)) > 0),
  mood smallint not null default 0 check (mood between 0 and 5),
  tags text[] not null default '{}',
  search tsvector generated always as (to_tsvector('simple', coalesce(title,'') || ' ' || body)) stored,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);
create index journal_search on public.journal_entries using gin (search);
create index journal_date on public.journal_entries (owner_id, entry_date desc);

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  name text not null, bought_on date, price bigint check (price >= 0),
  warranty_until date, next_service_date date, next_service_title text,
  estimated_value bigint check (estimated_value >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz
);

create table public.app_settings (               -- preferensi, widget, top3, links (domain: Workspace)
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  key text not null, value jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz,
  unique (owner_id, key)
);
```

**Tabel tambahan** (migrasi 0004, pola sama): `inbox_items`, `agenda_items`, `health_logs` (weight/sleep/water/exercise), `debts`/`savings_goals` (FR-FIN-010/011; pembayaran = `transactions` + kolom `debt_id`/`savings_id`), `backup_runs` (riwayat backup: waktu, jumlah baris per tabel, checksum, status).

### 2.3 Migrasi 0003 — RLS, trigger, view, RPC

```sql
-- RLS + updated_at untuk semua tabel (hanya owner)
do $$ declare t text; begin
  foreach t in array array['accounts','categories','bills','transactions','budgets','projects','goals',
    'milestones','goal_logs','tasks','habits','habit_checkins','journal_entries','assets','app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t||'_owner', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t||'_set_updated_at', t);
  end loop;
end $$;
revoke all on all tables in schema public from anon;     -- tanpa akses anonim sama sekali

-- Saldo akun = saldo awal + masuk − keluar (FR-FIN-007); transfer netral di arus kas tetapi memengaruhi saldo akun
create view public.v_account_balances with (security_invoker = true) as
select a.id as account_id, a.owner_id, a.name,
  (a.opening_balance + coalesce(sum(case
      when t.type = 'income' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.transfer_direction = 'in'  then t.amount
      when t.type = 'transfer' and t.transfer_direction = 'out' then -t.amount
    end), 0))::bigint as balance
from public.accounts a
left join public.transactions t on t.account_id = a.id and t.archived_at is null
group by a.id;

-- Realisasi anggaran (FR-FIN-009): hanya 'expense'; kategori induk menghitung subkategorinya
create view public.v_budget_realization with (security_invoker = true) as
select b.id as budget_id, b.owner_id, b.period, b.category_id, b.amount as budgeted,
  coalesce(sum(t.amount), 0)::bigint as spent
from public.budgets b
left join public.categories c on (c.id = b.category_id or c.parent_id = b.category_id)
left join public.transactions t on t.category_id = c.id and t.type = 'expense' and t.archived_at is null
       and t.tx_date >= b.period and t.tx_date < (b.period + interval '1 month')::date
where b.archived_at is null
group by b.id;

-- Transfer atomik + idempoten (FR-FIN-003): dua baris, satu transaksi; p_op_id = transfer_group_id
create or replace function public.record_transfer(
  p_op_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_date date, p_note text default ''
) returns uuid language plpgsql security invoker as $$
begin
  if p_from = p_to then raise exception 'Akun asal dan tujuan harus berbeda.' using errcode = '23514'; end if;
  if exists (select 1 from public.transactions where transfer_group_id = p_op_id) then
    return p_op_id;                                     -- retry/klik ganda aman
  end if;
  insert into public.transactions (tx_date, type, account_id, amount, transfer_group_id, transfer_direction, note)
  values (p_date, 'transfer', p_from, p_amount, p_op_id, 'out', coalesce(p_note, '')),
         (p_date, 'transfer', p_to,   p_amount, p_op_id, 'in',  coalesce(p_note, ''));
  return p_op_id;
end $$;
grant execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text) to authenticated;
```

Catatan desain: dashboard besar boleh diambil lewat satu RPC `get_overview(p_month date)` (jsonb) agar satu round trip (§7.3). PostgREST membatasi baris per respons (**⚠ default Supabase 1000, belum terverifikasi di dokumen yang dibaca**) → adapter wajib paginasi atau memakai filter periode.

---

## 3. Peran Notion dan Google Sheets (skema ringkas)

### 3.1 Notion (usulan)
Satu *internal integration* dibagikan hanya ke halaman induk "LIFLOO". Kunci domain tetap `id` dari aplikasi (properti teks `ext_id`).

| Database Notion | Isi | Catatan |
|---|---|---|
| `Knowledge` (FR-KNOW) | `Judul` (Title), `ext_id`, `Jenis` (Catatan/Artikel/Buku/Kursus/Ide), `Tag` (Multi-select), `URL`, `Ringkasan`, isi = body halaman, `Arsip` (Checkbox) | Teks panjang. Batas API: 2000 karakter per elemen rich text, 100 elemen per array, 1000 blok/500 KB per request → adapter memecah teks panjang jadi paragraf/blok. |
| `Growth` | `Judul`, `ext_id`, `Bidang`, `Level`, `Status`, `Catatan`; lamaran kerja (perusahaan, posisi, status, tanggal) | Memenuhi `GrowthRepository` |
| `Tugas (cermin)` 🟡 opsional | `Judul`, `ext_id`, `Status`, `Prioritas`, `Area`, `Deadline`, `Proyek` (teks), `Tujuan` (teks) | **Satu arah** Supabase→Notion; ditandai "baca-saja, diedit di LIFLOO". Perubahan manual di Notion akan ditimpa. |

### 3.2 Google Sheets / Drive
Skema (nama tab = nama tabel Postgres, baris 1 = header `snake_case`, UUID sebagai teks, rupiah sebagai angka, tanggal ISO) dirinci di §8. Tab `import_*` (pemilik mengisi dari Excel lama) memakai header yang sama dengan tabel tujuan.

---

## 4. Autentikasi dan keamanan

### 4.1 Alur login (pengganti simulasi `lib/auth/demo-session.ts`)
- **Supabase Auth, provider Google** (OAuth client Web milik pemilik). Aplikasi memakai `signInWithOAuth` dari klien browser `@supabase/ssr` (PKCE). Scope: `openid`, `email`, `profile`. Callback Supabase didaftarkan di Google; URL aplikasi (preview & produksi) didaftarkan sebagai redirect yang diizinkan di Supabase.
- **Pendaftaran umum dimatikan, hanya satu email** — dua lapis:
  1. **Hook "Before User Created"** (§2.1): menolak email yang tidak ada di `owner_allowlist` (tersedia di Free menurut tabel Auth Hooks, 2026-12-12). Email pemilik dimasukkan manual lewat SQL editor — **tidak di repo**.
  2. **RLS**: semua tabel hanya `owner_id = auth.uid()`. Walau akun asing entah bagaimana ada, ia tidak melihat data pemilik, dan `anon` tidak punya hak apa pun.
  - Opsional setelah login pertama berhasil: matikan *Allow new users to sign up* (dokumen: "only existing users can sign in"). **⚠ Perilaku untuk login Google belum terverifikasi** (hanya inferensi) — jangan dimatikan sebelum diuji; tidak wajib karena ada hook.
- **Penegakan**: `middleware.ts` (Next 15) memperbarui sesi dan memeriksa dengan `supabase.auth.getClaims()` (bukan `getSession()` untuk keputusan keamanan) lalu mengalihkan ke `/login`; **setiap server action/route handler memeriksa lagi** (middleware saja tidak cukup). Logout → `signOut` + hapus cookie (FR-AUTH-003).
- Penyesuaian FRS: FR-AUTH-002/004 (kredensial/kata sandi) dipenuhi oleh Google (kata sandi & MFA Google). Dicatat sebagai deviasi di `IMPLEMENTATION-STATUS`.
- Header keamanan (HSTS, CSP, `X-Frame-Options`, `Referrer-Policy`), HTTPS wajib. Service worker PWA tidak menyimpan data keuangan/jurnal (hanya shell statis).

### 4.2 Kunci API (verifikasi 2026-12-12)
| Kunci | Boleh di browser? | Dipakai di |
|---|---|---|
| **Publishable** (`sb_publishable_…`; legacy: `anon`) | **Ya** — karena RLS aktif dan `anon` tak punya hak tabel | Aplikasi (browser & server dengan sesi pengguna) |
| **Secret** (`sb_secret_…`; legacy: `service_role`) | **Tidak pernah** — melewati RLS | **Hanya** job backup/restore di GitHub Actions. Tidak ada di Cloudflare, tidak di klien, tidak di repo |

Supabase menyatakan `anon`/`service_role` akan dideprekasi "early 2027" → pakai kunci baru sejak awal. Nama env yang disarankan Supabase: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dan `SUPABASE_SECRET_KEY`.

### 4.3 Akses pihak lain
- **Google (backup)**: service account khusus, scope minimal (`drive.file` + Sheets), hanya folder "LIFLOO Backup" yang dibagikan ke emailnya; tanpa domain-wide delegation. Catatan kuota Drive di §8.1.
- **Notion**: integration kapabilitas minimal, hanya halaman LIFLOO yang di-*connect*.
- Proyek Supabase **terpisah untuk uji** (paket Free mengizinkan 2 proyek), kunci dev ≠ prod.

### 4.4 Penyimpanan rahasia & variabel env (hanya nama)
| Nama | Tempat | Dipakai |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | env publik (Cloudflare var + `.env.local`) | Aplikasi |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | idem | Aplikasi |
| `APP_URL`, `APP_TIMEZONE` (`Asia/Jakarta`) | var Cloudflare / `.env.local` | Aplikasi |
| `NOTION_TOKEN`, `NOTION_DB_KNOWLEDGE`, `NOTION_DB_GROWTH`, `NOTION_DB_TASKS_MIRROR` | **secret** Cloudflare + `.env.local` | Adapter Notion |
| `SUPABASE_SECRET_KEY`, `SUPABASE_URL` | **secret GitHub Actions** (+ `.env.local` lokal bila menjalankan job) | Job backup/restore saja |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | **secret GitHub Actions** | Job backup |
| `BACKUP_DRIVE_FOLDER_ID`, `BACKUP_SHEET_ID` | GitHub Actions (secret/var) | Job backup |
| (opsional, fallback §8.1) `GOOGLE_OAUTH_CLIENT_ID/SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` | secret GitHub Actions | Job backup |
| Google OAuth client ID/secret (login) | **dimasukkan di Dashboard Supabase** (provider Google), bukan di aplikasi | Supabase Auth |

Aturan: `.env.local` ada di `.gitignore`; sediakan `.env.example` (nama saja). Jangan ada rahasia berprefiks `NEXT_PUBLIC_`. Rahasia dikirim pemilik **langsung ke dashboard/GitHub**, tidak lewat chat. Rotasi bila dicurigai bocor (Supabase: rotasi kunci; Google: hapus key; Notion: regenerasi). Aktifkan GitHub secret scanning/push protection. Log tidak memuat token, isi transaksi, atau isi jurnal.

---

## 5. Deployment: Cloudflare (hasil verifikasi dokumentasi resmi)

### 5.1 Temuan penting (2026-12-12)
1. **Cloudflare tidak lagi merekomendasikan *Pages* untuk Next.js full-stack.** Panduan Next.js di Pages (diubah 2026-08-25) hanya menyebut Pages untuk *static export* dan berkata Cloudflare merekomendasikan Workers; panduan Workers (diubah 2026-11-05) menyebut **vinext** (plugin Vite, masih **beta**) sebagai jalur default, dan **OpenNext (`@opennextjs/cloudflare`)** sebagai jalur untuk aplikasi Next.js yang sudah ada.
2. **OpenNext**: mendukung "semua minor/patch Next.js 16 dan *minor terbaru* Next.js 15" (Next 14 EOL) → `package.json` (`^15.1.0`) harus dipin ke 15.x terbaru. Berjalan di runtime **Node.js** (API Node disediakan Workers; `nodejs_compat`), bukan runtime Edge-saja. Middleware Node masih eksperimental (untuk `proxy.ts` Next 16); Next 15 `middleware.ts` berjalan di runtime edge standar — cukup untuk `@supabase/ssr` (berbasis `fetch`/WebCrypto) tetapi **⚠ kecocokan @supabase/ssr + getClaims di Workers tidak dinyatakan di dokumen yang dibaca → wajib diuji di langkah 9.4**.
3. `@cloudflare/next-on-pages` hanya mendukung runtime Edge (menurut halaman OpenNext) → **tidak dipakai**. ⚠ Status "deprecated" resmi belum terverifikasi.
4. Windows: OpenNext menyatakan dukungan Windows tidak dijamin → build/deploy dilakukan oleh CI Cloudflare (Linux), bukan mesin lokal; pengembangan lokal tetap `next dev`.
5. **Batas paket gratis Workers**: **CPU 10 ms per request HTTP** (Paid: hingga 5 menit), 100.000 request/hari, 50 subrequest/request (Paid 10.000), 128 MB memori, startup 1 detik, ukuran Worker **64 MiB tidak terkompresi di Free dan Paid** menurut halaman limits (diubah 2026-11-25) — **bertentangan** dengan dokumen OpenNext (3 MiB Free / 10 MiB Paid terkompresi). Percayai halaman Cloudflare, tetapi **ukur dengan `wrangler deploy --dry-run`** pada bundel nyata.
6. **Cron Triggers**: tersedia di Free (maks 5 per akun), jadwal UTC, tetapi handler Free tetap dibatasi CPU 10 ms → **tidak cocok untuk job backup**.

### 5.2 Rekomendasi konkret
- **Deploy dengan adapter OpenNext ke Cloudflare Workers (static assets) yang terhubung Git** (di dashboard tampil sebagai Workers Builds/proyek Workers, bukan "Pages"). Ini menjalankan intent keputusan pemilik ("Cloudflare Pages" = hosting di Cloudflare dari repo GitHub), tetapi **produknya Workers**; sampaikan ke pemilik sebagai penyesuaian nama, bukan perubahan vendor. Bila pemilik berkeras memakai produk "Pages", konsekuensinya hanya static export (tidak mungkin: butuh server untuk auth/SSR). Vinext ditunda sampai stabil.
- ⚠ **Risiko terbesar: CPU 10 ms/request di paket Free.** Waktu menunggu Supabase (I/O) tidak dihitung CPU, tetapi render React SSR dan parsing JSON bisa melewati 10 ms. Mitigasi berurutan: (1) halaman tipis — UI saat ini sebagian besar komponen klien, ambil data lewat RPC ringkas; (2) ukur di langkah 9.4 (gunakan preview); (3) bila sering `Exceeded CPU`, naik ke paket Workers berbayar (biaya **⚠ belum terverifikasi di halaman yang dibaca**, cek harga resmi). Putuskan setelah pengukuran, bukan sekarang.
- **Env/secrets**: variabel biasa dan secret diatur di dashboard Cloudflare (dipisah per lingkungan produksi/preview); lokal `.env.local`. Rincian git/preview per-branch dan env per-lingkungan di Workers ⚠ belum terverifikasi (halaman yang dibaca tidak membahasnya) → verifikasi saat membuat proyek.
- **Lingkungan**: produksi dari `main` (pemilik yang menggabungkan setelah approve); **preview dari `develop`** (dan branch lain) memakai proyek Supabase **uji** (bukan data nyata) — preview tidak boleh menunjuk database produksi.
- **Domain/HTTPS**: domain bawaan (`*.workers.dev`) cukup untuk pribadi; domain sendiri opsional; HTTPS otomatis. Daftarkan URL di Google OAuth dan Supabase Auth (redirect URL).
- **Latensi**: pilih region Supabase terdekat (Singapore `ap-southeast-1`) agar round trip Worker↔DB singkat; fitur penempatan Worker dekat DB ⚠ belum diverifikasi.
- **Cron/backup**: lihat §8.2 — job di **GitHub Actions** (bukan Worker). Cron Trigger Cloudflare tidak dipakai.

---

## 6. Data access layer (DAL)

### 6.1 Letak kode (menyesuaikan struktur yang sudah ada)
```
lib/
  domain/            # sudah ada: tipe + aturan murni (finance, goals, habits, tasks, time, money)
  repositories/      # sudah ada: antarmuka (index.ts) — tetap
  adapters/
    memory/          # sudah ada: tes/dev + seed
    supabase/        # BARU (utama): client.ts (server & browser), mappers.ts, *.repo.ts, database.types.ts (generated)
    notion/          # BARU: Knowledge, Growth, (opsional) mirror tugas; client + rate limiter + chunker teks
  jobs/
    backup-to-drive/ # BARU: ekspor → Drive/Sheets, verifikasi checksum (dijalankan di GitHub Actions)
    restore-from-backup/  # BARU: pemulihan + validasi
  container.ts       # tetap composition root; memilih adapter per modul lewat konfigurasi
supabase/migrations/ # BARU: SQL §2 (+ config.toml untuk CLI lokal)
```
Aturan: UI/services mengimpor hanya `lib/repositories`; adapter ditandai `server-only` (kecuali client browser Supabase untuk login). `lib/container.ts` kini membuat memory adapter sinkron untuk SSR; versi Supabase membuat repositories **per request** (membawa cookie sesi), jadi `createContainer()` menjadi async/menerima konteks request. Ini perubahan kecil pada container, bukan pada UI.

### 6.2 Tabel pemetaan repository → adapter
| Repository (`lib/repositories`) | Adapter | Tabel/sumber |
|---|---|---|
| `accounts` | supabase | `accounts` (+ `v_account_balances`) |
| `transactions` | supabase | `transactions`; transfer via RPC `record_transfer` |
| `categories` | supabase | `categories` (`parent_id`) |
| `budgets` | supabase | `budgets` (+ `v_budget_realization`) |
| `bills` | supabase | `bills` |
| `tasks` | supabase (+ mirror notion 🟡) | `tasks`, `projects` |
| `inbox`, `agenda` | supabase | `inbox_items`, `agenda_items` |
| `habits`, `checkins` | supabase | `habits`, `habit_checkins` |
| `goals` | supabase | `goals`, `milestones`, `goal_logs` |
| `journal` | supabase | `journal_entries` |
| `notes` (Knowledge) | **notion** | DB `Knowledge` |
| `growth` | **notion** | DB `Growth` |
| `assets`, `health` | supabase | `assets`, `health_logs` |
| `workspace` | supabase | `app_settings`, `backup_runs` |
| (job) backup/restore | google drive/sheets | folder "LIFLOO Backup" |

### 6.3 Pemetaan tipe & validasi
- Tipe DB dari skema: `supabase gen types typescript` → `database.types.ts` (di-commit; dijalankan oleh pemilik/CI dengan akses proyek, tanpa menaruh kunci di repo). Mapper `rowToDomain`/`domainToRow` per adapter; tipe domain (`lib/domain/types.ts`) tetap kontrak UI.
- Perbedaan yang harus dijembatani adapter: (a) nama kategori ↔ `category_id`; (b) satu `Transaction` transfer dengan `toAccountId` ↔ dua baris `out`/`in`; (c) label status Indonesia ("Belum mulai/Berjalan/Selesai", "Tinggi/Sedang/Rendah") ↔ enum DB; (d) `Budget.month` (`YYYY-MM`) ↔ `period` (tanggal 1); (e) `Goal.milestones/log` ↔ tabel anak.
- **Evolusi antarmuka**: `list()` yang memuat semua baris tidak skala untuk `transactions`/`journal`. Tambahkan parameter `list({from,to})`/paginasi; `loadSnapshot` tetap untuk dashboard tetapi mengambil bulan aktif. Perubahan kompatibel (parameter opsional) agar adapter memory tetap lulus tes.
- zod tetap dipakai untuk input form dan respons terbatas; angka rupiah `z.number().int()` + `Number.isSafeInteger` (PostgREST mengembalikan `bigint` sebagai angka JSON, aman < 2⁵³). Waktu "hari ini" selalu lewat `todayInJakarta`.
- Tes kontrak yang sama dijalankan ke adapter memory dan adapter Supabase (proyek **uji**; setiap tes membersihkan data miliknya).

---

## 7. Konsistensi, kesalahan, performa

### 7.1 Atomik dan idempoten (menggantikan §5 v1)
- **Transfer**: `record_transfer(op_id, …)` satu transaksi dua baris, idempoten oleh `transfer_group_id = op_id` + unique index `(transfer_group_id, transfer_direction)`. `op_id` dibuat klien saat form dibuka; "Coba lagi" memakai `op_id` sama.
- **Create lain**: `id` uuid dibuat klien (idempoten: `insert … on conflict (id) do nothing`/cek). **Update**: optimistic concurrency dengan `updated_at` (`where id = … and updated_at = $dibaca`) → `ConflictError` bila berubah.
- Unik/validasi di DB (anggaran, check-in, nama akun) → pelanggaran dipetakan ke pesan manusiawi (kode `23505`/`23514`).
- **Hapus = arsip** (`archived_at`) untuk entitas yang bisa direferensikan; FK tanpa `on delete cascade` pada data keuangan. "Kosongkan arsip" hanya aksi eksplisit pemilik (setelah pengingat backup).
- **Jangan tampilkan tersimpan bila gagal** (3.5): UI tidak optimistis untuk uang; server action mengembalikan `{ ok: true, id } | { ok: false, error }`; log tanpa isi data pribadi.

### 7.2 Mirror ke Notion (bila diaktifkan)
Setelah mutasi tugas sukses di Supabase, server action memanggil adapter mirror (best-effort, upsert berdasar `ext_id`); gagal → dicatat di `backup_runs`/tabel `sync_outbox` dan dicoba lagi oleh job harian. Notion tidak pernah menjadi sumber untuk Supabase.

### 7.3 Performa (NFR: dashboard < 3 detik)
- Satu round trip: RPC `get_overview(month)` atau `Promise.all` ≤ ~6 query (batas subrequest Free 50). Indeks §2.2 mendukung filter periode.
- Cache Next.js dengan tag per modul + `revalidateTag` setelah tulis; halaman terautentikasi `Cache-Control: private, no-store` di HTTP (tidak masuk cache CDN).
- Notion (Knowledge): ~3 request/detik rata-rata; limiter token-bucket + `Retry-After` + backoff; baca tidak di jalur dashboard.
- Pantau durasi & jumlah query per halaman; ukur CPU Worker di preview (§5.2).

---

## 8. Backup, ekspor, restore (FR-EXP-001, FR-BKP-001..003)

### 8.1 Yang dicadangkan dan formatnya
**Kenyataan paket Free (verifikasi 2026-12-12): Supabase Free *tidak menyertakan backup otomatis maupun PITR*;** dokumen menyarankan ekspor rutin (mis. `supabase db dump`). Backup harian/PITR baru ada di paket berbayar (Pro: 7 hari harian; PITR add-on). Backup Storage tidak mencakup objek. Karena itu **job backup ke Drive adalah satu-satunya jaring pengaman** — celahnya: titik pemulihan (RPO) hingga ~24 jam (atau interval job), tidak ada pemulihan ke menit tertentu, dan bila job gagal diam-diam maka tidak ada cadangan.

Isi satu run (`lib/jobs/backup-to-drive`, dijalankan sebagai pemilik data lewat kunci secret di GitHub Actions):
1. **Berkas pemulihan (otoritatif)**: `json/YYYY/MM/lifloo-YYYYMMDD.json.gz` — seluruh tabel (urut stabil, termasuk baris `archived_at`) + `manifest.json`: `schema_version` (nama migrasi terakhir), `created_at`, jumlah baris per tabel, SHA-256 tiap tabel, **saldo per akun** (dari `v_account_balances`), total pemasukan/pengeluaran per bulan, checksum berkas. Skema SQL sudah ada di git (`supabase/migrations`), sehingga tak perlu dump skema.
2. **CSV per tabel** (dalam zip bertanggal) untuk dibuka di Excel.
3. **Mirror Spreadsheet (salinan baca-saja)**: file `LIFLOO Salinan Baca YYYY` (satu file per tahun; tab = tabel; baris 1 = header; ditimpa penuh setiap run, bukan di-append — jadi jumlah sel = baris saat ini × kolom, jauh di bawah batas 20 juta sel). Pada hari pertama bulan, salinan dibekukan memakai `files.copy` → `LIFLOO Snapshot YYYY-MM` (arsip bulanan, tidak diubah lagi). Tab `_manifest` memuat tanggal & jumlah baris. Kolom UUID/tanggal ditulis sebagai teks, rupiah angka, `valueInputOption=RAW`.
4. **Notion**: Knowledge & Growth diekspor ke Markdown/JSON (isi halaman → Markdown, properti → JSON, `ext_id` dipertahankan) dalam paket yang sama. Yang tidak ikut: riwayat versi, komentar, tampilan/filter database, lampiran yang dihosting Notion (URL kedaluwarsa — unduh bila dipakai), izin berbagi.
5. Catat ke `backup_runs` (waktu, jumlah baris, checksum, status) → ditampilkan di Settings > Backup menggantikan simulasi saat ini.

**Retensi**: harian 30 hari terakhir + bulanan 12 terakhir (snapshot tanggal 1) + tahunan (Desember) disimpan tanpa batas — kuota Drive pemilik besar. Penghapusan retensi hanya oleh job dan hanya pada berkas bernama pola backup di folder itu.

**Akses Drive — ⚠ risiko kuota service account**: file yang *dibuat* oleh service account dimiliki/dihitung terhadap service account, dan di Drive pribadi (Gmail biasa) pembuatan berkas oleh service account dikenal gagal dengan "Service Accounts do not have storage quota". Ini **tidak terverifikasi di dokumentasi yang dibaca** (pengetahuan umum), jadi diuji di langkah 9.5. Cadangan rencana: (A) pemilik membuat berkas wadah (Spreadsheet + folder) dan service account hanya memperbarui isinya; atau (B, **fallback yang kemungkinan lebih andal**) job memakai **OAuth refresh token milik pemilik** dengan scope `drive.file` (berkas dimiliki pemilik, memakai kuota 100 GB+ pemilik; refresh token disimpan sebagai secret GitHub, tidak di chat).

Batas teknis (verifikasi 2026-12-12): Sheets API 300 baca + 300 tulis/menit/proyek dan **60/menit/pengguna** (service account dihitung satu pengguna) → tulis per tab dalam satu `batchUpdate`/`values.batchUpdate` dengan jeda dan backoff 429, payload disarankan ≤ 2 MB per request (pecah per ±5–10 ribu baris); Drive: berkas hingga 5 TB, unggah 750 GB/hari/pengguna — jauh di atas kebutuhan.

### 8.2 Penjadwalan
- **GitHub Actions `schedule`** (cron UTC; mis. `0 20 * * *` = 03:00 WIB) menjalankan `npm run backup` (Node + `tsx`, tanpa batas CPU Worker). Rahasia di GitHub Secrets. Waktu eksekusi tidak presisi (antrean GitHub). ⚠ GitHub dikenal menonaktifkan workflow terjadwal pada repo publik tanpa aktivitas ~60 hari — belum diverifikasi di sini; mitigasi: UI menampilkan peringatan bila `backup_runs` terakhir > 36 jam, dan job juga dapat dipicu manual (`workflow_dispatch`).
- Alternatif yang tidak dipilih: Cloudflare Cron Triggers (CPU 10 ms Free), Supabase `pg_cron`/Edge Function (⚠ ketersediaan `pg_cron`/`pg_net` di Free **tidak dinyatakan** di dokumen yang dibaca; cek daftar Extensions di dashboard). `pg_cron` bisa dipertimbangkan nanti untuk tugas internal DB.
- **Keep-alive**: job harian yang membaca DB sudah menjadi aktivitas (§9). Tambahkan satu query ringan di awal run.

### 8.3 Ekspor manual (FR-EXP-001, FR-BKP-003)
Settings > Ekspor: pilih modul + rentang → CSV/JSON dari repository (format sama apa pun sumbernya), diunduh lewat route handler terautentikasi dengan sesi pengguna (RLS tetap berlaku). Tombol "Buat backup sekarang" memicu `workflow_dispatch` (token GitHub terbatas disimpan sebagai secret) 🟡 atau cukup membuat ekspor lokal; putuskan di langkah 9.5.

### 8.4 Prosedur restore & validasi (FR-BKP-002)
1. Pilih berkas `.json.gz` (+ manifest). Pulihkan **ke proyek Supabase uji/baru lebih dulu**, jangan menimpa produksi.
2. Terapkan `supabase/migrations`, lalu `restore-from-backup` memasukkan data urut dependensi (accounts → categories → bills → transactions …) dalam satu transaksi per tabel, mempertahankan `id`, `created_at`, `archived_at`.
3. **Validasi otomatis**: versi skema cocok; jumlah baris = manifest; SHA-256 per tabel; `id` unik & FK valid; `transfer_group_id` berpasangan (dua baris, jumlah sama); `amount > 0`; **saldo per akun dan total per bulan sama dengan manifest**.
4. Hasil lulus/gagal per aturan ditampilkan. Hanya setelah lulus pemilik mengganti `NEXT_PUBLIC_SUPABASE_URL`/kunci ke proyek pulihan atau menjalankan restore ke proyek produksi kosong.
5. **Uji restore berkala** (mis. per kuartal, otomatis ke proyek uji) memenuhi acceptance 3.9. Pemulihan Notion: skrip membuat ulang halaman dari JSON/Markdown (relasi dibangun ulang lewat `ext_id`).
6. Impor Excel lama: tab `import_*` → skrip impor dengan validasi yang sama (dry-run dulu).

---

## 9. Batasan paket gratis (diverifikasi 2026-12-12 dari dokumentasi resmi)

| Layanan | Batas | Dampak/Catatan |
|---|---|---|
| Supabase Free | DB **500 MB** per proyek; egress 5 GB; Storage 1 GB; MAU auth 50.000; **2 proyek** free per akun; Edge Function 500.000 invokasi; log 1 hari; shared CPU/500 MB RAM | Data personal satu pengguna puluhan MB selama bertahun-tahun; lampiran/foto **tidak** disimpan di Supabase (tidak ada fitur itu di MVP) |
| Supabase pause | "Free projects are paused after 1 week of inactivity" (pricing); dokumen pause: **aktivitas rendah selama 7 hari**; "beberapa permintaan ke database per hari sudah cukup"; kunjungan dashboard dan request dari aplikasi dihitung; email peringatan ±1 minggu sebelumnya; dapat **dipulihkan hingga 1 tahun** setelah pause (Dashboard → Resume project) | Pencegahan: job backup harian membaca DB + pemakaian aplikasi rutin; pasang alarm email. Pause = aplikasi mati sampai di-resume — risiko nyata bila pemilik tak membuka 7 hari tanpa job |
| Supabase backup | Free: **tidak ada** backup otomatis & PITR; Pro: harian 7 hari; PITR add-on berbayar | Celah ditutup §8 |
| Supabase Auth Hook | "Before User Created" tersedia di Free | Allowlist email §4.1 |
| `pg_cron`/`pg_net` | ⚠ Ketersediaan di Free **belum terverifikasi** (dokumen tidak menyebut) | Tidak diandalkan |
| Cloudflare Workers Free | 100.000 request/hari; **CPU 10 ms/request**; 50 subrequest; 128 MB; startup 1 dtk; Worker 64 MiB (bertentangan dengan 3 MiB di OpenNext → ukur); env var 64 per Worker (5 KB tiap) | Risiko CPU §5.2 |
| Cloudflare Pages (bila dipakai) | 500 build/bulan, 1 build bersamaan, 20.000 berkas/situs, 25 MiB/berkas, deployment disimpan 30 hari + 100 terakhir | Hanya relevan untuk situs statis |
| Cloudflare Cron Triggers | Free: 5 per akun, UTC, CPU 10 ms/handler; propagasi hingga 15 menit | Tidak untuk backup |
| Google Sheets API | 300 baca & 300 tulis/menit/proyek; 60/menit/pengguna; 429 → backoff; payload ≤ 2 MB disarankan; timeout 180 dtk | Hanya job harian |
| Google Sheets/Drive berkas | Spreadsheet hingga **20 juta sel atau 100 MB** (halaman bantuan Drive saat ini; v1 menulis 10 juta — sudah usang); sel > 50.000 karakter dibuang saat konversi Excel | Satu file per tahun/bulan sudah jauh di bawah batas |
| Drive API | 1.000.000 unit/menit/proyek, 325.000/pengguna; berkas maks 5 TB; unggah 750 GB/hari/pengguna | Tak menjadi kendala. Kuota penyimpanan akun pemilik 100 GB+ (kuota service account: ⚠ lihat §8.1) |
| Notion API | rata-rata **~3 request/detik** (paket non-Business, 180/menit); 429 + `Retry-After` (maks 60 dtk per koneksi); 529 → coba ulang; teks per elemen 2000 karakter; array maks 100 elemen; 1000 blok & 500 KB per request. ⚠ "100 item per halaman hasil" tidak terverifikasi di halaman yang dibaca | Hanya Knowledge/Growth/mirror |
| GitHub Actions | ⚠ menit gratis & kebijakan nonaktif workflow terjadwal belum diverifikasi | Job singkat (< 5 menit) |

---

## 10. Privasi, risiko, rencana keluar, NFR

### 10.1 Privasi
- Data keuangan & jurnal **tidak dikirim ke AI/layanan eksternal tanpa izin** (3.6, FR-AI-003, FR-JRN-005): opt-in per jenis data, default **mati**. Jurnal dan keuangan kini tidak berada di Notion sama sekali (lebih pribadi daripada v1); Notion hanya memegang Knowledge/Growth/mirror tugas (tanpa catatan jurnal/keuangan).
- Data dalam penyimpanan pihak ketiga: Supabase (inti), Cloudflare (lalu-lintas), Google Drive (backup), Notion (Knowledge). Aktifkan 2FA di semua akun; jangan aktifkan AI bawaan Notion/Google pada konten LIFLOO; tak ada tautan publik pada folder backup.
- Berkas backup berisi seluruh data pribadi dalam teks biasa → folder Drive privat (hanya pemilik + akun job); opsional enkripsi berkas (age/AES-GCM, kunci di password manager) 🟡 — mengorbankan kemudahan membuka di Excel untuk berkas JSON (CSV/mirror tetap terbaca).
- Mirror Spreadsheet adalah salinan data keuangan yang terbaca di Drive; dipahami sebagai trade-off yang diminta.
- Jurnal: tidak masuk log/URL/analitik; opsional enkripsi isi sisi aplikasi 🟡 (mengorbankan FTS).
- Tanpa analitik/telemetri pihak ketiga di MVP.

### 10.2 Risiko
| # | Risiko | Mitigasi |
|---|---|---|
| 1 | **Proyek Free di-pause** (7 hari tanpa aktivitas) | Job harian + alarm; resume sampai 1 tahun; pertimbangkan Pro |
| 2 | **Tidak ada backup/PITR Supabase di Free** | §8; kegagalan job terlihat di UI; uji restore |
| 3 | CPU 10 ms/request Workers Free | Ukur di preview; halaman tipis; paket berbayar bila perlu |
| 4 | `@supabase/ssr` di Workers belum terverifikasi | Langkah 9.4 sebagai gerbang |
| 5 | Kunci secret bocor (melewati RLS) | Hanya di GitHub Secrets; secret scanning; rotasi; tidak di Cloudflare/klien |
| 6 | Service account tak bisa membuat berkas di Drive pribadi | Fallback OAuth pemilik (§8.1) |
| 7 | Ketidakcocokan versi Next vs OpenNext | Pin Next 15 minor terbaru; uji build Cloudflare |
| 8 | Zona waktu server (UTC) | `todayInJakarta`, kolom `date`, tes batas tengah malam |
| 9 | Perubahan harga/kebijakan vendor | Repository interface + ekspor rutin + §10.3 |
| 10 | Offline PWA | MVP online-only 🟡 |
| 11 | Preview menunjuk DB produksi | Env preview terpisah, proyek Supabase uji |
| 12 | Kunci legacy `anon/service_role` dideprekasi (awal 2027) | Pakai kunci baru dari awal |

### 10.3 Rencana keluar / migrasi
Karena data ada di Postgres standar: (1) `pg_dump`/ekspor JSON → Postgres lain (Neon, RDS, self-host); (2) adapter baru memenuhi tes kontrak yang sama; (3) RLS diganti otorisasi aplikasi bila bukan Supabase; (4) hosting dapat dipindah (Vercel/Node) karena adapter OpenNext tidak masuk kode domain; (5) Notion/Sheets hanya turunan sehingga tak mengikat. Naik ke Supabase Pro bila perlu backup/PITR atau bebas pause.

### 10.4 NFR (3.6)
Dashboard < 3 detik (§7.3, diukur); HTTPS; responsif; **PWA** (manifest, service worker shell statis, tanpa cache data pribadi; online-only); data tidak tersimpan dalam teks di klien; ekspor & backup (§8); aksesibilitas dan kontrol ≥ 44 px sudah ada di UI.

---

## 11. Langkah implementasi bertahap

Tiap langkah = satu sub-tugas/commit kecil di `develop` (merge ke `main` oleh pemilik setelah approve). Tidak ada langkah yang menaruh rahasia di repo.

| # | Langkah | "Selesai bila" |
|---|---|---|
| 0 | Persiapan pemilik (§11.2) | Proyek & akun siap; rahasia di env |
| 1 | `supabase/migrations` 0001–0003 (+ 0004 tabel tambahan), `config.toml`, tes SQL (RLS, transfer, saldo, unik check-in) pada proyek uji | Migrasi bisa diterapkan bersih; RLS terbukti |
| 2 | Tipe DB generated, `adapters/supabase` klien & mapper, tes kontrak bersama adapter memory | Tes kontrak lulus ke proyek uji |
| 3 | Auth: Google via Supabase, hook allowlist, `middleware.ts` + guard server menggantikan demo-session | Hanya email pemilik masuk; FR-AUTH-001/003/005 |
| 4 | **Gerbang Cloudflare**: deploy preview dari `develop` (OpenNext), ukur CPU/ukuran bundel, uji `@supabase/ssr` di Workers | Login Google berfungsi di preview; keputusan Free vs berbayar berdasar angka |
| 5 | Adapter Supabase per modul menggantikan memory: Finance (akun, kategori, transaksi, transfer RPC, anggaran) → Tasks/Inbox/Agenda → Habits → Goals → Journal → Bills/Assets/Health/Settings (commit per modul) | FR terkait persisten; saldo/anggaran dari view |
| 6 | Dashboard terhubung data nyata + cache/revalidate + RPC overview | < 3 dtk terukur |
| 7 | Job backup ke Drive/Sheets + ekspor/unduh + `backup_runs` di UI + job restore + **uji restore** (uji akses Drive: SA vs OAuth) | FR-BKP-001..003, FR-EXP-001; restore lulus validasi |
| 8 | Adapter Notion (Knowledge, Growth), opsional mirror tugas | FR-KNOW; limiter 3 rps |
| 9 | PWA (manifest, service worker shell, ikon) + header keamanan | Lighthouse PWA dasar |
| 10 | Hardening + uji FR (e2e alur utama, audit RLS, secret scan) + dokumentasi status | Acceptance 3.9 |
| 11 | Phase 2/Should: utang/cicilan, tabungan, impor Excel lama | FR-FIN-010/011 |

(Urutan 4 sengaja sebelum adapter modul besar agar risiko hosting terdeteksi dini.)

### 11.1 Keputusan terbuka (yang sudah dijawab dihapus: DB, hosting)
1. 🟡 **Disetujui peran ini?** Supabase = sumber tunggal; Sheets = backup/baca/impor; Notion = Knowledge/Growth.
2. 🟡 **Tugas pekerjaan**: Supabase + cermin Notion (usulan) atau hanya Notion (§1.2).
3. 🟡 **Penamaan produk Cloudflare**: terima Workers+OpenNext sebagai wujud "Cloudflare Pages" (§5.2)? Dan paket Workers Free vs berbayar setelah pengukuran CPU.
4. 🟡 Akses Drive untuk backup: service account (diuji dulu) atau OAuth pemilik (§8.1); enkripsi berkas backup?
5. 🟡 Frekuensi backup (harian usulan; 2×/hari menurunkan RPO) dan retensi 30 harian + 12 bulanan + tahunan.
6. 🟡 Tetap di Free (risiko pause + tanpa backup bawaan) atau Pro bila anggaran ada.
7. 🟡 Offline PWA: online-only dulu (usulan)?
8. 🟡 Mata uang: IDR saja (usulan) atau multi-mata-uang sejak MVP?
9. 🟡 Enkripsi isi jurnal sisi-aplikasi (mengorbankan pencarian)?
10. 🟡 Kebijakan AI Phase 3 (data apa, layanan mana).
11. 🟡 Matikan *Allow new users to sign up* setelah login pertama (setelah diuji)?

### 11.2 Persiapan pemilik (tanpa mengirim rahasia lewat chat)
1. **Supabase**: buat proyek produksi (region terdekat, mis. Singapore) dan proyek **uji** terpisah; simpan *database password* di password manager. URL & publishable key ke `.env.local`/Cloudflare; secret key **hanya** ke GitHub Secrets.
2. **Google OAuth (login)**: Google Cloud → OAuth client Web; redirect = callback yang ditampilkan di Dashboard Supabase; tempel Client ID/Secret **langsung** di Dashboard Supabase → Auth → Google. Aktifkan hook "Before User Created" dan isi `owner_allowlist` dengan email pemilik lewat SQL editor.
3. **Cloudflare**: akun + proyek terhubung ke repo GitHub `salmanfaishal27/lifloo` (build dari `main` untuk produksi, preview dari `develop`); isi variabel/secret di dashboard Cloudflare.
4. **Google backup**: Google Cloud → aktifkan Drive & Sheets API; buat **service account**, simpan kunci JSON langsung ke GitHub Secrets (lalu hapus berkasnya dari mesin); buat folder Drive "LIFLOO Backup" (+ Spreadsheet `LIFLOO Salinan Baca <tahun>` bila memakai opsi A) dan **bagikan ke email service account** sebagai Editor. Bila uji menunjukkan kuota service account bermasalah: buat OAuth client Desktop/Web dan terbitkan refresh token (dibantu skrip, token → GitHub Secrets).
5. **Notion**: *internal integration* "LIFLOO"; halaman induk + database Knowledge & Growth (struktur §3.1, atau minta skrip setup); *Connect* integration ke halaman itu; token ke `.env.local`/Cloudflare secret.
6. Aktifkan **2FA** di Google, Supabase, Cloudflare, GitHub, Notion; siapkan password manager.
7. Aktifkan GitHub **secret scanning + push protection**; repo sebaiknya privat.
8. Putuskan butir §11.1 terutama 1–4 sebelum langkah 3.

---

*Dokumen ini merancang; belum ada kode aplikasi, akun, proyek, atau panggilan API berkredensial yang dibuat. Angka batas dan nama produk diverifikasi dari dokumentasi resmi pada 2026-12-12 dan harus dicek ulang saat implementasi.*
