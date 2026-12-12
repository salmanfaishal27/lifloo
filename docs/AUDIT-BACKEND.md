# LIFLOO — Audit Backend (Phase 1 repositori + audit Phase 2 keamanan database)

> Tanggal: 2026-12-12 · Branch `develop` (HEAD awal `f1d2a00`) · Sumber tugas: `docs/BACKEND-HARDENING-BRIEF.md`.
> **Tahap AUDIT saja.** Tidak ada kode aplikasi, migrasi, workflow, atau konfigurasi yang diubah. Tidak ada akun Supabase/Cloudflare yang disentuh; satu-satunya kontak ke production adalah `GET`/`HEAD` read-only.
> Semua klaim "Terbukti" berasal dari skrip yang benar-benar dijalankan (bagian 3). Klaim lain diberi label status bukti.

---

## 0. Ringkasan eksekutif

**Kondisi umum: fondasi database bagus, tetapi belum siap menyimpan data nyata.** Skema, RLS owner-only, hook allowlist, view `security_invoker`, dan transfer atomik sudah dirancang cermat; seluruh tes yang ada lulus (85 PGlite, 249 vitest, lint, tsc). Namun:

1. **Aplikasi belum punya autentikasi nyata.** Guard route hanya memeriksa cookie `lifloo_demo_session=1` yang bisa dibuat siapa pun. Selama masih data contoh itu tidak berbahaya; begitu Supabase tersambung, ini adalah penghalang utama (APP-001).
2. **Deploy production tidak bergantung pada CI.** `deploy.yml` berjalan pada setiap push ke `main` tanpa menunggu lint/tes/build; dan bila secrets kosong, job tetap hijau padahal tidak men-deploy apa pun (CI-001, CI-002).
3. **Integritas lintas-owner hanya setengah.** Hanya 4 dari ±14 relasi yang dijaga trigger/FK komposit (`transactions→accounts/categories`, `budgets→categories`, `categories→parent`, `goal_task_links→milestones`). Sembilan relasi lain menerima ID milik owner lain — **terbukti dengan repro** (DB-001). Risiko praktis rendah selama hanya satu pengguna lolos hook allowlist, tetapi brief mewajibkan pertahanan berlapis.
4. **View progres utang/tabungan salah hitung** bila transaksi jenis `transfer`/`income` membawa `debt_id`/`savings_goal_id` (**terbukti**, DB-002). Belum berdampak karena UI belum memakai utang/tabungan.
5. Beberapa celah kecil di trigger (kategori 3 tingkat, update ke akun terarsip, replay `record_transfer` setelah arsip, `backup_runs` dapat ditulis klien).

**Tidak ditemukan celah Critical.** Tidak ada rahasia di working tree maupun riwayat git (pencarian pola; tidak ada nilai yang dicetak). Perlindungan yang sudah benar **tidak** ditandai sebagai bug (lihat §5.3).

**Jumlah temuan: 0 Critical · 2 High · 6 Medium · 13 Low · 8 Info** (total 29; rincian §5).

**Ringkasan bukti eksekusi** (rincian §3): `run-pglite.mjs` **85 lulus / 0 gagal**; `npm test` **249 lulus / 0 gagal (12 berkas)**; `npm run lint` **0 error, 1 warning**; `npx tsc --noEmit` **exit 0**; repro audit: 26 skenario dijalankan (lihat §3.2).

---

## 1. Peta arsitektur (Phase 1)

### 1.1 Pola yang ada
| Lapisan | Lokasi | Keadaan |
|---|---|---|
| Domain murni | `lib/domain/*` (finance, goals, habits, tasks, time, money, `financial-health/*`) | Dites vitest (249 tes). Financial Health dihitung **di TypeScript** (bukan SQL). |
| Antarmuka | `lib/repositories/index.ts` — `CrudRepository<T>` + repo khusus; `loadSnapshot()` memuat semua modul sekaligus | Semua async; ID `string`. |
| Adapter | `lib/adapters/memory/*` (seed + CRUD in-memory), `adapters/browser/local-dismissals` (localStorage) | Hanya ini yang ada. Belum ada adapter Supabase/Notion/Sheets. |
| Composition root | `lib/container.ts` — `createContainer()` memanggil adapter memory + dismissals localStorage | **Dipanggil dari komponen klien** (`components/providers/app-provider.tsx`, `"use client"`, `useState(() => createContainer())`). Jadi seluruh akses data sekarang terjadi di browser. |
| Auth | `lib/auth/demo-session.ts` (set cookie dari JS), `middleware.ts` (cek `=== "1"`), `app/login/login-form.tsx` (kata sandi apa saja ≥ 8 karakter) | Simulasi, terdokumentasi jujur di kode. |
| Deploy | `wrangler.jsonc` (Worker `lifloo`, env `staging` = `lifloo-staging`), OpenNext, `.github/workflows/{ci,deploy}.yml` | Production berjalan di `lifloo.salman-3d9.workers.dev` (cek GET: `/overview` → 307 `/login`; `/login` 200). |
| Database | `supabase/migrations/*` (6 berkas), `seed.sql` (dibangkitkan), `config.toml`, `tests/` | Belum terhubung ke aplikasi; belum dijalankan di proyek nyata. |

Tidak ada route handler, server action, atau `app/api` — aplikasi 100% klien untuk data. **Keputusan terbuka penting:** adapter Supabase akan berjalan di browser (publishable key + RLS) atau lewat server action/route handler? Ini menentukan desain cookie/sesi (lihat §4.1, §6).

### 1.2 Model data & relasi (dari migrasi, bukan asumsi)
20 tabel `public` (19 tabel data + `owner_allowlist`) — cocok dengan DATA-ARCHITECTURE §2.2. Semua punya `owner_id uuid default auth.uid() → auth.users ON DELETE RESTRICT`.

