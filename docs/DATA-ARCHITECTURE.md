# LIFLOO — Arsitektur Data v2.1 (Supabase + Cloudflare Workers; tugas di Notion; backup mingguan ke Google Drive)

> Status: **v2.1 — dokumen desain + migrasi SQL siap jalan** (`supabase/`, belum dijalankan di proyek nyata). Branch `develop`. Menggantikan v1 dan v2.0.
> Rujukan: `docs/LIFLOO_Product_Foundation_v1.0.docx` (3.5 UX, 3.6 NFR, 3.7 MVP, 4.2 FRS, 4.3 validasi, 4.6 keputusan terbuka), `docs/IMPLEMENTATION-STATUS.md`, `supabase/README.md`, kode `lib/` (domain, repositories, adapters/memory, container).
> Konteks: aplikasi single-user, web responsif + PWA, Next.js 15 + Tailwind 4, Bahasa Indonesia, IDR.
> Tanggal verifikasi dokumentasi resmi: **2026-12-12** (§5, §9). Butir yang tidak bisa diverifikasi ditandai **⚠ belum terverifikasi**.

**Keputusan pemilik (final):**
1. Database = **Supabase (Postgres)**; hosting = **Cloudflare Workers dengan OpenNext** (bukan Pages).
2. **Tugas pekerjaan / modul Activities (tugas, proyek, inbox) disimpan HANYA di Notion.** Tidak ada tabel `tasks` di Supabase.
3. Sisanya seperti v2: Supabase = keuangan, habit, goals + milestone, jurnal, tagihan, aset, health, pengaturan; Notion juga Knowledge/Growth; Google Sheets/Drive = backup + salinan baca-saja + impor Excel lama.
4. **Backup MINGGUAN** ke Google Drive (bukan harian); retensi usulan 12 mingguan + 12 bulanan. Job **keep-alive harian** terpisah.
5. **Login Google via Supabase Auth, pendaftaran dimatikan, allowlist SATU email** (hook Before User Created + RLS owner-only). Email pemilik **tidak ada di repo**.

Semua yang bertanda 🟡 adalah **usulan yang bisa diubah pemilik**.

> **Rahasia & data pribadi:** dokumen ini hanya menyebut *nama* variabel dan *lokasi* penyimpanan. Nilai kunci/token dan alamat email pemilik tidak pernah ditulis di dokumen, kode, SQL, commit, atau chat; masuk langsung ke pengaturan env / SQL Editor (§4.4, `supabase/README.md`).

---

## 0. Ringkasan keputusan desain & perubahan

**Inti:** Supabase = sumber kebenaran data terstruktur **kecuali tugas**. Notion = sumber kebenaran **tugas/proyek/inbox** dan **Knowledge/Growth**. Google Sheets/Drive = **backup + salinan baca + pelaporan + impor**, bukan sumber kebenaran. Tidak ada dual-write dua arah.

| # | Topik | v1 | v2.0 | **v2.1 (final pemilik)** |
|---|---|---|---|---|
| 1 | Keuangan, habit, goals, jurnal, bills, aset, health, settings | Sheets/Notion | Supabase | Supabase (sama) — **migrasi SQL sudah ditulis** |
| 2 | Tugas/proyek/inbox | Notion | Supabase + cermin Notion | **Hanya Notion**; relasi ke goal di Supabase (`goal_task_links`); "terlambat" dihitung di kode (§1.2, §3.1) |
| 3 | Hosting | Belum | Cloudflare (Pages/Workers ambigu) | **Workers + OpenNext**, final (§5) |
| 4 | Backup | — | Harian | **Mingguan** (RPO hingga 7 hari) + keep-alive harian terpisah (§8) |
| 5 | Retensi backup | — | 30 harian + 12 bulanan + tahunan | **12 mingguan + 12 bulanan** 🟡 |
| 6 | Notion dibackup? | — | Hanya Knowledge/Growth | **Ya, termasuk Tugas/Proyek/Inbox** (Notion gratis tak punya backup/restore database bawaan) |
| 7 | Login | Auth.js | Supabase Auth Google + allowlist | Sama; email diisi pemilik saat setup, bukan di repo (§4.1) |
| 8 | Transfer | dua baris + log | RPC Postgres atomik | RPC `record_transfer` **sudah diuji** (PGlite) |
| 9 | Rahasia di server | Notion + Sheets | Publishable key + `NOTION_TOKEN`; secret hanya di job | Sama |

Dipertahankan dari v1: prinsip repository (UI hanya mengenal antarmuka), rupiah bilangan bulat, arsip bukan hapus, UI tidak optimistis untuk uang, validasi ganda, zona `Asia/Jakarta`, tak ada data ke AI tanpa izin, ekspor CSV/JSON, uji restore berkala.

---
## 1. Peta modul → penyimpanan

| Modul (menu UI) | Penyimpanan | Status | Catatan |
|---|---|---|---|
| Finance: akun, transaksi, kategori, anggaran | **Supabase** | ✅ Final | |
| Finance: utang/cicilan, tabungan (FR-FIN-010/011, Should) | Supabase | 🟡 | Tabel `debts`, `savings_goals` sudah di migrasi |
| Tagihan/langganan (Bills) | Supabase | 🟡 | |
| Activities: **tugas, proyek, inbox** | **Notion (saja)** | ✅ Final | §1.2, §3.1. Relasi ke goal: `goal_task_links` di Supabase |
| Agenda (jadwal berjam) | Supabase (`agenda_items`) | 🟡 | Bukan "tugas"; ikut Supabase agar tidak menambah beban Notion — **konfirmasi pemilik** |
| Habits + check-in | Supabase | 🟡 | Unik per habit+tanggal (FR-HAB-004) |
| Goals + milestone + log | Supabase | 🟡 | |
| Journal | **Supabase** | 🟡 | Pribadi + pencarian (FTS) |
| Knowledge (catatan, ide, referensi, tag; FR-KNOW) | **Notion** | 🟡 | `NoteRepository` |
| Growth (rencana belajar/karier) | **Notion** | 🟡 | `GrowthRepository` |
| Health, Assets | Supabase | 🟡 | |
| Settings/preferensi, riwayat backup | Supabase (`app_settings`, `backup_runs`) | 🟡 | |
| Insights | — (turunan) | ✅ | Menggabungkan Supabase + tugas dari Notion (cache) |
| Backup, salinan baca, laporan manual, impor Excel lama | **Google Sheets/Drive** | 🟡 | §8 |
| Sesi login | Supabase Auth (cookie `sb-<ref>-auth-token`) | ✅ | §4 |

**Prinsip:** (1) setiap jenis data hidup di **satu** tempat; (2) Sheets/Drive selalu salinan turunan yang boleh dibangun ulang; (3) akses lewat `lib/repositories` sehingga pemetaan bisa diubah per modul; (4) satu-satunya relasi lintas-sumber (goal ↔ tugas) disimpan **di Supabase** sebagai tautan, dengan ID halaman Notion sebagai kunci.

### 1.1 Peran Google Sheets/Drive
(a) **Backup** terjadwal mingguan ke Drive (JSON/CSV bertanggal + mirror Spreadsheet); (b) **pelaporan manual** pemilik pada salinan baca-saja; (c) **impor** data lama dari Excel (tab `import_*` → skrip memvalidasi → Supabase). Sheets **tidak** dipakai di jalur baca/tulis aplikasi.

### 1.2 Keputusan final: tugas hanya di Notion — konsekuensi dan trade-off (jujur)

Pemilik memilih Notion untuk tugas pekerjaan (UX Kanban/tabel Notion, input cepat dari ponsel lewat aplikasi Notion). Yang **didapat**: tampilan dan pengeditan native Notion, tanpa job mirror, tugas bisa diubah dari luar LIFLOO. Yang **dibayar**:

