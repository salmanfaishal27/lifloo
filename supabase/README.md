# supabase/ — migrasi, seed, dan uji LIFLOO

Rancangan lengkap: [`docs/DATA-ARCHITECTURE.md`](../docs/DATA-ARCHITECTURE.md) (v2.1). Berkas di sini **tidak berisi rahasia dan tidak berisi alamat email pemilik**.

| Berkas | Fungsi |
|---|---|
| `migrations/20261212010000_helpers_and_allowlist.sql` | `set_updated_at`, `jakarta_today`, tabel `owner_allowlist`, hook `hook_before_user_created`, `keepalive()` |
| `migrations/20261212010100_finance_tables.sql` | accounts, categories, bills, debts, savings_goals, transactions (income/expense/transfer), budgets |
| `migrations/20261212010200_life_tables.sql` | habits, habit_checkins, goals, milestones, goal_logs, **goal_task_links**, journal_entries, assets, health_logs, agenda_items, app_settings, backup_runs |
| `migrations/20261212010300_views_and_rpc.sql` | `v_account_balances`, `v_monthly_cashflow`, `v_budget_realization`, `v_debt_progress`, `v_savings_progress`, RPC `record_transfer`, `archive_transfer` |
| `migrations/20261212010400_rls_triggers_grants.sql` | RLS owner-only di semua tabel, trigger `updated_at`, `owner_id` tak bisa diubah, hak akses (anon nol; DELETE dicabut untuk data inti) |
| `migrations/20261212020000_financial_health_columns.sql` | Financial Health: `accounts.purpose` (spendable/emergency/other, backfill dari jenis akun, default aman `other`) dan `categories.is_essential/is_fixed/is_debt` (default false); aman dijalankan ulang |
| `migrations/20261212030000_cross_owner_integrity.sql` | **DB-001**: unique `(id, owner_id)` di tabel induk + 10 FK komposit `(kolom, owner_id)` (dibuat `NOT VALID` lalu divalidasi; data lama yang melanggar hanya memicu WARNING, tidak menggagalkan migrasi) |
| `migrations/20261212030100_hardening_triggers_rpc.sql` | **DB-003/004/005** + `bills_validate`: kategori maksimal satu tingkat & jenis konsisten, akun/kategori terarsip ditolak pada UPDATE, `record_transfer` menolak replay setelah arsip (errcode 55000) |
| `migrations/20261212030200_hardening_grants.sql` | **DB-006/009**: `backup_runs` SELECT-only untuk klien; EXECUTE fungsi non-RPC dicabut dari PUBLIC/anon |
| `migrations/20261212030300_debt_savings_progress.sql` | **DB-002 (K2)**: CHECK `debt_id` ⇒ expense, `savings_goal_id` ⇒ sisi masuk transfer; trigger akun tertaut; view utang hanya expense, view tabungan hanya sisi masuk; `record_transfer(..., p_savings_goal_id)` opsional |
| `config.toml` | CLI: Google aktif, signup mati, hook terdaftar; client id/secret lewat `env(...)` |
| `seed.sql` | Data contoh **khusus proyek UJI** (dibangkitkan dari mockup; ada pengaman) |
| `tools/generate-seed.ts` | Pembangkit `seed.sql` dari `lib/adapters/memory/seed.ts` |
| `tests/` | `prelude_pglite.sql` (tiruan peran/`auth` Supabase) + `run-pglite.mjs` (uji tanpa akun cloud) |

Tidak ada tabel tugas/proyek/inbox: **tugas hanya di Notion**. Relasi goal ↔ tugas ada di `goal_task_links` (`notion_page_id` = 32 heksadesimal huruf kecil tanpa tanda hubung).

## 1. Menjalankan migrasi (pilih salah satu)

Lakukan **dulu di proyek UJI**, baru produksi. Jangan jalankan terhadap proyek yang belum Anda buat sendiri.

**A. Supabase CLI** (disarankan; mencatat riwayat migrasi)
```powershell
npx supabase login                      # membuka browser; token tersimpan oleh CLI, bukan di repo
npx supabase link --project-ref <REF>   # REF = ID proyek di Dashboard > Settings > General; diminta database password
npx supabase db push --dry-run          # lihat dulu migrasi apa yang akan diterapkan
npx supabase db push
```
**B. SQL Editor (Dashboard)**: buka tiap berkas di `migrations/` **berurutan menurut nama** (1 → 10), tempel, Run. Berkas dapat dijalankan ulang tanpa error, tetapi urutan tetap wajib.

## 2. Setup sekali setelah migrasi