```
accounts ◄── transactions ──► categories(parent_id self) ◄── budgets
   ▲  ▲          │  │  └──► bills ─► categories
   │  │          │  └─────► debts
   │  │          └────────► savings_goals ─► accounts
   │  └─ goals.linked_account_id
habits ◄── habit_checkins        goals ◄── milestones ◄─(goal_id,id)── goal_task_links ──► goals
                                 goals ◄── goal_logs
standalone: journal_entries, assets, health_logs, agenda_items, app_settings, backup_runs, owner_allowlist
```
Transfer = dua baris `transactions` (`out`/`in`) berbagi `transfer_group_id`. View: `v_account_balances`, `v_monthly_cashflow`, `v_budget_realization`, `v_debt_progress`, `v_savings_progress` (semua `security_invoker=true`). RPC: `record_transfer`, `archive_transfer` (keduanya `SECURITY INVOKER`), `keepalive` (`SECURITY DEFINER`).

### 1.3 Ketergantungan & idempotensi migrasi
Urutan nama berkas = urutan eksekusi: 010000 (helper+allowlist+hook) → 010100 (finance; memakai `jakarta_today` dari 1) → 010200 (life; FK komposit goal_task_links) → 010300 (views/RPC; butuh tabel 2) → 010400 (RLS+trigger+grant; daftar tabel **hardcoded**, wajib diperbarui untuk tabel baru) → 020000 (kolom Financial Health, `ADD COLUMN IF NOT EXISTS` + backfill hanya saat kolom baru dibuat). Semua memakai `IF NOT EXISTS`/`CREATE OR REPLACE`/`DROP … IF EXISTS`. **Terbukti:** menjalankan ulang seluruh migrasi tidak error, dan migrasi 6 pada data lama tidak menimpa pilihan pemilik (tes PGlite). Catatan: `CREATE OR REPLACE VIEW` gagal bila kolom view berubah urutan/tipe — migrasi masa depan yang mengubah view harus `DROP VIEW` dulu (Info, INFO-005).

### 1.4 Mekanisme keamanan yang sudah ada (dan terbukti bekerja)
RLS aktif di 20/20 tabel; policy `FOR ALL TO authenticated USING/WITH CHECK owner_id = (select auth.uid())`; `anon` dicabut dari semua tabel/view; trigger `forbid_owner_change`; hak DELETE dicabut kecuali 3 tabel (check-in, tautan, settings); allowlist 1 baris + hook fail-closed; `search_path=''` di semua fungsi; CHECK nominal > 0 dan ≤ 1e12; unique index transfer per sisi; constraint trigger deferred untuk pasangan transfer; `enable_signup=false`, anonymous sign-in mati, email signup mati di `config.toml`.

### 1.5 Konsistensi docs ↔ kode ↔ migrasi
- **Tugas hanya di Notion — konsisten.** Tidak ada tabel `tasks/projects/inbox` (juga dicek tes). Sisa terkait tugas hanya `goal_task_links` (ID halaman Notion, sah menurut desain) dan `backup_runs.notion_task_count` (metadata backup). Tidak ada sisa kolom tugas.
- `docs/DATA-ARCHITECTURE.md §2.5` menyebut **72** pemeriksaan; README menyebut 85; eksekusi nyata **85** → docs usang (DOC-001).
- `supabase/README.md §2.5` menyebut keep-alive "workflow ada di `.github/`, dikerjakan sesi lain" — **belum ada** `keepalive` workflow di repo (hanya `ci.yml`, `deploy.yml`) (DOC-002).
- DATA-ARCHITECTURE §4.1 menyebut header keamanan (HSTS/CSP/X-Frame-Options) — **belum diterapkan**: `next.config.mjs` tanpa `headers()`, respons production `/login` hanya membawa `Cache-Control` (APP-005).
- Antarmuka `Repositories` memuat `tasks`, `inbox`, `notes`, `growth` (Notion), `workspace` (prefs/devices/backups), `dismissals` — bukan semuanya Supabase. Tidak ada antarmuka untuk `debts`, `savings_goals`, `goal_task_links`, `health_logs` terstruktur, `app_settings` (disembunyikan di `workspace`).

### 1.6 Belum diimplementasi
Auth nyata; klien Supabase; adapter Supabase/Notion/Sheets; RPC `get_overview`; workflow backup & keepalive; test DB di CI; header keamanan; tes untuk temuan di bawah; RPC edit transfer; UI utang/tabungan; staging Supabase.

### 1.7 Risiko regresi saat memory → Supabase
| Perbedaan | Dampak | Mitigasi |
|---|---|---|
| ID memory `"a1001"` vs `uuid` | Kode/UI yang membangun ID atau membandingkan string | Adapter memetakan; hindari parse ID di UI |
| `Transaction.category` + `subcategory` **berupa nama** vs `category_id` | Nama ganda/ganti nama memutus tautan; `CategoryRepository` berbasis nama | Adapter resolusi nama→id; unique `(owner,kind,lower(name),parent)` sudah ada |
| Transfer = 1 objek dengan `toAccountId` vs 2 baris | Daftar transaksi dobel; edit/hapus satu sisi gagal | Adapter menggabungkan per `transfer_group_id`; semua tulis lewat RPC; **RPC edit transfer belum ada** (INFO-001) |
| Enum UI (`"Bank"`, `"Active"`, `"bangun"`, `"nilai"`, `"One-time"`) vs enum DB (`bank`, `active`, `build`, `value`, `once`) | Salah petakan = data gagal disimpan | Tabel pemetaan di adapter + tes kontrak sama untuk memory & Supabase |
| `remove()` memory = hapus; DB = `archived_at` (DELETE dicabut) | Item "terhapus" muncul lagi bila adapter lupa filter `archived_at is null` | Filter di adapter; tes kontrak |
| `Budget.month` `YYYY-MM` vs `period` tanggal 1 | Salah periode | Pemetaan |
| `loadSnapshot` mengambil **semua** data sekaligus | PostgREST membatasi baris per respons (default 1000, belum terverifikasi) → data terpotong diam-diam | Paginasi/filter periode di adapter; RPC `get_overview` |
| Container dibuat di klien (`useState`) | Adapter Supabase berjalan di browser bila tidak diubah → perlu sesi di browser | Putuskan: browser+RLS (sederhana) vs server action (lebih ketat) |
| `Goal.log` array tuple, `HealthData` bentuk khusus vs tabel `goal_logs`/`health_logs` | Pemetaan non-trivial | Adapter per modul, dites |
| Nominal JS `number` vs `bigint` | Aman sampai 2^53 (≈9e15); batas DB 1e12/baris | Info saja |