| Aspek | Akibat | Penanganan |
|---|---|---|
| **Relasi ke goal/milestone (FR-TASK-006)** | Tidak ada FK nyata antara Supabase dan Notion | Tabel `goal_task_links(goal_id, milestone_id?, notion_page_id)`; satu tugas paling banyak satu tautan (unique). Tautan **bisa yatim** bila halaman dihapus/dipindah di Notion → job rekonsiliasi (mingguan, bersamaan backup) menandai/menghapus tautan yang halamannya tak ditemukan; UI menampilkan "tugas tidak ditemukan". |
| **"Terlambat" (FR-TASK-007), prioritas dashboard** | Tidak bisa dihitung di SQL | Dihitung **di kode** (`lib/domain`, `todayInJakarta`): `status ≠ Selesai ∧ Tenggat < hari ini`. Filter Notion `Tenggat < hari ini` hanya untuk menyempitkan hasil kueri. |
| **Dashboard & Insights** | Membaca tugas dari Notion = batas API (~3 request/detik rata-rata) + latensi | Adapter Notion + cache Next (`revalidate` ≈ 60 dtk, tag `notion-tasks`, `revalidateTag` setelah tulis dari LIFLOO). Dashboard hanya mengambil **tugas terbuka + selesai 7 hari terakhir** (satu kueri, ≤ 100 baris/halaman). Perubahan yang dibuat langsung di Notion tampak setelah cache kedaluwarsa (≤ TTL). Insights memakai jendela 90 hari dan cache lebih lama (≈ 15 mnt). |
| **Join goal ↔ tugas** | Notion tidak punya "ambil banyak halaman menurut daftar ID" dalam satu panggilan | Ambil daftar tugas (cache) lalu gabungkan di kode dengan `goal_task_links`. |
| **Konsistensi lintas sumber** | Membuat tugas + menautkan ke goal = dua sistem, **tidak atomik** | Urutan: buat halaman Notion → simpan tautan; gagal di tengah ⇒ halaman tanpa tautan (aman, tampak di Inbox/tugas biasa) atau tautan yatim (dibersihkan rekonsiliasi). UI menampilkan kegagalan, tidak berpura-pura tersimpan. |
| **Tugas berulang (FR-TASK-005)** | Notion API tidak punya aturan ulang yang bisa dipicu | Properti `Ulangi`; saat tugas ditandai selesai **lewat LIFLOO**, aplikasi membuat instance berikutnya. Selesai langsung di Notion **tidak** memicu instance baru (keterbatasan; bisa ditambah rekonsiliasi mingguan 🟡). |
| **Backup/restore** | Notion gratis **tidak punya backup/restore bawaan untuk database** (riwayat halaman/trash terbatas ⚠ belum terverifikasi per paket) | Ekspor tugas/proyek/inbox ikut job backup mingguan (§8); restore membuat halaman baru ⇒ ID berubah ⇒ **restore wajib memetakan ID lama→baru dan memperbarui `goal_task_links`**. |
| **Ketersediaan** | Notion down/429 ⇒ bagian tugas dashboard kosong | Bagian lain tetap tampil (Supabase independen); tampilkan "tugas tidak dapat dimuat, coba lagi" + data cache terakhir bila ada. |
| **Privasi** | Judul/deskripsi tugas ada di Notion | Dipahami sebagai bagian pilihan pemilik; jangan taruh data keuangan/jurnal di tugas. |
| **Kapasitas** | Ribuan tugas selesai memperlambat kueri | Arsipkan (`Arsip`) tugas lama; kueri selalu berfilter tanggal/status. |

Batas Notion yang berlaku dan **harus** ditangani adapter: rata-rata ~3 req/dtk (429 + `Retry-After`; token-bucket + backoff), maks 100 hasil per halaman kueri (⚠ belum terverifikasi di halaman yang dibaca), 2000 karakter per elemen rich text, 100 elemen/array, 1000 blok & 500 KB per request. Paket Workers Free: 50 subrequest/request — satu render halaman tidak boleh memicu lebih dari beberapa panggilan Notion (karena itu cache).

---

## 2. Skema Postgres (Supabase) — sudah menjadi migrasi di `supabase/migrations/`

DDL lengkap ada di berkas migrasi (bukan lagi draf di dokumen ini); lihat `supabase/README.md` untuk cara menjalankan. Divalidasi dengan PGlite (§2.5). **Belum dijalankan di proyek Supabase nyata.**

### 2.1 Konvensi
- Semua tabel: `id uuid` (default `gen_random_uuid()`, klien boleh membuat sendiri sebagai idempotency key), `owner_id uuid` (default `auth.uid()`, FK `auth.users` **ON DELETE RESTRICT**), `created_at`, `updated_at` (trigger), `archived_at` (soft-delete). Pengecualian disengaja: `habit_checkins`, `goal_task_links`, `app_settings` (dihapus sungguhan: batal check-in, lepas tautan, reset) dan `backup_runs` (log) tidak punya `archived_at`.
- Rupiah = `bigint` (tanpa sen). `amount > 0` (transaksi, tagihan, utang); `opening_balance` boleh negatif. Tanggal kalender = `date` (hari Asia/Jakarta, `jakarta_today()`); stempel = `timestamptz`. Zona basis data **tidak** diubah (tetap UTC); aplikasi memakai `todayInJakarta`.
- Enum = `text` + `CHECK`. Label UI Indonesia dipetakan di adapter (`bangun`↔`build`, `Aktif`↔`active`, …).
- FK data keuangan **ON DELETE RESTRICT**; hak `DELETE` dicabut dari peran aplikasi kecuali tabel di atas ⇒ "hapus" = arsip.

### 2.2 Tabel (19 tabel + `owner_allowlist`)
| Migrasi | Tabel | Catatan |
|---|---|---|
| 1 `helpers_and_allowlist` | `owner_allowlist` | Satu baris (unique index pada `(true)`), email huruf kecil; hanya `supabase_auth_admin` yang boleh membaca. Fungsi: `set_updated_at`, `jakarta_today`, `hook_before_user_created`, `keepalive` |
| 2 `finance_tables` | `accounts`, `categories` (+`parent_id`, 1 tingkat, validasi pemicu), `bills`, `debts`, `savings_goals`, `transactions`, `budgets` | `transactions.type ∈ income/expense/transfer`; `CHECK tx_shape` (transfer ⇒ `transfer_group_id` + arah, tanpa kategori; income/expense ⇒ kategori, tanpa grup); `unique(transfer_group_id, transfer_direction)`; pemicu `tx_validate` (akun & kategori milik owner, akun aktif, jenis kategori = jenis transaksi) dan **constraint trigger tertunda** `tx_transfer_pair_guard` (tepat dua sisi, akun beda, nominal/tanggal/status arsip sama); `budgets.period` = tanggal 1, unik per kategori+periode (aktif), hanya kategori pengeluaran |
| 3 `life_tables` | `habits`, `habit_checkins` (**unique(habit_id, checkin_date)**), `goals`, `milestones`, `goal_logs`, **`goal_task_links`**, `journal_entries` (+`tsvector` generated + GIN), `assets`, `health_logs`, `agenda_items`, `app_settings` (unique `(owner_id, key)`), `backup_runs` | `goal_task_links`: `notion_page_id` ∈ `^[0-9a-f]{32}$` (normalisasi: huruf kecil, tanpa `-`), **unique** per halaman, FK komposit `(goal_id, milestone_id)` → `milestones(goal_id, id)` (milestone harus milik goal yang sama). **Tidak ada `tasks`/`projects`/`inbox`.** |
| 4 `views_and_rpc` | `v_account_balances`, `v_monthly_cashflow`, `v_budget_realization`, `v_debt_progress`, `v_savings_progress`; RPC `record_transfer`, `archive_transfer` | View `security_invoker` (tunduk RLS pemanggil). Saldo = saldo awal + masuk − keluar ± transfer; arus kas & realisasi anggaran **mengabaikan transfer** (tetapi tidak mengenal pinjaman/patungan; total di aplikasi memakai `sumByKind`, lihat `FINANCIAL-HEALTH.md`); anggaran induk mencakup subkategori |
| 5 `rls_triggers_grants` | — | RLS aktif **di semua tabel**, policy `owner_id = (select auth.uid())` (USING + WITH CHECK), trigger `updated_at`, trigger larangan ubah `owner_id`, `REVOKE` dari `anon`, `GRANT` terbatas ke `authenticated`, hak penuh ke `service_role` (job backup) |

### 2.3 Transfer
`record_transfer(p_op_id, p_from, p_to, p_amount, p_date, p_note)` (security invoker): kunci advisory per `p_op_id`; bila grup sudah ada dengan akun/nominal sama ⇒ mengembalikan `p_op_id` tanpa menyisipkan (idempoten); parameter berbeda dengan kunci sama ⇒ error `23505`; dua baris (`out`/`in`) dalam satu transaksi. `archive_transfer(group)` mengarsipkan kedua sisi. Menyisipkan/mengarsipkan satu sisi saja gagal saat commit.