1. **Isi allowlist** (satu email pemilik; nilainya TIDAK ditaruh di repo). Di SQL Editor, ketik emailnya langsung:
   ```sql
   insert into public.owner_allowlist (email) values (lower('EMAIL_ANDA_DI_SINI'));
   ```
   Atau lewat terminal dengan variabel env `OWNER_EMAIL` (nilainya ada di shell/password manager Anda, bukan di berkas):
   ```powershell
   # $env:OWNER_EMAIL diisi sendiri; DB_URL = connection string dari Dashboard (jangan commit)
   psql $env:DB_URL -v owner_email=$env:OWNER_EMAIL -c "insert into public.owner_allowlist (email) values (lower(:'owner_email'))"
   ```
   Tabel hanya boleh berisi satu baris; kosong = semua pendaftaran ditolak (gagal-tertutup).
2. **Aktifkan hook**: Dashboard → Authentication → Hooks → *Before User Created* → jenis Postgres function → `public.hook_before_user_created`.
3. **Google**: Dashboard → Authentication → Providers → Google → tempel Client ID/Secret (OAuth client Web milik Anda). Jangan tempel di chat/repo.
4. **Login pertama (bootstrap)**: dengan *Allow new users to sign up* mati, pengguna baru dapat ditolak oleh pengaturan itu sendiri (bukan oleh hook). Urutan aman: (a) nyalakan *Allow new users to sign up*; (b) login Google sekali dengan email pemilik; (c) matikan lagi. Selama (a)–(c) hook tetap menolak email lain. ⚠ Perilaku persis toggle ini untuk OAuth belum diuji di sini; alternatif: Authentication → Users → *Add/Invite user* dengan email pemilik lalu login Google.
5. **Keep-alive** (proyek Free dijeda setelah ~7 hari tanpa aktivitas): job harian memanggil `POST {SUPABASE_URL}/rest/v1/rpc/keepalive` dengan header `apikey: <publishable key>` (workflow ada di `.github/`, dikerjakan sesi lain; lihat DATA-ARCHITECTURE §8.2).
6. (Opsional, proyek uji saja) isi data contoh:
   ```sql
   set lifloo.env = 'test';
   -- lalu tempel seluruh isi seed.sql dan jalankan dalam satu kali Run (tanda uji hanya berlaku di sesi yang sama)
   ```
   `seed.sql` menolak jalan tanpa tanda itu dan menolak bila `auth.users` tidak berisi tepat satu pengguna. **Jangan pernah di produksi.**

## 3. Menguji RLS

**Tanpa akun cloud (sudah dijalankan; 263 pemeriksaan lulus, 0 gagal):**
```powershell
$T = Join-Path $env:TEMP "lifloo-pglite"; New-Item -ItemType Directory -Force $T | Out-Null
Push-Location $T; npm init -y | Out-Null; npm i @electric-sql/pglite; Pop-Location
Copy-Item supabase/tests/run-pglite.mjs $T/run.mjs
node $T/run.mjs (Get-Location).Path     # dijalankan dari akar repo; keluaran "HASIL: N lulus, 0 gagal"
```
Cakupan: saldo akun, transfer netral di arus kas, transfer ganda idempoten, nominal ≤ 0 ditolak, check-in ganda ditolak, RLS (pengguna lain = 0 baris & tak bisa menulis, anon ditolak, `auth.uid()` kosong = 0 baris), hak DELETE dicabut, hook allowlist, seed ber-pengaman, migrasi dapat diulang, **referensi lintas-owner ditolak (10 relasi, dua owner)**, isolasi RLS baca/tulis di 19 tabel, `owner_id` tak bisa diubah di semua tabel, anon ditolak (tabel/view/RPC), transfer atomik/duplikat/replay setelah arsip, `backup_runs` tak bisa ditulis klien, izin EXECUTE semua fungsi, idempotensi migrasi 7-9 (data tak berubah), migrasi 7 pada data lama yang melanggar.

**DB-002** (K2: utang = expense, setoran tabungan = sisi masuk transfer ke akun tertaut) diperbaiki di migrasi 10 dan diuji (termasuk data lama yang melanggar).

**Di proyek Supabase uji (belum dijalankan — wajib sebelum produksi):** dengan dua akun Google (pemilik + akun uji yang sementara diizinkan), pastikan di SQL Editor:
```sql
-- meniru pengguna lain: harus mengembalikan 0 baris
begin;
  set local role authenticated;
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
  select count(*) from public.transactions;      -- 0
rollback;
```
dan dari aplikasi/`curl` dengan *publishable key tanpa sesi login*: `GET /rest/v1/transactions` harus 401/permission denied. Cek juga Dashboard → Advisors → Security (tidak boleh ada "RLS disabled").