---

## 2. Audit SQL — ringkasan per area

### (A) Integritas referensial lintas-owner
`✔` = dijaga, `✘` = hanya FK id biasa (terbukti menerima ID owner lain di PGlite).

| Relasi | Status | Mekanisme / bukti |
|---|---|---|
| transactions.account_id | ✔ | trigger `tx_validate` (X11 ditolak 23503) |
| transactions.category_id | ✔ | `tx_validate` (X12 ditolak) |
| budgets.category_id | ✔ | `budgets_validate` (X13) |
| categories.parent_id | ✔ | `categories_validate` saat insert/update baris itu (X14); **tetapi** lihat DB-003 |
| goal_task_links.milestone_id ↔ goal | ✔ | FK komposit `(goal_id, milestone_id)` (dites) — memastikan *milestone satu goal*, bukan satu owner |
| transactions.bill_id / debt_id / savings_goal_id | ✘ | X8, X9, X10 diterima |
| habit_checkins.habit_id | ✘ | X1 |
| milestones.goal_id | ✘ | X2 |
| goal_logs.goal_id | ✘ | X3 |
| goal_task_links.goal_id (dan milestone) | ✘ | X4 |
| goals.linked_account_id | ✘ | X5 |
| savings_goals.account_id | ✘ | X6 |
| bills.category_id (juga tak ada cek `kind='expense'`) | ✘ | X7 |

Akar masalah: pemeriksaan FK dijalankan sebagai pemilik tabel sehingga **tidak tunduk RLS**; policy hanya memeriksa `owner_id` baris anak.

### (B) Integritas keuangan
- ✔ `amount > 0 and ≤ 1e12` (transaksi), `principal/target_amount > 0`, `budgets.amount ≥ 0`; nominal 0/negatif ditolak lewat insert langsung dan RPC (dites).
- ✔ Transfer: dua sisi, akun berbeda, nominal/tanggal/status arsip sama (constraint trigger deferred); idempoten dengan advisory lock; `archive_transfer` mengarsipkan keduanya; arsip satu sisi ditolak saat commit (dites).
- ✔ Saldo, arus kas, realisasi anggaran benar terhadap seed (angka dites; transfer tidak masuk arus kas; arsip transfer mengembalikan saldo).
- ✘ DB-002: `v_debt_progress`/`v_savings_progress` menjumlah **semua** transaksi ber-`debt_id`/`savings_goal_id` tanpa filter jenis.
- ✘ DB-004/DB-005/DB-007 (di bawah).
- Catatan desain (bukan bug): mengarsipkan transaksi tunggal = soft-delete → saldo/anggaran historis ikut berubah (disengaja; sama seperti "hapus"). Akun dengan transaksi aktif boleh diarsipkan; saldonya tetap dihitung di view (Info, INFO-003).
- Financial Health dihitung di TS dari data yang disediakan adapter; kebenarannya bergantung adapter menyaring `archived_at` dan memetakan transfer (lihat §1.7).

### (C) RLS & hak akses
20/20 tabel RLS; policy owner-only `FOR ALL` dengan `WITH CHECK`; `forbid_owner_change` (F10 ditolak 42501); `anon` ditolak di tabel, view, `record_transfer`; view `security_invoker` (pengguna lain melihat 0 baris di view); RPC `SECURITY INVOKER` sehingga RLS berlaku. `owner_allowlist`: RLS + policy hanya `supabase_auth_admin`. `service_role` tidak dipakai kode aplikasi (grep: tidak ada referensi). Temuan: DB-006 (`backup_runs` bisa ditulis klien).
**Belum bisa dibuktikan di PGlite:** `auth.uid()` via `request.jwt.claims` JSON (PGlite memakai GUC lama `request.jwt.claim.sub`), peran bawaan Supabase (`supabase_admin`, `authenticator`), default ACL Supabase, PostgREST (hak akses via HTTP), Advisors.

### (D) Fungsi
| Fungsi | DEFINER? | search_path | EXECUTE | Penilaian |
|---|---|---|---|---|
| `set_updated_at` | invoker | `''` | PUBLIC (default) | Trigger; aman. `created_at` tidak dilindungi (INFO-004). |
| `jakarta_today` | invoker | `''` | PUBLIC/anon | Aman; `anon` dapat memanggil lewat RPC — tak berbahaya (LOW DB-009). |
| `hook_before_user_created` | invoker, `stable` | `''` | hanya `supabase_auth_admin` (**terbukti** `anon=false authenticated=false`) | Benar & fail-closed. Dibaca RLS policy auth_admin. Tidak ada SQL dinamis. |
| `keepalive` | **definer** | `''` | PUBLIC dicabut; anon+authenticated | Hanya mengembalikan `now()`; aman. Tidak membocorkan isi allowlist. |
| `record_transfer` | invoker | `''` | PUBLIC+anon dicabut; authenticated | Validasi input lengkap; advisory lock; lihat DB-005, DB-008. |
| `archive_transfer` | invoker | `''` | idem | Aman; tunduk RLS. |
| Fungsi trigger (`tx_validate`, `categories_validate`, `budgets_validate`, `tx_transfer_pair_guard`, `forbid_owner_change`) | invoker | `''` | PUBLIC default | Tidak bisa dipanggil langsung sebagai fungsi biasa (trigger function); aman. |

Tidak ada `EXECUTE`/dynamic SQL dengan input pengguna; satu-satunya SQL dinamis ada di blok `DO` migrasi dengan `format(%I)` pada daftar tetap → tidak ada risiko injeksi.

---

## 3. Bukti eksekusi

Semua dijalankan pada 2026-12-12, Windows, Node dari mesin lokal, branch `develop`.

### 3.1 Tes yang ada
| Perintah | Hasil |
|---|---|
| `node run.mjs <repo>` (salinan `supabase/tests/run-pglite.mjs`, `@electric-sql/pglite` dipasang di folder scratchpad di luar repo) | **`HASIL: 85 lulus, 0 gagal`**, exit 0 (85 baris `ok`, 0 `FAIL`) |
| `npm test` (vitest 5.1.2) | **12 berkas lulus, 249 tes lulus, 0 gagal**, exit 0 (~0,7 dtk) |
| `npm run lint` | exit 0: **0 error, 1 warning** (`supabase/tests/run-pglite.mjs:26:15 no-unused-expressions`) — kosmetik (LOW CI-007) |
| `npx tsc --noEmit` | exit 0, tanpa keluaran |