### 2.4 Auth, RLS, dan akses
- **Hook** `hook_before_user_created`: izinkan hanya email yang ada di `owner_allowlist`; tabel kosong atau email kosong ⇒ tolak 403 (gagal-tertutup). Allowlist diisi pemilik saat setup (§4.1, `supabase/README.md`) — **tidak ada email di repo**.
- **RLS owner-only** di semua tabel + `anon` tanpa hak apa pun. `keepalive()` (security definer, hanya mengembalikan waktu) satu-satunya fungsi yang boleh dipanggil `anon`.
- PostgREST membatasi baris per respons (⚠ default Supabase 1000, belum terverifikasi) ⇒ adapter wajib paginasi/filter periode.

### 2.5 Hasil validasi (PGlite, 2026-12-12) — `supabase/tests/run-pglite.mjs`: **72 pemeriksaan lulus** (angka historis; setelah hardening migrasi 7-10: 263 lulus, lihat `supabase/README.md` §3)
Teruji: kelima migrasi berurutan + dijalankan ulang tanpa error; RLS aktif di semua tabel; saldo akun (termasuk transfer) benar; transfer tidak masuk arus kas; realisasi anggaran termasuk subkategori; transfer ganda berkunci sama tidak menggandakan, kunci sama + nominal beda ditolak; nominal 0/negatif ditolak; jenis kategori tak cocok ditolak; check-in ganda ditolak; arsip satu sisi transfer ditolak; milestone goal lain pada tautan ditolak; hak DELETE dicabut; `owner_id` tak bisa diubah; peran lain/`anon`/`auth.uid()` kosong melihat 0 baris dan tak bisa menulis; hook allowlist (kosong, cocok, beda, tanpa email); seed menolak jalan tanpa tanda uji.
**Belum teruji (butuh proyek Supabase nyata):** hook terpasang di Auth (PGlite hanya memanggil fungsinya); perilaku toggle *Allow new users to sign up* untuk OAuth; `config.toml` terhadap CLI nyata; PostgREST/RPC lewat HTTP dengan JWT sungguhan (`request.jwt.claims`); concurrency paralel sungguhan pada `record_transfer` (kunci advisory belum diuji dua koneksi); eksekusi `supabase db push`; Advisors keamanan.

### 2.6 Yang sengaja belum ada
`get_overview(month)` (RPC satu round-trip untuk dashboard) — ditulis bersama adapter (langkah 6). Tabel `sync_outbox`/mirror Notion **dihapus dari rancangan** (tak ada mirror).

---

## 3. Peran Notion dan Google Sheets (skema ringkas)

### 3.1 Notion
Satu *internal integration* "LIFLOO", dibagikan (*Connect*) hanya ke halaman induk "LIFLOO". **Kunci domain = ID halaman Notion** (dinormalisasi: huruf kecil, tanpa `-`) — itulah `goal_task_links.notion_page_id`. Opsi `Select` dibuat manual/skrip setup (API tidak membuat opsi baru lewat nilai bebas dengan andal ⚠ belum terverifikasi).

**Database `Tugas`** (menggantikan tabel `tasks`; memetakan FR-TASK-001..007 dan tipe `Task` di `lib/domain/types.ts`)

| Properti Notion | Tipe | Field domain | FR | Catatan |
|---|---|---|---|---|
| `Judul` | Title | `title` | 001, 002 | wajib |
| `Deskripsi` | Rich text | `description` | 002 | ≤ 2000 karakter/elemen; adapter memecah |
| `Status` | Select: `Belum mulai` / `Berjalan` / `Selesai` | `status` | 001, 002, 004 | "Menyelesaikan" = set `Selesai` + `Selesai pada` |
| `Prioritas` | Select: `Tinggi` / `Sedang` / `Rendah` | `priority` | 002 | |
| `Mulai` | Date | `startDate` | 002 | |
| `Tenggat` | Date (tanggal saja) | `dueDate` | 002, 004, 007 | dasar "terlambat" |
| `Selesai pada` | Date | `doneOn` | 001 | untuk Insights (produktivitas) |
| `Area` | Select (Keuangan, Rumah, Pekerjaan, Keluarga, Belajar, Kesehatan, …) | `area` | 003 | dapat diperluas pemilik |
| `Proyek` | Relation → `Proyek` | (proyek) | 003 | |
| `Ulangi` | Select: `Tidak` / `Harian` / `Mingguan` / `Bulanan` | `repeat` | 005 | instance berikutnya dibuat oleh LIFLOO saat selesai (§1.2) |
| `Arsip` | Checkbox | (soft-delete) | 001 | "hapus" = centang; halaman tidak di-trash |
| — (tidak ada) | — | `goalId` | 006 | **Tautan goal/milestone ada di Supabase `goal_task_links`**, bukan properti Notion (hindari dua sumber) |
| — (dihitung) | — | `overdue` | 007 | di kode: `status ≠ Selesai ∧ Tenggat < hari ini (Asia/Jakarta)` |

**Database `Proyek`**: `Nama` (Title), `Area` (Select), `Status` (Select: `Aktif`/`Selesai`/`Diarsipkan`), `Mulai`, `Target` (Date), `Catatan` (Rich text), `Tugas` (Relation balik), `Arsip` (Checkbox).
**Database `Inbox`**: `Judul` (Title), `Selesai` (Checkbox), `Dibuat` (Created time), `Arsip` (Checkbox). "Ubah jadi tugas" = buat halaman `Tugas` lalu centang `Arsip` pada item Inbox (dua panggilan, tidak atomik: gagal di tengah ⇒ item Inbox tetap ada, aman).

**Database `Knowledge`** (FR-KNOW): `Judul` (Title), `ext_id`, `Jenis` (Catatan/Artikel/Buku/Kursus/Ide), `Tag` (Multi-select), `URL`, `Ringkasan`, isi = body halaman, `Arsip`. Teks panjang dipecah per blok (batas §1.2).
**Database `Growth`**: `Judul`, `ext_id`, `Bidang`, `Level`, `Status`, `Catatan`; lamaran kerja (perusahaan, posisi, status, tanggal).

### 3.2 Google Sheets / Drive
Nama tab = nama tabel Postgres; baris 1 = header `snake_case`; UUID sebagai teks, rupiah angka, tanggal ISO; tab tambahan `notion_tugas`, `notion_proyek`, `notion_inbox` untuk salinan baca tugas (§8). Tab `import_*` (pemilik mengisi dari Excel lama) memakai header yang sama dengan tabel tujuan.

---

## 4. Autentikasi dan keamanan