## 4. Catatan keamanan
- Kunci **secret/service_role** hanya untuk job backup di GitHub Actions; ia melewati RLS (karena itu `backup_runs.owner_id` wajib diisi eksplisit).
- Menambah tabel baru: wajib `enable row level security` + policy owner + masukkan ke daftar di migrasi 5 (atau migrasi baru yang setara). Uji `run-pglite.mjs` gagal bila ada tabel `public` tanpa RLS.
- Data keuangan tidak punya hak DELETE untuk peran aplikasi: "hapus" = `archived_at`.

## 5. Memperbarui seed
`seed.sql` dibangkitkan dari `lib/adapters/memory/seed.ts` (data dan enum UI berbahasa Inggris; uji PGlite memakai nama Inggris itu). Bila data/enum mockup berubah, perbarui peta di `tools/generate-seed.ts`, jalankan `npx tsx supabase/tools/generate-seed.ts > supabase/seed.sql`, lalu ulangi uji PGlite (angka saldo di `run-pglite.mjs` bergantung pada data ini).

## 6. Staging test checklist (WAJIB di proyek Supabase staging; tidak dapat direproduksi di PGlite)
PGlite = Postgres asli tetapi **bukan** Supabase: tidak ada klaim JWT nyata, peran bawaan, PostgREST, Auth, atau default ACL Supabase. Jalankan ini di proyek **staging** (bukan production) setelah `db push`, lalu catat hasilnya:

1. **Migrasi** — `npx supabase db push --dry-run` lalu push berurutan 1-10 tanpa error; jalankan ulang migrasi 7-10 (SQL Editor) tanpa error. Cek `select conname, convalidated from pg_constraint where conname like '%_owner_fk'` → 10 baris, semua `true` (bila ada WARNING "Data lama melanggar", perbaiki data lalu jalankan ulang migrasi 7).
2. **Default ACL (DB-009)** — `select p.proname, has_function_privilege('anon', p.oid,'execute') anon, has_function_privilege('authenticated', p.oid,'execute') auth from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'`: `anon` hanya `true` untuk `keepalive`; fungsi trigger tidak boleh di-EXECUTE anon. Cek juga `select * from pg_default_acl`. Panggil `POST /rest/v1/rpc/tx_validate` dengan publishable key tanpa login → harus ditolak/404.
3. **Klaim JWT & RLS lewat PostgREST** — dengan dua akun (pemilik + akun uji sementara di allowlist), dari klien nyata: A tidak melihat/mengubah baris B di semua 19 tabel; `anon` (publishable key tanpa sesi) mendapat 401/permission denied untuk tabel, view, dan `rpc/record_transfer`; `UPDATE ... SET owner_id` ditolak. Ulangi dengan SQL: `set local role authenticated; select set_config('request.jwt.claims','{"sub":"<uuid>","role":"authenticated"}', true);`.
4. **Referensi lintas-owner lewat API** — sebagai A, `POST /rest/v1/habit_checkins` dengan `habit_id` milik B → 409/23503 (ulangi untuk 10 relasi di migrasi 7).
5. **Hook Auth** — hook "Before User Created" terpasang ke `public.hook_before_user_created`; email non-allowlist ditolak (403) pada login Google; email pemilik lolos; perilaku toggle *Allow new users to sign up* untuk OAuth (bootstrap §2).
6. **Concurrency transfer** — dua koneksi paralel memanggil `record_transfer` dengan `p_op_id` sama (mis. dua tab/skrip `Promise.all` lewat RPC): hasil tepat 2 baris. Juga: transfer + `archive_transfer` bersamaan tidak meninggalkan pasangan separuh.
7. **Replay setelah arsip (DB-005)** — lewat RPC: `record_transfer` ulang dengan op_id yang sudah diarsipkan → error `55000` (HTTP 400/409 dengan kode itu), tanpa transfer aktif baru.
8. **backup_runs (DB-006)** — sebagai pengguna login: `POST /rest/v1/backup_runs` ditolak (42501); `GET` mengembalikan baris miliknya; job backup dengan kunci secret (service_role) tetap bisa menulis.
9. **Advisors** — Dashboard → Advisors (Security & Performance): tidak ada "RLS disabled", "function search_path mutable", atau "security definer view"; catat peringatan sisa.
10. **Batas baris PostgREST** — pastikan respons tabel besar tidak terpotong diam-diam (default 1000 baris) bila adapter nanti memuat semua data.