Catatan: `@electric-sql/pglite` **bukan** devDependency repo; runner harus dijalankan manual dari folder sementara → tidak berjalan di CI (CI-003).

### 3.2 Repro audit (skrip `repro.mjs`, scratchpad di luar repo; PGlite, dua owner A dan B)
Keluaran ringkas (`DITERIMA` = operasi sukses padahal seharusnya dicegah, kecuali dinyatakan "dijaga"):

```
X1  habit_checkins -> habit B           DITERIMA      X8  transactions.bill_id -> tagihan B   DITERIMA
X2  milestones -> goal B                DITERIMA      X9  transactions.debt_id -> utang B     DITERIMA
X3  goal_logs -> goal B                 DITERIMA      X10 transactions.savings_goal_id -> B   DITERIMA
X4  goal_task_links -> goal+milestone B DITERIMA      X11 tx.account_id -> akun B             DITOLAK 23503 (dijaga)
X5  goals.linked_account_id -> akun B   DITERIMA      X12 tx.category_id -> kategori B        DITOLAK 23514 (dijaga)
X6  savings_goals.account_id -> akun B  DITERIMA      X13 budgets -> kategori B               DITOLAK 23514 (dijaga)
X7  bills.category_id -> kategori B     DITERIMA      X14 categories.parent_id -> B           DITOLAK 23503 (dijaga)
F1  dua sisi transfer disisipkan langsung dgn savings_goal_id -> v_savings_progress.saved = 200 (seharusnya 100 / 0)
F2  income ber-debt_id 700 -> v_debt_progress paid=700 remaining=4300
F3  re-parent -> KatA2 -> KatA -> KatA3 (3 tingkat)  DITERIMA
F4  ubah kind induk jadi income, anak tetap expense  DITERIMA
F5  update transaksi ke akun yang sudah diarsipkan   DITERIMA
F6  record_transfer(op_id) setelah archive_transfer(op_id) -> sukses, 0 baris aktif
F7  archive_transfer kedua kali                      DITOLAK P0002 (perilaku wajar)
F8  authenticated INSERT backup_runs status 'ok'      DITERIMA
F9  opening_balance 9e18 + tx 1e12 -> view saldo tetap jalan (tidak overflow; bukan temuan)
F10 update owner_id                                   DITOLAK 42501 (dijaga)
F11 klien menimpa created_at                          DITERIMA
X15 owner B memakai op_id milik A                     DITOLAK 23505 (pesan unique index)
```
Hak EXECUTE per fungsi (kueri `has_function_privilege`): `hook_before_user_created` anon=false authenticated=false; `record_transfer`/`archive_transfer` anon=false; `keepalive` anon=true (sengaja); fungsi trigger & `jakarta_today` anon=true karena default PUBLIC (PGlite). Semua fungsi `search_path=""`.

**Keterbatasan PGlite → wajib dicek di Supabase staging:** (1) default ACL asli Supabase (`supabase_admin`/`postgres` memberi EXECUTE ke `anon/authenticated` otomatis) dan efek `ALTER DEFAULT PRIVILEGES` tanpa `FOR ROLE`; (2) `auth.uid()` via klaim JWT sebenarnya & PostgREST; (3) hook benar-benar terpasang di Auth dan alur OAuth Google/bootstrap signup; (4) concurrency dua koneksi pada advisory lock `record_transfer`; (5) `pg_cron`/ekstensi tidak dipakai; (6) Advisors keamanan/performa; (7) batas baris PostgREST.

---

## 4. Audit sisi aplikasi

### 4.1 Auth demo & penggantian
- `startDemoSession()` menulis cookie dari JS (bukan httpOnly, tanpa tanda tangan); `middleware.ts` menerima `=== "1"`. Siapa pun dapat membuat cookie itu → bukan kontrol akses. Login form menerima sandi apa saja ≥ 8 karakter (`APP-001`, High bila data nyata).
- Yang harus diganti: `lib/auth/demo-session.ts`, `login-form.tsx` (tombol Google `signInWithOAuth`), `middleware.ts` (refresh sesi + `getClaims()`), tombol logout (`signOut`), plus pemeriksaan ulang di setiap server action/route handler (middleware saja tidak cukup). Route `/auth/callback` baru diperlukan (PKCE code exchange).
- **Fakta dari dokumentasi resmi (dibaca 2026-12-12 via halaman Supabase & OpenNext):** `@supabase/ssr` menyediakan `createServerClient`/`createBrowserClient` dengan cookie `getAll/setAll`; guide Next.js memakai `getClaims()` untuk melindungi halaman (bukan `getSession()` di server); file `middleware.ts` dipakai di Next ≤ 15 (repo: Next 15.5.29 → tetap `middleware.ts`, bukan `proxy.ts`); respons middleware harus meneruskan cookie baru dan header `Cache-Control/Expires/Pragma`; refresh token sekali pakai → hindari refresh ganda di dua tempat. OpenNext Cloudflare: runtime **Node** (edge runtime tidak didukung), `nodejs_compat` + compatibility_date ≥ 2024-09-23 (repo sudah memenuhi); "Node middleware" tercatat **experimental** sejak `@opennextjs/cloudflare` 1.20.3.
- **Belum terverifikasi (tandai "perlu uji di staging"):** kompatibilitas `@supabase/supabase-js` & `@supabase/ssr` dengan runtime Workers (halaman Supabase tidak menyebut Workers sama sekali); apakah middleware Next 15 biasa (non-edge) berjalan baik di OpenNext 1.21 — harus diuji dengan build+preview nyata; apakah hook "Before User Created" hanya jalan saat pembuatan user (dokumen tidak menyatakan eksplisit); perilaku toggle *Allow new users to sign up* untuk OAuth (sudah ditandai belum teruji di README).
- Pertimbangan arsitektur: `NEXT_PUBLIC_*` **dibakukan saat build** — `deploy:staging`/`deploy` memanggil `opennextjs-cloudflare build` di runner GitHub, jadi URL/publishable key staging vs production harus disuplai ke langkah build per-environment (bukan hanya `wrangler vars`) (APP-004).