### 4.1 Alur login (pengganti simulasi `lib/auth/demo-session.ts`)
- **Supabase Auth, provider Google** (OAuth client Web milik pemilik). Aplikasi memakai `signInWithOAuth` dari klien browser `@supabase/ssr` (PKCE). Scope: `openid`, `email`, `profile`. Callback Supabase didaftarkan di Google; URL aplikasi (preview & produksi) didaftarkan sebagai redirect yang diizinkan di Supabase.
- **Pendaftaran umum dimatikan, hanya satu email** — dua lapis:
  1. **Hook "Before User Created"** (`public.hook_before_user_created`, migrasi 1; ujinya §2.5): menolak email yang tidak ada di `owner_allowlist` (tersedia di Free menurut tabel Auth Hooks, 2026-12-12). Gagal-tertutup: tabel kosong = semua ditolak; tabel dibatasi **satu baris**. Pemilik mengisi tabel itu **sendiri saat setup** (SQL Editor, atau `psql` dengan variabel env `OWNER_EMAIL` yang hanya ada di shell/password manager pemilik) — **alamat email tidak pernah ada di repo, migrasi, seed, atau dokumen**. Cara persisnya: `supabase/README.md` §2.
  2. **RLS**: semua tabel hanya `owner_id = auth.uid()`. Walau akun asing entah bagaimana ada, ia tidak melihat data pemilik, dan `anon` tidak punya hak apa pun.
  - **Pendaftaran umum dimatikan** (`enable_signup = false` di `config.toml`; di cloud: Dashboard → Auth → *Allow new users to sign up*). Konsekuensi bootstrap: pemilik harus bisa masuk **sekali** — nyalakan toggle sementara lalu matikan, atau buat pengguna lewat Dashboard. **⚠ Perilaku toggle untuk login Google belum terverifikasi/teruji**; selama toggle menyala hook tetap menolak email lain, jadi jendela itu aman.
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
| `NOTION_TOKEN`, `NOTION_DB_TASKS`, `NOTION_DB_PROJECTS`, `NOTION_DB_INBOX`, `NOTION_DB_KNOWLEDGE`, `NOTION_DB_GROWTH` | **secret** Cloudflare + `.env.local` (+ GitHub Secrets untuk job backup) | Adapter Notion (tugas, Knowledge, Growth) dan backup |
| `OWNER_EMAIL` | **hanya shell/password manager pemilik** saat setup (tidak di repo, tidak di Cloudflare) | Mengisi `owner_allowlist` sekali (`supabase/README.md`) |
| `SUPABASE_SECRET_KEY`, `SUPABASE_URL` | **secret GitHub Actions** (+ `.env.local` lokal bila menjalankan job) | Job backup/restore saja |
| `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | GitHub Actions (var/secret) | Job **keep-alive** harian (hanya kunci publishable) |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` | env shell hanya bila memakai `supabase start`/`config push` | `config.toml` (`env(...)`); di cloud diisi di Dashboard |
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
- **Keputusan final pemilik: Cloudflare Workers + OpenNext (`@opennextjs/cloudflare`), static assets, terhubung Git** (di dashboard tampil sebagai Workers Builds/proyek Workers, **bukan Pages**). Pages tidak dipakai (tak mendukung Next.js full-stack; hanya static export, yang tak mungkin karena auth/SSR). Vinext (beta) ditunda. File konfigurasi (`wrangler.*`, `next.config.*`, `package.json`, `.github/`) dikerjakan sesi lain dan tidak diatur dokumen ini.
- ⚠ **Risiko terbesar: CPU 10 ms/request di paket Free.** Waktu menunggu Supabase (I/O) tidak dihitung CPU, tetapi render React SSR dan parsing JSON bisa melewati 10 ms. Mitigasi berurutan: (1) halaman tipis — UI saat ini sebagian besar komponen klien, ambil data lewat RPC ringkas; (2) ukur di langkah 9.4 (gunakan preview); (3) bila sering `Exceeded CPU`, naik ke paket Workers berbayar (biaya **⚠ belum terverifikasi di halaman yang dibaca**, cek harga resmi). Putuskan setelah pengukuran, bukan sekarang.
- **Env/secrets**: variabel biasa dan secret diatur di dashboard Cloudflare (dipisah per lingkungan produksi/preview); lokal `.env.local`. Rincian git/preview per-branch dan env per-lingkungan di Workers ⚠ belum terverifikasi (halaman yang dibaca tidak membahasnya) → verifikasi saat membuat proyek.
- **Lingkungan**: produksi dari `main` (pemilik yang menggabungkan setelah approve); **preview dari `develop`** (dan branch lain) memakai proyek Supabase **uji** (bukan data nyata) — preview tidak boleh menunjuk database produksi.
- **Domain/HTTPS**: domain bawaan (`*.workers.dev`) cukup untuk pribadi; domain sendiri opsional; HTTPS otomatis. Daftarkan URL di Google OAuth dan Supabase Auth (redirect URL).
- **Latensi**: pilih region Supabase terdekat (Singapore `ap-southeast-1`) agar round trip Worker↔DB singkat; fitur penempatan Worker dekat DB ⚠ belum diverifikasi.
- **Cron/backup/keep-alive**: lihat §8.2 — job di **GitHub Actions** (bukan Worker). Cron Trigger Cloudflare hanya opsi lapisan kedua keep-alive.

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
    notion/          # BARU: Tugas/Proyek/Inbox (sumber kebenaran), Knowledge, Growth; client + rate limiter ~3 rps + cache/revalidate + chunker teks
  jobs/
    backup-to-drive/ # BARU: ekspor → Drive/Sheets, verifikasi checksum (dijalankan di GitHub Actions)
    restore-from-backup/  # BARU: pemulihan + validasi
  container.ts       # tetap composition root; memilih adapter per modul lewat konfigurasi
supabase/          # SUDAH ADA: migrations/, config.toml, seed.sql, tests/ (§2)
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
| `tasks` (+ proyek) | **notion** (+ tautan goal di supabase) | DB Notion `Tugas`, `Proyek`; `goal_task_links` (join di service) |
| `inbox` | **notion** | DB Notion `Inbox` |
| `agenda` | supabase | `agenda_items` |
| `habits`, `checkins` | supabase | `habits`, `habit_checkins` |
| `goals` | supabase | `goals`, `milestones`, `goal_logs`, `goal_task_links` |
| `journal` | supabase | `journal_entries` |
| `notes` (Knowledge) | **notion** | DB `Knowledge` |
| `growth` | **notion** | DB `Growth` |
| `assets`, `health` | supabase | `assets`, `health_logs` |
| `workspace` | supabase (**sebagian**: `prefs` + `financeHealth` di `app_settings`; sisanya memory) | `app_settings` (kunci `prefs`, `financeHealth`), `backup_runs` |
| (job) backup/restore | google drive/sheets | folder "LIFLOO Backup" |

### 6.2.1 Status implementasi adapter (slice 1, `DATA_MODE=supabase`)

| Lapisan | Berkas | Peran |
|---|---|---|
| Adapter server | `lib/adapters/supabase/{finance,settings,db,index}.ts` | Repository `accounts`, `transactions`, `categories`, `budgets`, `bills` + penyimpanan `app_settings` di atas klien Supabase **per request** (publishable + cookie sesi; RLS aktif; tanpa service_role; `owner_id` tidak pernah dikirim). Transfer = RPC `record_transfer`/`archive_transfer`; hapus = arsip; nominal bigint→number hanya bila ≤ 2⁵³ (`DataIntegrityError` bila lebih); paginasi 1000 baris. |
| Route handler | `app/api/v1/[[...path]]/route.ts` → `lib/api/router.ts` | Satu router murni: origin/CSRF (Origin atau Sec-Fetch-Site), sesi (`getClaims`; middleware menjawab 401 JSON untuk `/api`), body ≤ 64 KB JSON, validasi ketat (`lib/api/validate.ts`, tanpa dependensi baru), kode error 400/401/403/404/405/409/413/415/422/503 tanpa detail SQL, `Cache-Control: no-store`. |
| Adapter klien | `lib/adapters/http` | Repository yang memanggil `/api/v1`: satu request snapshot dipakai bersama 6 `list()`; setiap create transaksi membawa `opId` (UUID dari form; kunci idempotensi, dipakai ulang pada retry jaringan). |
| Komposisi | `lib/container.ts`, `lib/data-mode.ts`, `app/(app)/layout.tsx` | Server memuat snapshot awal (slice 1 dari DB, lainnya memory) → `AppProvider`. `workspace` = `lib/adapters/hybrid-workspace.ts` (prefs/financeHealth persisten, sisanya lokal). |
| Pengisian awal | `lib/finance-setup.ts`, `POST /api/v1/setup/defaults` | Tombol **Create default categories**: hanya membuat kategori yang belum ada dan satu akun Cash bila belum ada akun sama sekali. Bukan `seed.sql`. |

Pemetaan penting: transfer = SATU `Transaction` domain (id = `transfer_group_id`) ↔ dua baris; kategori nama ↔ `category_id` (transaksi bersubkategori memakai id anak); `Account.type` ↔ enum DB; `Budget.month` ↔ `period` tanggal 1. Transfer tidak dapat diedit (batalkan lalu buat baru). Utang (`debts`) dan tabungan (`savings_goals`) belum punya repository/UI sehingga belum diadaptasi. Hanya `Transaction.opId` (opsional) ditambahkan ke tipe domain; antarmuka repository tidak berubah.

### 6.2.2 Status implementasi adapter (slice 2: Habits, Goals, Journal, Health, Commitments, Assets)

Pola sama dengan slice 1 (adapter server → router murni `/api/v1` → adapter HTTP klien → `lib/container.ts` menurut `DATA_MODE`). **Tidak ada migrasi baru** (tabel `habits`, `habit_checkins`, `goals`, `milestones`, `goal_logs`, `journal_entries`, `health_logs`, `assets` sudah ada; `npm run test:db` membuktikan pola tulis adapter, termasuk bahwa hapus keras ditolak hak akses).

| Repository | Berkas adapter server | Pemetaan / aturan |
|---|---|---|
| `habits` | `lib/adapters/supabase/habits.ts` | `kind` bangun/kurangi ↔ build/reduce; `days` ↔ `smallint[]` (0 = Minggu). **Hapus = arsip**. Streak/adherence TIDAK disimpan: dihitung `lib/domain/habits.ts`. |
| `checkins` | idem | Unik per habit+tanggal. `add` idempoten (baris yang ada dikembalikan, tidak ditimpa); tanggal masa depan ditolak; habit harus aktif. `remove` (batalkan) menghapus baris check-in (satu-satunya DELETE yang diizinkan hak akses); `removeAllForHabit` = tidak melakukan apa-apa (riwayat dipertahankan; habit hanya diarsipkan). Waktu check-in = `checked_at` (Jakarta). |
| `goals` | `goals.ts` | Goal domain = `goals` + `milestones` + `goal_logs`. Status/metode dipetakan (Planned…Cancelled ↔ huruf kecil; nilai ↔ value). `update` membandingkan milestone per id (id baru/bukan UUID → baris baru; hilang dari daftar → **diarsipkan**; selesai ↔ `done_at`); riwayat hanya **ditambah** (jendela baca/tulis 200 entri terbaru). Hapus goal = arsip. Penulisan induk+anak bukan satu transaksi (PostgREST): create yang gagal di tengah mengarsipkan goal setengah jadi. Tautan tugas HANYA lewat `goal_task_links.notion_page_id` (belum ada UI/endpoint: adapter tugas = Notion, menyusul); tidak ada tabel tugas. Progres dihitung `lib/domain/goals.ts`. |
| `journal` | `journal.ts` | `text` ↔ `body`, `tags` ↔ `text[]` (huruf kecil, unik, ≤ 20), mood 0–5. Hapus = arsip. **Idempotensi**: `opId` (UUID dari form) dipakai sebagai `id` baris; kirim ulang → baris yang sama (isi berbeda = 409). Pencarian/saring berjalan di UI atas daftar termuat (`lib/domain/journal.ts`); kolom `search` + GIN siap bila volume butuh pencarian di DB. |
| `health` | `health.ts` | Satu tabel log. Dibaca: berat 30 terakhir, tidur 7 terakhir, air = baris HARI INI, olahraga 20 terakhir. `update(fn)` → selisih (`lib/domain/health.ts`) → baris BARU (kunci `opId` = id) + air hari ini (satu baris diperbarui). Tidak ada penghapusan. Klien mengirim hanya selisih ke `POST /api/v1/health/apply`. |
| `assets` | `assets.ts` | Garansi dan jadwal perawatan = kolom aset (`warranty_until`, `next_service_date/title`); tanggal "" ↔ NULL; nominal bigint aman. Hapus = arsip. |
| `bills` (Commitments) | slice 1 (`finance.ts`) | Halaman Commitments memakai tabel `bills` yang sudah di slice 1; tidak ada adapter baru. |

Endpoint: `GET /life/snapshot` (enam daftar dalam SATU request), `POST|PATCH|DELETE /habits[/:id]`, `POST /checkins`, `DELETE /checkins/:habitId/:YYYY-MM-DD`, `POST|PATCH|DELETE /goals[/:id]`, `/journal[/:id]`, `/assets[/:id]`, `POST /health/apply`. Lapisan yang sama dengan slice 1: origin/CSRF, sesi, body ≤ 64 KB, validasi ketat, `no-store`, kode 400/401/403/404/405/409/413/415/422/503.

Tipe domain: hanya `opId?` opsional ditambahkan pada `Habit`, `Goal`, `JournalEntry`, `Asset` (pola `Transaction.opId`); antarmuka repository tidak berubah. Pengisian awal: modul kosong menampilkan keadaan kosong dengan tombol buat pertama; TIDAK ada data contoh/`seed.sql` di production. Insights tidak punya repository: dihitung dari `Snapshot` (modul aktif apa pun, campuran Supabase+memory), dengan rentang bulan dari "hari ini" (bukan Des 2026 tetap).

### 6.3 Pemetaan tipe & validasi
- Tipe DB dari skema: `supabase gen types typescript` → `database.types.ts` (di-commit; dijalankan oleh pemilik/CI dengan akses proyek, tanpa menaruh kunci di repo). Mapper `rowToDomain`/`domainToRow` per adapter; tipe domain (`lib/domain/types.ts`) tetap kontrak UI.
- Perbedaan yang harus dijembatani adapter: (a) nama kategori ↔ `category_id`; (b) satu `Transaction` transfer dengan `toAccountId` ↔ dua baris `out`/`in`; (c) label status Indonesia ("Belum mulai/Berjalan/Selesai", "Tinggi/Sedang/Rendah") ↔ enum DB; (d) `Budget.month` (`YYYY-MM`) ↔ `period` (tanggal 1); (e) `Goal.milestones/log` ↔ tabel anak; (f) `Task.goalId` ↔ `goal_task_links` (adapter tugas Notion tidak mengisinya; service menggabungkan); (g) `Task` ↔ halaman Notion (§3.1), ID = ID halaman ternormalisasi.
- **Evolusi antarmuka**: `list()` yang memuat semua baris tidak skala untuk `transactions`/`journal`. Tambahkan parameter `list({from,to})`/paginasi; `loadSnapshot` tetap untuk dashboard tetapi mengambil bulan aktif. Perubahan kompatibel (parameter opsional) agar adapter memory tetap lulus tes.
- zod tetap dipakai untuk input form dan respons terbatas; angka rupiah `z.number().int()` + `Number.isSafeInteger` (PostgREST mengembalikan `bigint` sebagai angka JSON, aman < 2⁵³). Waktu "hari ini" selalu lewat `todayInJakarta`.
- Tes kontrak yang sama dijalankan ke adapter memory dan adapter Supabase (proyek **uji**; setiap tes membersihkan data miliknya). Adapter Notion diuji dengan klien Notion tiruan (tanpa memukul API nyata di CI).

---

## 7. Konsistensi, kesalahan, performa

### 7.1 Atomik dan idempoten (menggantikan §5 v1)
- **Transfer**: `record_transfer(op_id, …)` satu transaksi dua baris, idempoten oleh `transfer_group_id = op_id` + unique index `(transfer_group_id, transfer_direction)`. `op_id` dibuat klien saat form dibuka; "Coba lagi" memakai `op_id` sama.
- **Create lain**: `id` uuid dibuat klien (idempoten: `insert … on conflict (id) do nothing`/cek). **Update**: optimistic concurrency dengan `updated_at` (`where id = … and updated_at = $dibaca`) → `ConflictError` bila berubah.
- Unik/validasi di DB (anggaran, check-in, nama akun) → pelanggaran dipetakan ke pesan manusiawi (kode `23505`/`23514`).
- **Hapus = arsip** (`archived_at`) untuk entitas yang bisa direferensikan; FK tanpa `on delete cascade` pada data keuangan. "Kosongkan arsip" hanya aksi eksplisit pemilik (setelah pengingat backup).
- **Jangan tampilkan tersimpan bila gagal** (3.5): UI tidak optimistis untuk uang; server action mengembalikan `{ ok: true, id } | { ok: false, error }`; log tanpa isi data pribadi.

### 7.2 Tugas dari Notion (menggantikan "mirror")
Tulis tugas = panggilan Notion langsung dari server action (judul/tenggat/status…), lalu `revalidateTag('notion-tasks')`. Baca tugas = adapter Notion dengan cache (§1.2). Tidak ada salinan tugas di Supabase dan tidak ada sinkronisasi dua arah; satu-satunya data tugas di Supabase adalah `goal_task_links` (ID halaman). Operasi dua-sistem (buat tugas + tautkan goal; ubah Inbox→Tugas) tidak atomik — urutan dan kegagalan parsial dijelaskan di §1.2/§3.1.