### 4.2 Variabel lingkungan & rahasia
- `.env.example`, `.dev.vars.example`: hanya nama; `.gitignore` mengecualikan `.env*`/`.dev.vars*`/`*.zip`; hanya dua berkas contoh yang dilacak.
- `wrangler.jsonc` berisi hanya `APP_ENV`, `APP_TIMEZONE` (publik).
- **Pemindaian rahasia:** pola `sb_secret_…`, JWT `eyJ…`, `GOCSPX-…`, `ghp_…`, `ntn_…`, blok `PRIVATE KEY`, `service_role = '…'`, `AKIA…` pada pohon kerja **dan seluruh riwayat git (`git log --all -G`)** → **0 kecocokan bernilai rahasia**. Dua kecocokan teks di `docs/DATA-ARCHITECTURE.md:171-172` hanyalah awalan jenis kunci dalam tabel dokumentasi (bukan nilai). Dua berkas `.zip` ada di root tetapi **tidak dilacak** git. (INFO-006)
- `.env.example` sebagian duplikat dengan `.dev.vars.example` dan menyebut `NOTION_DB_TASKS_MIRROR` padahal tugas "tanpa mirror" (DOC-003).

### 4.3 Workflow
- **ci.yml** (push + PR, tanpa rahasia): lint, tsc, vitest, `build:cf`, wrangler `--dry-run`. Baik. Kurang: tes DB, `npm audit`, pemindai rahasia, `actions` tidak di-pin SHA.
- **deploy.yml**: `push` ke `main`/`develop` → deploy. (1) **Tidak ada `needs`/gate ke CI** — cek yang gagal tidak menghentikan deploy production, dan tidak ada langkah lint/tes sendiri; `npm run deploy` hanya membangun lalu deploy. (2) Bila `CLOUDFLARE_API_TOKEN`/`ACCOUNT_ID` kosong, semua langkah deploy dilewati dan **job tampil hijau** (hanya `::notice::`/summary). (3) Satu pasang secrets dipakai untuk staging dan production; tanpa GitHub Environments/persetujuan manual. (4) Tidak ada langkah migrasi DB (benar — jangan otomatis). Saya **tidak dapat memastikan** dari sini apakah production sekarang di-deploy lewat workflow ini atau cara lain (secrets tidak terlihat).
- Dependensi: `next 15.5.29`, `react 19`, `@opennextjs/cloudflare`, `lucide-react` (dipakai di `components/ui/icon.tsx`), tooling dev. Tidak ada dependensi yang jelas tidak dipakai. Akan ditambah: `@supabase/supabase-js`, `@supabase/ssr`, `@electric-sql/pglite` (dev, agar tes DB bisa di CI).

---

## 5. Temuan

Legenda bukti: **T** = Terbukti dengan repro · **K** = Terbaca dari kode · **S** = Perlu uji di staging.
"Masalah nyata" = berdampak/dapat direproduksi pada konfigurasi sekarang; "Teoretis" = butuh prasyarat yang saat ini tidak ada (mis. pengguna kedua).

### 5.1 Masalah nyata