### 7.3 Performa (NFR: dashboard < 3 detik)
- Satu round trip: RPC `get_overview(month)` atau `Promise.all` ≤ ~6 query (batas subrequest Free 50). Indeks §2.2 mendukung filter periode.
- Cache Next.js dengan tag per modul + `revalidateTag` setelah tulis; halaman terautentikasi `Cache-Control: private, no-store` di HTTP (tidak masuk cache CDN).
- Notion (**tugas ada di jalur dashboard**): ~3 request/detik rata-rata; limiter token-bucket + `Retry-After` + backoff; dashboard memakai hasil cache (TTL ≈ 60 dtk) sehingga kebanyakan render tidak memanggil Notion; cold start/kegagalan ⇒ bagian tugas menampilkan status "tidak dapat dimuat" tanpa menjatuhkan halaman. Latensi Notion belum diukur ⚠ — ukur di langkah 5b/6. Knowledge/Growth tidak di jalur dashboard.
- Pantau durasi & jumlah query per halaman; ukur CPU Worker di preview (§5.2).

---

## 8. Backup, ekspor, restore (FR-EXP-001, FR-BKP-001..003)

### 8.1 Yang dicadangkan, frekuensi, dan konsekuensinya

**Kenyataan paket Free (verifikasi 2026-12-12): Supabase Free *tidak menyertakan backup otomatis maupun PITR*** (dokumen menyarankan ekspor rutin). Notion gratis juga **tidak punya backup/restore bawaan untuk database**. Maka **job backup ke Drive adalah satu-satunya jaring pengaman** untuk kedua sumber.

**Keputusan pemilik: backup MINGGUAN.** Konsekuensi yang harus diterima:
- **RPO hingga 7 hari**: bila Supabase atau Notion rusak/terhapus tepat sebelum backup berikutnya, data hingga 7 hari terakhir (transaksi, check-in, jurnal, tugas baru/ubahan) **hilang** dan harus diinput ulang.
- Tak ada pemulihan ke titik waktu tertentu; kegagalan job diam-diam = tak ada cadangan berminggu-minggu ⇒ UI memperingatkan bila `backup_runs` sukses terakhir > 8 hari, ditambah tombol "Buat backup sekarang" dan ekspor manual (§8.3) sebelum perubahan besar.
- Mitigasi murah: pemilik menekan "Buat backup sekarang" setelah input banyak; naik ke Supabase Pro bila RPO 7 hari tak lagi dapat diterima (Pro: backup harian 7 hari).

Isi satu run (`lib/jobs/backup-to-drive`, memakai kunci secret di GitHub Actions):
1. **Berkas pemulihan (otoritatif)**: `json/YYYY/MM/lifloo-YYYYMMDD.json.gz` — seluruh tabel Supabase (urut stabil, termasuk baris `archived_at`) + `manifest.json`: `schema_version` (nama migrasi terakhir), `created_at`, jumlah baris per tabel, SHA-256 per tabel, **saldo per akun** (`v_account_balances`), total pemasukan/pengeluaran per bulan, **jumlah tugas/proyek/inbox Notion**, checksum berkas. Skema SQL sudah ada di git (`supabase/migrations`).
2. **Notion — Tugas, Proyek, Inbox, Knowledge, Growth**: kueri semua halaman (termasuk `Arsip`) → JSON (properti dinormalisasi + **ID halaman Notion asli**, relasi Tugas↔Proyek) dan, untuk Knowledge/Growth, isi halaman → Markdown. Kecepatan ~3 req/dtk: ±1 panggilan per 100 halaman kueri; teks tugas ada di properti sehingga tak perlu mengambil blok per halaman. Yang **tidak** ikut: riwayat versi, komentar, tampilan/filter database, lampiran yang dihosting Notion (URL kedaluwarsa), izin berbagi.
3. **CSV per tabel** (zip bertanggal) untuk dibuka di Excel.
4. **Mirror Spreadsheet (salinan baca-saja)**: `LIFLOO Salinan Baca YYYY` (satu file per tahun; tab = tabel + `notion_*`; ditimpa penuh tiap run). Pada backup pertama tiap bulan dibekukan lewat `files.copy` → `LIFLOO Snapshot YYYY-MM`. UUID/tanggal sebagai teks, rupiah angka, `valueInputOption=RAW`.
5. Catat ke `backup_runs` (jenis `weekly`/`monthly`/`manual`/`restore_test`, status, jumlah baris, `notion_task_count`, checksum, `drive_file_id`) → tampil di Settings > Backup menggantikan simulasi.

**Retensi 🟡 (dapat diubah pemilik; nilai berada di konfigurasi job, bukan di kode domain):** simpan **12 backup mingguan terakhir** + **12 backup bulanan** (backup mingguan pertama tiap bulan "dipromosikan" menjadi bulanan; ± 24 berkas JSON, ukuran kecil untuk satu pengguna). Penghapusan hanya oleh job dan hanya pada berkas berpola nama backup di folder itu. Opsi tahunan tanpa batas ditinggalkan agar sederhana; bisa ditambah.

**Akses Drive — ⚠ risiko kuota service account**: file yang *dibuat* service account dihitung terhadap service account, dan di Drive pribadi dikenal gagal dengan "Service Accounts do not have storage quota" (**tidak terverifikasi di dokumentasi yang dibaca**; diuji di langkah 7). Rencana: (A) pemilik membuat folder + berkas wadah, service account hanya memperbarui isinya; (B, **fallback yang kemungkinan lebih andal**) OAuth refresh token milik pemilik dengan scope `drive.file` (berkas dimiliki pemilik; token disimpan sebagai secret GitHub).

Batas teknis (2026-12-12): Sheets API 300 baca + 300 tulis/menit/proyek dan **60/menit/pengguna** → tulis per tab dalam satu `values.batchUpdate` dengan jeda dan backoff 429, payload ≤ ~2 MB per request; Drive: berkas ≤ 5 TB, unggah 750 GB/hari — jauh di atas kebutuhan.

### 8.2 Penjadwalan: backup mingguan + keep-alive harian (dua job terpisah)

| Job | Jadwal (GitHub Actions `schedule`, UTC) | Fungsi |
|---|---|---|
| **Backup** (`backup.yml`) | `0 20 * * 0` (Minggu 20:00 UTC = **Senin 03:00 WIB**) + `workflow_dispatch` | Ekspor Supabase + Notion → Drive/Sheets, rekonsiliasi tautan yatim, tulis `backup_runs`, terapkan retensi |
| **Keep-alive** (`keepalive.yml`) | `23 2 * * *` (harian, 09:23 WIB) + `workflow_dispatch` | Satu `POST {SUPABASE_URL}/rest/v1/rpc/keepalive` dengan header `apikey: <publishable key>`; gagal ⇒ job merah (GitHub mengirim email). Hanya dua secret/var: URL dan **publishable** key (bukan kunci secret) |

**Mengapa keep-alive terpisah:** proyek Supabase Free **dijeda setelah ~7 hari tanpa aktivitas** (dokumen pause: aktivitas rendah selama 7 hari; "beberapa permintaan ke database per hari sudah cukup"). Backup mingguan berjarak **tepat 7 hari**, sehingga **tidak cukup** sebagai keep-alive (jitter antrean GitHub bisa membuat jedanya > 7 hari). RPC `keepalive()` (migrasi 1) membaca satu baris tabel dan hanya mengembalikan waktu server, jadi aman dipanggil dengan kunci publishable.
- Catatan: ⚠ belum terverifikasi bahwa pemanggilan RPC dihitung sebagai "aktivitas" oleh Supabase; dokumen menyebut permintaan ke database. Ujilah dengan memantau status proyek uji selama > 7 hari sebelum mengandalkannya; kunjungan dashboard dan pemakaian aplikasi rutin juga dihitung.
- ⚠ GitHub dikenal menonaktifkan workflow terjadwal pada repo **publik** tanpa aktivitas ~60 hari (belum diverifikasi di sini). Mitigasi: repo privat/commit rutin, `workflow_dispatch`, peringatan di UI, dan **lapisan kedua opsional** (Cloudflare Cron Trigger gratis, 1 `fetch` ringan cukup di batas CPU 10 ms).
- Bila proyek terlanjur dijeda: dapat dipulihkan (Resume project) hingga 1 tahun sejak jeda; aplikasi tak berfungsi sampai itu.
- Alternatif tidak dipilih: Cloudflare Cron untuk backup (CPU 10 ms Free), `pg_cron`/Edge Function (⚠ ketersediaan di Free tidak terverifikasi).
- Pelaksana: file `.github/workflows/*` dikerjakan sesi lain; dokumen ini hanya menetapkan kontraknya (nama RPC, header, jadwal).

### 8.3 Ekspor manual (FR-EXP-001, FR-BKP-003)
Settings > Ekspor: pilih modul + rentang → CSV/JSON dari repository (format sama apa pun sumbernya), diunduh lewat route handler terautentikasi dengan sesi pengguna (RLS tetap berlaku). Tombol "Buat backup sekarang" memicu `workflow_dispatch` (token GitHub terbatas disimpan sebagai secret) 🟡 atau cukup membuat ekspor lokal; putuskan di langkah 9.5.

### 8.4 Prosedur restore & validasi (FR-BKP-002)
1. Pilih berkas `.json.gz` (+ manifest). Pulihkan **ke proyek Supabase uji/baru lebih dulu**, jangan menimpa produksi.
2. Terapkan `supabase/migrations`, lalu `restore-from-backup` memasukkan data urut dependensi (accounts → categories → bills → transactions …) dalam satu transaksi per tabel, mempertahankan `id`, `created_at`, `archived_at`. **Tugas/Proyek/Inbox Notion**: buat ulang halaman dari JSON (database baru atau kosong), catat **pemetaan ID halaman lama → baru**, lalu perbarui `goal_task_links.notion_page_id` sesuai pemetaan (ID Notion tak bisa dipertahankan).
3. **Validasi otomatis**: versi skema cocok; jumlah baris = manifest; SHA-256 per tabel; `id` unik & FK valid; `transfer_group_id` berpasangan (dua baris, jumlah sama); `amount > 0`; **saldo per akun dan total per bulan sama dengan manifest**; jumlah tugas/proyek/inbox hasil restore = manifest; setiap `goal_task_links` menunjuk halaman yang ada.
4. Hasil lulus/gagal per aturan ditampilkan. Hanya setelah lulus pemilik mengganti `NEXT_PUBLIC_SUPABASE_URL`/kunci ke proyek pulihan atau menjalankan restore ke proyek produksi kosong.
5. **Uji restore berkala** (mis. per kuartal, otomatis ke proyek uji) memenuhi acceptance 3.9. Pemulihan Knowledge/Growth: skrip membuat ulang halaman dari JSON/Markdown (relasi dibangun ulang lewat `ext_id`).
6. Impor Excel lama: tab `import_*` → skrip impor dengan validasi yang sama (dry-run dulu).

---

## 9. Batasan paket gratis (diverifikasi 2026-12-12 dari dokumentasi resmi)

| Layanan | Batas | Dampak/Catatan |
|---|---|---|
| Supabase Free | DB **500 MB** per proyek; egress 5 GB; Storage 1 GB; MAU auth 50.000; **2 proyek** free per akun; Edge Function 500.000 invokasi; log 1 hari; shared CPU/500 MB RAM | Data personal satu pengguna puluhan MB selama bertahun-tahun; lampiran/foto **tidak** disimpan di Supabase (tidak ada fitur itu di MVP) |
| Supabase pause | "Free projects are paused after 1 week of inactivity" (pricing); dokumen pause: **aktivitas rendah selama 7 hari**; "beberapa permintaan ke database per hari sudah cukup"; kunjungan dashboard dan request dari aplikasi dihitung; email peringatan ±1 minggu sebelumnya; dapat **dipulihkan hingga 1 tahun** setelah pause (Dashboard → Resume project) | Pencegahan: **job keep-alive harian terpisah** (§8.2; backup mingguan berjarak tepat 7 hari, tidak cukup) + pemakaian rutin; pasang alarm email. Pause = aplikasi mati sampai di-resume — risiko nyata bila pemilik tak membuka 7 hari tanpa job |
| Supabase backup | Free: **tidak ada** backup otomatis & PITR; Pro: harian 7 hari; PITR add-on berbayar | Celah ditutup §8 (RPO hingga 7 hari) |
| Supabase Auth Hook | "Before User Created" tersedia di Free | Allowlist email §4.1 |
| `pg_cron`/`pg_net` | ⚠ Ketersediaan di Free **belum terverifikasi** (dokumen tidak menyebut) | Tidak diandalkan |
| Cloudflare Workers Free | 100.000 request/hari; **CPU 10 ms/request**; 50 subrequest; 128 MB; startup 1 dtk; Worker 64 MiB (bertentangan dengan 3 MiB di OpenNext → ukur); env var 64 per Worker (5 KB tiap) | Risiko CPU §5.2 |
| Cloudflare Pages (bila dipakai) | 500 build/bulan, 1 build bersamaan, 20.000 berkas/situs, 25 MiB/berkas, deployment disimpan 30 hari + 100 terakhir | Hanya relevan untuk situs statis |
| Cloudflare Cron Triggers | Free: 5 per akun, UTC, CPU 10 ms/handler; propagasi hingga 15 menit | Tidak untuk backup |
| Google Sheets API | 300 baca & 300 tulis/menit/proyek; 60/menit/pengguna; 429 → backoff; payload ≤ 2 MB disarankan; timeout 180 dtk | Hanya job backup mingguan |
| Google Sheets/Drive berkas | Spreadsheet hingga **20 juta sel atau 100 MB** (halaman bantuan Drive saat ini; v1 menulis 10 juta — sudah usang); sel > 50.000 karakter dibuang saat konversi Excel | Satu file per tahun/bulan sudah jauh di bawah batas |
| Drive API | 1.000.000 unit/menit/proyek, 325.000/pengguna; berkas maks 5 TB; unggah 750 GB/hari/pengguna | Tak menjadi kendala. Kuota penyimpanan akun pemilik 100 GB+ (kuota service account: ⚠ lihat §8.1) |
| Notion API | rata-rata **~3 request/detik** (paket non-Business, 180/menit); 429 + `Retry-After` (maks 60 dtk per koneksi); 529 → coba ulang; teks per elemen 2000 karakter; array maks 100 elemen; 1000 blok & 500 KB per request. ⚠ "100 item per halaman hasil" tidak terverifikasi di halaman yang dibaca | **Tugas/Proyek/Inbox (jalur dashboard, di-cache)**, Knowledge, Growth, backup |
| GitHub Actions | ⚠ menit gratis & kebijakan nonaktif workflow terjadwal belum diverifikasi | Dua job singkat: backup mingguan (< 5–10 mnt) dan keep-alive harian (detik) |

---

## 10. Privasi, risiko, rencana keluar, NFR

### 10.1 Privasi
- Data keuangan & jurnal **tidak dikirim ke AI/layanan eksternal tanpa izin** (3.6, FR-AI-003, FR-JRN-005): opt-in per jenis data, default **mati**. Jurnal dan keuangan tidak berada di Notion sama sekali; Notion memegang **tugas/proyek/inbox**, Knowledge, dan Growth — jangan menaruh data keuangan/jurnal di judul atau deskripsi tugas.
- Data dalam penyimpanan pihak ketiga: Supabase (inti), Cloudflare (lalu-lintas), Google Drive (backup), Notion (Knowledge). Aktifkan 2FA di semua akun; jangan aktifkan AI bawaan Notion/Google pada konten LIFLOO; tak ada tautan publik pada folder backup.
- Berkas backup berisi seluruh data pribadi dalam teks biasa → folder Drive privat (hanya pemilik + akun job); opsional enkripsi berkas (age/AES-GCM, kunci di password manager) 🟡 — mengorbankan kemudahan membuka di Excel untuk berkas JSON (CSV/mirror tetap terbaca).
- Mirror Spreadsheet adalah salinan data keuangan yang terbaca di Drive; dipahami sebagai trade-off yang diminta.
- Jurnal: tidak masuk log/URL/analitik; opsional enkripsi isi sisi aplikasi 🟡 (mengorbankan FTS).
- Tanpa analitik/telemetri pihak ketiga di MVP.