| ID | Sev | Lokasi | Masalah & skenario | Bukti | Usulan perbaikan | Berkas | Risiko regresi |
|---|---|---|---|---|---|---|---|
| APP-001 | **High** | `middleware.ts:10-21`, `lib/auth/demo-session.ts:13`, `app/login/login-form.tsx` | Cookie `lifloo_demo_session=1` dapat dibuat siapa pun lewat DevTools → akses semua rute. Sandi apa saja ≥ 8 karakter diterima. Aman hanya karena data masih contoh; **begitu adapter Supabase aktif tanpa auth nyata, RLS akan menolak semua (user = anon) atau — bila dipaksa dengan key lain — membuka data**. | K (+ terdokumentasi di kode) | Ganti dengan Supabase Auth Google + `getClaims()` di middleware dan setiap server action | middleware.ts, lib/auth/*, login-form, route callback baru | Sedang: seluruh alur masuk/keluar & e2e manual |
| CI-001 | **High** | `.github/workflows/deploy.yml:5-9,22-` | Deploy production berjalan pada push ke `main` **tanpa menunggu/mewajibkan** lint/tsc/tes/build. Merge yang merusak tetap ter-deploy (job `deploy` hanya memanggil `npm run deploy`; kegagalan build memang menggagalkan job, tetapi lint/tes/tsc tidak pernah dicek). Melanggar brief §9. | K | Jadikan deploy `needs` ke job verify (workflow_call dari ci.yml / satu workflow), GitHub Environment `production` dengan persetujuan | deploy.yml, ci.yml | Rendah-sedang (jangan memutus deploy yang jalan: uji di develop dulu) |
| CI-002 | Medium | `deploy.yml:25-45` | Secrets kosong → langkah deploy dilewati, job hijau, tampak seperti rilis sukses. Skenario: secret kedaluwarsa/dihapus → "deploy" berhasil palsu, production basi tanpa alarm. | K | Gagalkan job (`exit 1`) bila secret kosong untuk `main`; atau cek eksplisit & `::error::` | deploy.yml | Rendah |
| DB-001 | Medium | `…010100_finance_tables.sql` (bills.category_id, savings_goals.account_id, transactions.bill_id/debt_id/savings_goal_id), `…010200_life_tables.sql` (habit_checkins.habit_id, goals.linked_account_id, milestones.goal_id, goal_logs.goal_id, goal_task_links.goal_id) | Sembilan relasi hanya FK id; FK mem-bypass RLS. Pengguna A dapat menautkan barisnya ke ID milik B (bila B ada) dan bergantung pada data B; trigger/view bisa menyebar efeknya. Praktis hanya mungkin bila ada dua user lolos hook (hook membatasi satu email) → pertahanan berlapis, bukan eksploitasi hari ini. | **T** (X1–X10) | Migrasi **baru** (jangan ubah lama): unique `(id, owner_id)` di tabel induk + FK komposit `(parent_id, owner_id)`; atau trigger validasi seperti `tx_validate` (lebih ringan, konsisten gaya sekarang). Perlu `NOT VALID` + `VALIDATE` bila ada data | migrasi baru 7, tes PGlite | Sedang: FK komposit + `ON DELETE RESTRICT` konsisten dengan desain; trigger menambah biaya kecil per insert |
| DB-002 | Medium | `…010300_views_and_rpc.sql:41-56` (v_debt_progress, v_savings_progress) | Menjumlah semua transaksi ber-`debt_id`/`savings_goal_id` tanpa filter jenis & tanpa aturan jenis di trigger: dua sisi transfer menghitung ganda (saved=200 untuk transfer 100); `income` ber-debt_id dihitung "paid". Skenario: kontribusi tabungan dicatat sebagai transfer ke akun tabungan → progres 2×. Belum terlihat di UI (utang/tabungan belum dipakai). | **T** (F1, F2) | Tentukan model kontribusi/pembayaran (mis. hanya `expense` untuk utang; hanya sisi `in` ke `savings_goals.account_id` untuk tabungan) lalu: CHECK/trigger "debt_id ⇒ type='expense'" dan filter view; tes | migrasi baru, views | Rendah (fitur belum dipakai) — **butuh keputusan pemilik** soal model |
| DB-003 | Low | `…010100…:31-44` `categories_validate` | Trigger hanya memeriksa baris yang diubah, bukan anak-anaknya: memindahkan induk menjadi subkategori menghasilkan 3 tingkat; mengubah `kind` induk membuat anak tak sejenis (merusak realisasi anggaran & aturan "satu tingkat"). | **T** (F3, F4) | Tambah cek "baris ini punya anak" saat `parent_id` diisi/`kind` berubah | migrasi baru | Rendah |
| DB-004 | Low | `…010100…:131-145` `tx_validate` | Pemeriksaan "akun arsip" hanya `INSERT`; UPDATE dapat memindah transaksi ke akun terarsip. Kategori terarsip tidak dicek sama sekali. | **T** (F5) | Cek juga pada UPDATE bila `account_id` berubah | migrasi baru | Rendah |
| DB-005 | Low | `…010300…:66-110` `record_transfer` | Pemanggilan ulang dengan `p_op_id` yang transfernya sudah **diarsipkan** mengembalikan sukses tanpa membuat transfer baru (hasil: 0 baris aktif). Klien yang retry dengan kunci lama mengira transfer tercatat. | **T** (F6) | Bila grup ada dan terarsip → raise error khusus | migrasi baru (`create or replace`) | Rendah |
| DB-006 | Low | `…010400…:21-23` | `authenticated` punya INSERT/UPDATE di `backup_runs`; klien dapat memalsukan riwayat backup "ok" (menipu UI Settings/pemantauan). Tabel dirancang ditulis job `service_role`. | **T** (F8) | `revoke insert, update … from authenticated` (cukup SELECT) untuk `backup_runs` | migrasi baru | Rendah (belum ada pemakai) |
| DB-007 | Low | `…010400…` grant `transactions` | Klien dapat menyisipkan pasangan transfer langsung (mem-bypass `record_transfer`): sah menurut guard, tapi tanpa idempotensi, dan boleh membawa `bill_id/debt_id/savings_goal_id` (→ DB-002). | **T** (F1) | Aturan jenis di DB-002; adapter hanya lewat RPC | — | — |
| CI-003 | Medium | `.github/workflows/ci.yml`, `package.json` | Tes DB (85 pemeriksaan) tidak ada di CI dan `pglite` bukan devDependency → regresi migrasi tidak tertangkap otomatis. | K | Tambah `@electric-sql/pglite` (dev) + script `test:db` + langkah CI; ubah runner agar menerima path repo | package.json, ci.yml, tests | Rendah |
| APP-002 | Medium | `components/providers/app-provider.tsx:33` | `createContainer()` dibuat di komponen klien → adapter Supabase akan jalan di browser; sesi/cookie, penanganan kegagalan jaringan, dan pemuatan `loadSnapshot` (semua data sekaligus) perlu didesain ulang (loading/error state, paginasi, batas 1000 baris). | K | Putuskan model (§6 keputusan K1); pertahankan antarmuka Repositories | container.ts, app-provider | Sedang-tinggi (UI sekarang mengandaikan data sinkron lewat `initial`) |
| APP-003 | Medium | `lib/repositories/index.ts` | Antarmuka tidak mencakup `debts`, `savings_goals`, `goal_task_links`, `app_settings`; `HealthRepository.update(fn)` dan `Goal.log/milestones` tidak memetakan 1:1 ke tabel. Perlu perluasan antarmuka (aditif). | K | Tambah repo baru tanpa mengubah yang ada | repositories, domain/types | Rendah bila aditif |
| APP-005 | Low | `next.config.mjs`; respons `/login` production | Header keamanan (HSTS, CSP, X-Frame-Options, Referrer-Policy) yang dijanjikan di DATA-ARCHITECTURE §4.1 belum ada (HEAD `/login` hanya `Cache-Control`). | **T** (HEAD read-only) | `headers()` di next.config (atau middleware); uji CSP dengan Google OAuth | next.config.mjs | Sedang bila CSP ketat (font/self-host sudah) |
| APP-004 | Low | `package.json` scripts, `deploy.yml`, `wrangler.jsonc` | `NEXT_PUBLIC_*` dibakukan saat `next build` di runner; belum ada mekanisme env per-environment untuk build staging vs production. | K / S | Suplai variabel build per Environment GitHub | deploy.yml | Rendah |
| DB-008 | Low (teoretis) | unique index `tx_transfer_leg` global | Owner lain bisa "mendeteksi" keberadaan `transfer_group_id` milik owner lain lewat error 23505. Perlu pengguna kedua. | **T** (X15) | Biarkan; atau ubah ke `(owner_id, transfer_group_id, …)` | — | — |
| DB-009 | Low | default privilege fungsi | Fungsi trigger & `jakarta_today` dapat di-EXECUTE oleh PUBLIC/anon (PGlite); di Supabase, ACL default menambah grant langsung ke anon. Tidak berbahaya (trigger tak bisa dipanggil langsung), tetapi memperluas permukaan RPC. `ALTER DEFAULT PRIVILEGES` di migrasi 5 tanpa `FOR ROLE` hanya berlaku untuk peran yang menjalankan migrasi. | **S** | Setelah staging: `revoke execute … from public, anon` untuk fungsi non-RPC; cek Advisors | migrasi baru | Rendah |
| DB-010 | Low | `…010300…` | Tidak ada `get_overview`/paginasi; PostgREST dapat memotong 1000 baris diam-diam. | S | Paginasi di adapter | adapter | — |
| CI-007 | Low | `supabase/tests/run-pglite.mjs:26` | Warning lint `no-unused-expressions`. | **T** | Ubah ke `if` | file itu | Nol |
| DOC-001 | Low | `docs/DATA-ARCHITECTURE.md §2.5` | Menyebut 72 pemeriksaan; nyata 85. | **T** | Perbarui angka | docs | Nol |
| DOC-002 | Low | `supabase/README.md §2.5` | Menyebut workflow keepalive yang belum ada; free project dijeda ±7 hari tanpa aktivitas. | K | Buat workflow (fase CI/CD) | — | — |
| DOC-003 | Info | `.env.example` | Memuat `NOTION_DB_TASKS_MIRROR` (arsitektur: tanpa mirror) dan duplikat dengan `.dev.vars.example`. | K | Rapikan | env examples | Nol |

### 5.2 Informasi / kekhawatiran teoretis
| ID | Sev | Catatan |
|---|---|---|
| INFO-001 | Info | Tidak ada RPC edit/unarchive transfer: update satu sisi akan gagal di commit (benar), sehingga edit transfer harus lewat arsip + buat baru atau RPC baru. |
| INFO-002 | Info | Hook `before_user_created` hanya memeriksa `event.user.email`; tidak mencabut pengguna yang sudah ada bila allowlist berubah. Wajar untuk satu pemilik; dokumentasikan. `owner_id … ON DELETE RESTRICT` mencegah penghapusan user yang punya data (bagus; konsekuensi: hapus user = hapus data manual). |
| INFO-003 | Info | Akun terarsip dengan transaksi aktif tetap dihitung di `v_account_balances`; konsumen harus menyaring `archived_at`. |
| INFO-004 | Info | `created_at` dapat ditimpa klien (F11); `updated_at` dijaga trigger. |
| INFO-005 | Info | Migrasi view berikutnya yang mengubah kolom harus `DROP VIEW` lebih dulu; daftar tabel di migrasi 5 hardcoded. |
| INFO-006 | Info | Tidak ada rahasia di repo/riwayat. |
| INFO-007 | Info | 12 kolom FK tanpa indeks pendukung (mis. `bills.category_id`, `budgets.category_id`, `goals.linked_account_id`, `owner_id` pada beberapa tabel); tidak relevan untuk satu pengguna kecil. |

**Hitungan temuan (sesuai label di tabel §5.1–5.2):** Critical 0 · High 2 (APP-001, CI-001) · Medium 6 (CI-002, CI-003, DB-001, DB-002, APP-002, APP-003) · Low 13 (DB-003…DB-010, APP-004, APP-005, CI-007, DOC-001, DOC-002) · Info 8 (DOC-003, INFO-001…007). **Total 29.**

### 5.3 Dilaporkan SEBAGAI SUDAH BENAR (bukan bug)
RLS 20/20 tabel dan policy `WITH CHECK`; `owner_id` tak bisa diubah (F10); `anon` ditolak (tabel, view, RPC); view `security_invoker`; hook fail-closed dan EXECUTE hanya `supabase_auth_admin`; `search_path=''` di semua fungsi; `keepalive` tidak membocorkan data; tidak ada SQL dinamis berisi input pengguna; cek akun/kategori/anggaran lintas-owner (X11–X14); nominal ≤ 0 ditolak; pasangan transfer & idempotensi; saldo/arus kas/anggaran akurat terhadap seed; migrasi idempoten; tidak ada tabel tugas; tidak ada rahasia di git.

---

## 6. Rencana implementasi berprioritas (urutan brief §12)

Ukuran: S ≤ ½ hari, M ≈ 1–2 hari, L ≈ 3–5 hari (perkiraan kerja Claude + review pemilik; tidak termasuk menunggu tindakan manual).

| # | Langkah | Isi | Dep. | Ukuran | Paralel? |
|---|---|---|---|---|---|
| 1 | **Hardening DB** — migrasi baru `20261212…_hardening.sql` (tanpa mengubah migrasi lama) | DB-001 (trigger/FK komposit untuk 9 relasi + `kind='expense'` pada bills.category), DB-002 (aturan jenis + filter view; **K2**), DB-003/004/005/006, DB-009 (setelah staging) | Keputusan K2 | M | Berkas migrasi tunggal — berurutan |
| 2 | **Tes DB** | Pindahkan repro §3.2 menjadi tes di `run-pglite.mjs`; tambah `pglite` ke devDependencies + script `test:db`; tes anon/RPC, idempotensi, cross-owner; perbaiki warning lint | 1 | M | Bisa dimulai paralel dengan 1 (tes ditulis dulu sebagai "red") |
| 3 | **Konfigurasi Supabase staging** (manual pemilik) | Buat proyek staging, jalankan migrasi (CLI `db push --dry-run` lalu push), isi allowlist, pasang hook, Google OAuth, jalankan checklist §3.2 "perlu staging" + Advisors | 1, 2; **tindakan pemilik** | M (menunggu pemilik) | Paralel dengan 4 (kode) |
| 4 | **Auth** | `@supabase/ssr` + `supabase-js`, util klien server/browser, `middleware.ts` baru (`getClaims`), `/auth/callback`, login Google, logout, pemeriksaan ulang di server; uji build `npm run preview` di Workers | 3 untuk uji nyata (kode bisa ditulis lebih dulu); **K1** | L | Kode paralel dengan 3 |
| 5 | **Adapter repository Supabase** | `lib/adapters/supabase/*`, pemetaan enum/nama↔id/transfer↔2 baris, tes kontrak yang sama dengan memory, `container.ts` memilih adapter per env | 3, 4 | L | Per modul paralel (berkas berbeda) setelah kerangka klien jadi |
| 6 | **Integrasi modul** bertahap | Finance → Habits/Goals → Journal/Assets/Health/Agenda/Settings; Overview/Insights; pertahankan memory untuk dev/tes | 5 | L | Modul berbeda bisa paralel |
| 7 | **CI/CD** | Gate deploy ke verify (CI-001), gagal bila secret kosong (CI-002), job tes DB (CI-003), Environment staging/production + persetujuan, build env per-environment (APP-004), keepalive, pindai rahasia | 2; bisa lebih awal | M | **Paralel dengan 1–2** (berkas workflow berbeda) — disarankan dikerjakan awal agar produksi aman |
| 8 | **Dokumentasi** | Setup Supabase, migrasi, auth, variabel env (tanpa nilai), deploy Cloudflare, backup/pemulihan, arsitektur keamanan, troubleshooting; perbarui DOC-001..003 | semua | M | Paralel dengan 6 |
| 9 | **Tinjauan kesiapan production** | Checklist, uji pembobolan (cookie palsu, anon, lintas-owner via PostgREST), header keamanan (APP-005), persetujuan pemilik sebelum migrasi/deploy production | 1–8 | S–M | Berurutan di akhir |

Saran urutan nyata: **7 (bagian CI-001/002) dikerjakan lebih awal** karena murah dan menutup risiko High tanpa bergantung Supabase; 1 & 2 sejalan; 3 dan 4 paralel.

### Tindakan manual pemilik (saya tidak akan meminta/menulis rahasia)
1. Buat proyek Supabase **staging** (dan `lifloo-prod` nanti); catat project ref.
2. Jalankan migrasi lewat CLI/SQL Editor di staging, isi `owner_allowlist` dengan email pemilik di SQL Editor, pasang hook Before User Created.
3. Buat OAuth Client Google (Web), tempel Client ID/Secret langsung ke dashboard Supabase.
4. Daftarkan redirect URL staging/production di Supabase.
5. Isi GitHub Secrets/Environments (Cloudflare token/account, URL & publishable key per environment) dan `wrangler secret` bila perlu.
6. Setujui secara eksplisit sebelum migrasi/deploy production.

### Keputusan terbuka
- **K1** Adapter Supabase di browser (RLS + publishable key; sederhana, mempertahankan UI klien) atau lewat server action/route handler (cookie httpOnly, lebih ketat tetapi mengubah arsitektur)? Rekomendasi: mulai dari browser+RLS dengan sesi SSR cookie, karena container sudah di klien; evaluasi server action untuk operasi sensitif.
- **K2** Model pembayaran utang & kontribusi tabungan (jenis transaksi apa; transfer ke akun tabungan atau expense berkategori) — menentukan perbaikan DB-002.
- **K3** Apakah production saat ini di-deploy via `deploy.yml` (secrets terisi) atau jalur lain? Menentukan cara mengubah CI-001/002 tanpa memutus deploy.
- **K4** Agenda di Supabase (DATA-ARCHITECTURE menandai 🟡 "konfirmasi pemilik").
- **K5** Apakah `backup_runs` ditulis hanya oleh job service_role (usulan DB-006)?

---

## 7. Lampiran — perintah yang dijalankan (ringkas)
`git pull --rebase --autostash origin develop` (sudah mutakhir) · baca seluruh 6 migrasi, `config.toml`, `seed.sql` (kepala), tes, workflow, `package.json`, `wrangler.jsonc`, `lib/*` · `node run.mjs <repo>` (85/0) · `npm test` (249/0) · `npm run lint` (0 error/1 warning) · `npx tsc --noEmit` (0) · `repro.mjs` (26 skenario) · `git log --all -G<pola>` untuk 6 pola rahasia (0 hasil) · `curl -I` GET read-only ke production (`/overview`, `/login`) · pembacaan dokumentasi resmi Supabase & OpenNext (disarikan di §4.1).

---

## 8. Status perbaikan DB (hardening, 2026-12-12) — migrasi 7-10
| ID | Status | Migrasi / catatan |
|---|---|---|
| DB-001 | **Diperbaiki** (uji PGlite) | `20261212030000_cross_owner_integrity.sql`: 10 FK komposit (9 relasi + `bills.category_id`), `NOT VALID`→validasi, tidak menggagalkan migrasi pada data lama |
| DB-003 | **Diperbaiki** | `…030100_hardening_triggers_rpc.sql` (`categories_validate`) |
| DB-004 | **Diperbaiki** | idem (`tx_validate`: akun & kategori terarsip ditolak saat insert / kolom berubah) |
| DB-005 | **Diperbaiki** | idem (`record_transfer`: replay setelah arsip → 55000) |
| DB-006 | **Diperbaiki** | `…030200_hardening_grants.sql`: `backup_runs` SELECT-only untuk authenticated (K5 diasumsikan: hanya job service_role yang menulis) |
| DB-009 | **Diperbaiki di PGlite; verifikasi staging wajib** | EXECUTE dicabut dari PUBLIC/anon untuk fungsi non-RPC dan `jakarta_today` |
| bills.category kind | **Diperbaiki** | trigger `bills_validate` (kategori expense) |
| DB-002 / DB-007 | **Diperbaiki** (keputusan K2) | `…030300_debt_savings_progress.sql`: utang = expense ber-debt_id; setoran tabungan = sisi masuk transfer ke akun tertaut (CHECK + trigger + view + `record_transfer` opsional `p_savings_goal_id`); income ber-debt_id ditolak |
| DB-008 | Dilewati | teoretis (butuh pengguna kedua; hanya membocorkan keberadaan UUID acak) |
| DB-010, INFO-001..007 | Dilewati | bukan perbaikan DB berisiko rendah (adapter/info); INFO-004 (`created_at` dapat ditimpa) dan indeks FK dibiarkan |

Pengamatan di luar lingkup: mengubah `kind` kategori yang sudah dipakai transaksi/anggaran belum dicegah.

### Staging test checklist
Lihat `supabase/README.md` §6 (10 butir: migrasi, default ACL, klaim JWT/PostgREST, lintas-owner via API, hook Auth, concurrency transfer, replay setelah arsip, backup_runs, Advisors, batas baris).