### 10.2 Risiko
| # | Risiko | Mitigasi |
|---|---|---|
| 1 | **Proyek Free di-pause** (7 hari tanpa aktivitas); backup mingguan tepat 7 hari **tidak cukup** | **Keep-alive harian terpisah** (§8.2) + alarm; ⚠ RPC dihitung "aktivitas" belum terbukti; resume sampai 1 tahun; pertimbangkan Pro |
| 2 | **Tidak ada backup/PITR Supabase di Free + backup hanya mingguan ⇒ RPO hingga 7 hari** | §8.1; peringatan bila backup > 8 hari; tombol backup manual; uji restore; Pro bila tak dapat diterima |
| 2a | **Tugas hanya di Notion**: (i) batas ~3 req/dtk + latensi di jalur dashboard/Insights; (ii) Notion gratis tanpa backup database; (iii) tautan goal↔tugas bisa yatim; (iv) operasi dua-sistem tak atomik; (v) tugas berulang tak terpicu bila selesai di Notion; (vi) restore mengubah ID halaman | Cache + limiter + degradasi anggun (§1.2); ekspor Notion ikut backup mingguan; rekonsiliasi mingguan; remap ID saat restore (§8.4); batasi kueri berfilter tanggal/status |
| 3 | CPU 10 ms/request Workers Free | Ukur di preview; halaman tipis; paket berbayar bila perlu |
| 4 | `@supabase/ssr` di Workers belum terverifikasi | Langkah 4 (gerbang Cloudflare) sebagai gerbang |
| 5 | Kunci secret bocor (melewati RLS) | Hanya di GitHub Secrets; secret scanning; rotasi; tidak di Cloudflare/klien |
| 6 | Service account tak bisa membuat berkas di Drive pribadi | Fallback OAuth pemilik (§8.1) |
| 6a | Hook allowlist/signup salah konfigurasi ⇒ pemilik terkunci atau orang asing masuk | Gagal-tertutup; RLS owner-only sebagai lapis kedua; bootstrap tercatat (§4.1); uji di proyek uji sebelum produksi |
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

Tiap langkah = satu sub-tugas/commit kecil di `develop` (merge ke `main` oleh pemilik setelah approve). Tidak ada langkah yang menaruh rahasia atau email pemilik di repo.

| # | Langkah | "Selesai bila" |
|---|---|---|
| 0 | Persiapan pemilik (§11.2) | Proyek & akun siap; rahasia di env |
| 1 | ✅ **Migrasi SQL + config + seed + uji PGlite (`supabase/`)**; berikutnya: terapkan ke proyek **uji**, isi allowlist, aktifkan hook, uji RLS lewat HTTP (README §3) | Migrasi bersih di proyek uji; RLS terbukti dengan JWT nyata |
| 2 | Tipe DB generated, `adapters/supabase` klien & mapper, tes kontrak bersama adapter memory | Tes kontrak lulus ke proyek uji |
| 3 | Auth: Google via Supabase, hook allowlist, `middleware.ts` + guard server menggantikan demo-session | Hanya email pemilik masuk; FR-AUTH-001/003/005 |
| 4 | **Gerbang Cloudflare Workers**: deploy preview dari `develop` (OpenNext), ukur CPU/ukuran bundel, uji `@supabase/ssr` di Workers | Login Google di preview; keputusan Free vs berbayar dari angka |
| 5 | Adapter Supabase per modul: Finance (akun, kategori, transaksi, transfer RPC, anggaran) → Habits → Goals (+`goal_task_links`) → Journal → Bills/Assets/Health/Agenda/Settings | FR terkait persisten; saldo/anggaran dari view |
| 5b | **Adapter Notion untuk Tugas/Proyek/Inbox** (`TaskRepository`, `InboxRepository`): klien + limiter ~3 rps + cache/revalidate + join `goal_task_links` + "terlambat" di kode + tugas berulang | FR-TASK-001..007; dashboard < 3 dtk dengan cache |
| 6 | Dashboard terhubung data nyata + RPC `get_overview` + Insights (tugas dari Notion, cache) | < 3 dtk terukur |
| 7 | Job **backup mingguan** ke Drive/Sheets (+ Notion Tugas/Proyek/Inbox) + **keep-alive harian** + ekspor/unduh + `backup_runs` di UI + job restore (remap ID Notion→`goal_task_links`) + **uji restore** (uji akses Drive: SA vs OAuth) | FR-BKP-001..003, FR-EXP-001; restore lulus validasi |
| 8 | Adapter Notion Knowledge, Growth | FR-KNOW; limiter |
| 9 | PWA (manifest, service worker shell, ikon) + header keamanan | Lighthouse PWA dasar |
| 10 | Hardening + uji FR (e2e alur utama, audit RLS, secret scan) + dokumentasi status | Acceptance 3.9 |
| 11 | Phase 2/Should: utang/cicilan, tabungan (tabelnya sudah ada), impor Excel lama | FR-FIN-010/011 |

(Langkah 4 sengaja sebelum adapter modul besar agar risiko hosting terdeteksi dini.)

### 11.1 Keputusan terbuka (yang sudah dijawab dihapus: DB, hosting Workers+OpenNext, tugas di Notion, backup mingguan, login Google satu email)
1. 🟡 **Retensi backup** 12 mingguan + 12 bulanan (usulan; angka bisa diubah) dan apakah perlu arsip tahunan.
2. 🟡 **Terima RPO hingga 7 hari**, atau naik ke Supabase Pro (backup harian) / tambah backup manual rutin?
3. 🟡 Akses Drive untuk backup: service account (diuji dulu) atau OAuth pemilik (§8.1); enkripsi berkas backup?
4. 🟡 Paket Workers Free vs berbayar setelah mengukur CPU (langkah 4).
5. 🟡 **Agenda** (jadwal berjam) tetap di Supabase (usulan) atau ikut Notion?
6. 🟡 Cache tugas Notion: TTL ≈ 60 dtk (dashboard) / 15 mnt (Insights) — setuju? Tugas berulang hanya dibuat saat diselesaikan lewat LIFLOO — cukup?
7. 🟡 Bootstrap login pertama: nyalakan sementara *Allow new users to sign up* lalu matikan, atau buat pengguna lewat Dashboard (§4.1; belum diuji).
8. 🟡 Lapisan kedua keep-alive (Cloudflare Cron) — perlu?
9. 🟡 Offline PWA: online-only dulu (usulan)? Mata uang: IDR saja? Enkripsi isi jurnal (mengorbankan pencarian)? Kebijakan AI Phase 3.

### 11.2 Persiapan pemilik (tanpa mengirim rahasia atau email lewat chat)
1. **Supabase**: proyek produksi (region terdekat, mis. Singapore) dan proyek **uji** terpisah; *database password* di password manager. URL & publishable key → `.env.local`/Cloudflare; secret key **hanya** ke GitHub Secrets.
2. **Google OAuth (login)**: Google Cloud → OAuth client Web; redirect = callback dari Dashboard Supabase; Client ID/Secret ditempel **langsung** di Dashboard Supabase → Auth → Google.
3. **Jalankan migrasi** (`supabase/README.md`), lalu **isi `owner_allowlist` dengan email Anda sendiri lewat SQL Editor atau `psql` dengan variabel `OWNER_EMAIL` di shell Anda** (nilai tak masuk repo); aktifkan hook Before User Created; lakukan login pertama (§4.1).
4. **Cloudflare**: akun + proyek **Workers** terhubung ke repo GitHub `salmanfaishal27/lifloo` (produksi dari `main`, preview dari `develop`); variabel/secret di dashboard Cloudflare.
5. **Notion**: *internal integration* "LIFLOO"; halaman induk + database `Tugas`, `Proyek`, `Inbox`, `Knowledge`, `Growth` sesuai §3.1 (atau minta skrip setup); *Connect* integration; token → `.env.local`/Cloudflare secret; ID database → env.
6. **Google backup**: aktifkan Drive & Sheets API; service account (kunci JSON langsung ke GitHub Secrets, hapus berkasnya dari mesin); folder Drive "LIFLOO Backup" dibagikan ke email service account sebagai Editor. Bila kuota SA bermasalah: OAuth pemilik (refresh token → GitHub Secrets).
7. **GitHub Secrets/Variables** untuk job: `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (keep-alive), `SUPABASE_SECRET_KEY` (backup), kredensial Google, `NOTION_TOKEN`, ID database Notion, `BACKUP_DRIVE_FOLDER_ID`.
8. 2FA di Google, Supabase, Cloudflare, GitHub, Notion; password manager; GitHub secret scanning + push protection; repo sebaiknya privat.

---

*Dokumen ini merancang; migrasi SQL ditulis dan divalidasi di PGlite, tetapi belum ada akun, proyek, atau panggilan API berkredensial yang dibuat/dijalankan. Angka batas dan nama produk diverifikasi dari dokumentasi resmi pada 2026-12-12 dan harus dicek ulang saat implementasi.*
