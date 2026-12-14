# PHASE 10 — Menyelesaikan modul yang belum ada: rencana implementasi

Status: **HANYA RENCANA.** Tidak ada kode fitur, tidak ada migrasi diterapkan, tidak ada yang masuk `main`. Ditulis 2026-12-14 terhadap `develop` @ `7bdbe8a`.
Metode: setiap klaim "ada / belum ada" di bawah diperiksa di kode (berkas disebut di sampingnya). Yang hanya hidup di data produksi (isi tabel nyata, perilaku Cloudflare, Notion asli) **tidak terlihat dari repo** dan ditandai *belum diverifikasi*.

Aturan keras yang dibawa dari fase sebelumnya: tanpa rahasia di repo/chat; migrasi hanya **aditif, idempoten, tanpa DROP/TRUNCATE/DELETE pada objek lama**, tidak mengubah migrasi yang sudah diterapkan, timestamp berikutnya setelah `20261216000000`; migrasi diterapkan pemilik lewat Supabase SQL Editor SEBELUM deploy kode yang membutuhkannya (pola banner "database belum disiapkan" seperti Activities); UI berbahasa Inggris; tidak ada `service_role` di browser; tidak ada fitur yang diklaim sebelum dibangun dan diuji; permintaan kecil (batas Worker Error 1102, jendela transaksi 150 hari — `lib/domain/history.ts`).

---

## 0. Konvensi bersama semua batch

**Migrasi (tabel baru).** Mengikuti `supabase/migrations/20261215000000_activities_agenda.sql` §4: `create table if not exists`; `owner_id uuid not null default auth.uid()`; RLS aktif; policy select/insert/update owner-only dibuat dengan pola `drop policy if exists` + `create policy` (hanya untuk policy tabel baru itu sendiri, bukan objek lama); trigger `set_updated_at` dan `forbid_owner_change`; **tanpa grant DELETE** (hapus = `archived_at`); `unique (id, owner_id)` + FK komposit `(kolom, owner_id)` ke induk bila ada induk (kunci `goals_id_owner_key` dan `habits_id_owner_key` sudah ada dari migrasi `20261212030000`); fungsi `security invoker`, `set search_path = ''`, `revoke execute ... from public, anon`, `grant execute ... to authenticated`; grant `service_role` untuk tabel baru (job backup/restore memakainya; migrasi 13 melakukannya di baris ±376). Migrasi 5 punya daftar tabel hard-coded yang **tidak** mencakup tabel baru, jadi tiap migrasi baru mengaktifkan RLS/grant untuk tabelnya sendiri.

**Setiap tabel baru WAJIB ikut** (ini pekerjaan yang mudah terlupa dan memecahkan backup/restore):
1. `lib/jobs/tables.ts`: tambah ke `TABLES` **dalam urutan FK** (induk dulu), `FOREIGN_KEYS`, dan `SKIP_COLUMNS` bila ada kolom turunan (generated).
2. Tes backup/restore (`lib/jobs/backup/backup.test.ts`, `lib/jobs/restore/restore.test.ts`) diperbarui; jumlah tabel di `docs/BACKUP.md` ("22 tabel") dan urutan di `docs/BACKUP-RESTORE.md` §6 (daftar itu sudah usang: tidak menyebut `tasks`, `task_subtasks`, `inbox_items`, `profiles`) diperbarui.
3. Dataset ekspor (`components/features/settings/export-panel.tsx` + `lib/export/*`).
4. Setelah migrasi diterapkan di produksi: jalankan Backup manual sekali, lalu **restore drill (Batch 7)** terhadap berkas itu.

**Pola lapisan data** (diikuti Activities/Life): domain murni di `lib/domain/*` → antarmuka di `lib/repositories/index.ts` → adapter `memory` (`lib/adapters/memory/*`), `supabase` (`lib/adapters/supabase/*`, server), `http` (`lib/adapters/http/*`, klien) → route di `lib/api/*.ts` (didaftarkan di `lib/api/router.ts`, validasi memakai `lib/api/validate.ts`: `object`/`patch`/`str`/`int`/`uuid`/`date`/`arr`/`oneOf`, kunci tak dikenal ditolak) → pemilihan adapter di `lib/container.ts`. **Tes kontrak** (`lib/repositories/*.contract.test.ts`) menjalankan skenario yang sama terhadap memory, klien Supabase palsu (`lib/testing/fake-supabase.ts`) dan adapter HTTP lewat router. **Tes DB** (`npm run test:db` → `supabase/tests/run-pglite.mjs`, harness `lib/testing/pglite.ts`) menjalankan migrasi sungguhan di PGlite.

**Idempotensi tulis:** `opId` (UUID dari form) dipakai sebagai id baris (`insertIdempotent` di `lib/adapters/supabase/db.ts`), kegagalan jaringan dicoba ulang dengan kunci sama (`lib/adapters/http/call.ts`).

**Batas tes yang tidak bisa dilewati tanpa produksi** (berlaku untuk semua batch, tidak diulang di tiap bagian): perilaku Supabase nyata (RLS dengan sesi Google nyata, PostgREST), Cloudflare Workers nyata (Error 1102, subrequest, waktu CPU), tampilan 375 px di perangkat nyata, dan data nyata pemilik. Tes di sini = Vitest + PGlite + klien Supabase palsu.

---

## 1. Keadaan sekarang per item (diverifikasi di kode)

| # | Item | Yang ada | Yang belum |
|---|---|---|---|
| 1 | Agenda | Tabel `agenda_items` (`item_date`, `item_time` nullable, `title`, `done`, `archived_at`) + RLS/trigger dari migrasi 5 (daftar di `20261212010400`, baris ±10 dan ±46) + sudah di backup (`lib/jobs/tables.ts`). Domain `AgendaItem {id,date,time,title,done}`. Widget Overview (`components/features/overview/widgets.tsx` baris 60, 96, 262) sudah membaca `data.agenda`. | `AgendaRepository` hanya `list()` (`lib/repositories/index.ts`); mode supabase memakai `createNotConnectedRepositories()` → `[]`, tulis → `NotConnectedError`. Tab "Calendar" di Activities `disabled` (`components/features/activities/activities-view.tsx:47`). Tidak ada route API, adapter Supabase/HTTP, UI buat/ubah. |
| 2a | Knowledge | UI `components/features/phase2/knowledge-view.tsx`: kartu catatan, cari judul+isi, filter tag, "New note" (judul, isi, tag koma), hapus. Domain `Note {id,title,text,tags[],date}`. | Tidak ada tabel `notes` (grep migrasi: tidak ada). `NoteRepository` = `CrudRepository<Note>` tetapi di mode supabase `readOnlyCrud()` (tulis ditolak). Tidak ada edit (hanya buat+hapus), tidak ada tautan/URL ("resources" belum ada di UI atau tipe). |
| 2b | Growth | UI `growth-view.tsx` **baca-saja**: Skills (`skills: [nama, level 0–100][]`), Job applications (`JobApplication {company, role, status, updatedOn}` — **tanpa id**), dan blok "Learning plan + Certifications" yang **ditulis keras (hard-coded) hanya untuk mode demo**. `GrowthRepository` = `skills()` + `applications()` saja. | Tidak ada tabel. Tidak ada satu pun tulis. "Learning plan/Certifications" bukan data, hanya teks contoh. |
| 3 | Review berkala | `components/features/insights/insights-view.tsx`: ringkasan periode (preset/kustom) untuk transaksi, tugas, habit, tujuan; Financial Health. Fungsi murni sudah ada: `sumByKind`, `netCashFlow`, `spentInCategory`, `budgetPercent/Status` (`lib/domain/finance.ts`), `adherenceInRange`/`streak` (`habits.ts`), `goalProgress` (`goals.ts`), `moodAverage/moodCounts` (`journal.ts`), `billStatus`. Jurnal sudah persisten. | Tidak ada alur "review" (Senin–Minggu / bulan kalender + perbandingan dengan periode sebelumnya + refleksi tersimpan). |
| 4 | Transaksi berulang | Tagihan berulang `bills` + `pay_bill`/`unpay_bill` (Phase 3B); tugas berulang `complete_task`; `bill_next_due` (menjepit akhir bulan); `jakarta_today()`. Rekonsiliasi akun (Phase 6 Batch 1). | Tidak ada aturan transaksi berulang (gaji, transfer tetap), tidak ada generator. Keputusan Phase 3A: tanpa cron/scheduler. |
| 5 | Notion dua arah | Ekspor **satu arah** LIFLOO → Notion (`lib/notion/*`, `docs/NOTION-WORK.md`). Allow-list operasi di `lib/notion/client.ts:58`: `retrieve_database`, `retrieve_data_source`, `query_data_source` (POST), `create_page`, `update_page`, `retrieve_page`. Pemetaan `notionMap` di `app_settings` (`MapEntry {pageId, syncedAt, hash, failedAt}`, ≤500). Notion **belum diuji dengan Notion asli** (status doc). | Tidak ada pembacaan status dari Notion ke LIFLOO. |
| 6 | CSP | `lib/security/headers.ts`: `Content-Security-Policy-Report-Only` dengan `script-src 'self' 'unsafe-inline'`; header dipasang dua kali: `next.config.mjs` `headers()` (statis) dan `middleware.ts` (`secure()` untuk respons buatan middleware, karena di OpenNext respons itu tidak melewati `headers()`). Tidak ada nonce, tidak ada endpoint laporan. | Enforcing. `open-next.config.ts` = konfigurasi minimal **tanpa cache inkremental** (HTML tidak di-cache OpenNext; relevan untuk nonce). |
| 7 | Restore drill | Backup mingguan age → repo privat `lifloo-backup` (terbukti dekripsi: 4.560 baris, catatan memori 2026-12-13). `scripts/verify-backup.mjs` (dekripsi + hitung baris vs manifest). Alat restore `npm run restore` (`scripts/restore/cli.ts`, `lib/jobs/restore/*`): dry-run default, `--apply --confirm-project`, tolak DB tak kosong, verifikasi baris+SHA-256 per tabel+saldo+arus kas. | **Celah:** CLI restore menerima `.json.gz`, sedangkan backup nyata adalah `.age` → tidak ada jalur satu-langkah dari `.age` ke proyek kosong. Tidak ada skrip drill, tidak ada catatan hasil drill; drill **belum pernah dijalankan**. `docs/BACKUP-RESTORE.md` §6 masih menggambarkan jalur Drive, bukan repo privat. |
| 8 | Goal ↔ habit | Goal ↔ tugas ada (`tasks.goal_id`, kartu goal menampilkan tugas). Tabel `habits`, `goals` + `unique (id, owner_id)` keduanya (migrasi `20261212030000`). | Tidak ada kolom/UI penaut habit ke goal. `goal_task_links` bawaan tak dipakai (sengaja). |

---

## 2. Batch

Skala usaha: S ≈ ½–1 hari, M ≈ 2–3 hari, L ≈ 4–6 hari (perkiraan saya untuk satu sesi implementasi + tes + dokumen; **tidak termasuk** waktu pemilik menerapkan SQL, menyetujui deploy, atau menguji di produksi).

### Batch 1 — Agenda tersimpan (Calendar tab di Activities)

**Cakupan.** Agenda = acara/janji bertanggal (+ jam opsional) milik pemilik. Bukan acara berulang (tab "Routines & recurring" tetap nonaktif; ditulis di §3 sebagai di luar cakupan), bukan sinkron Google Calendar.

**Perilaku bagi pengguna.**
- Tab **Calendar** di Activities aktif: grid bulan (mundur/maju), titik di hari yang punya sesuatu; klik hari → daftar hari itu menggabungkan **agenda + tugas jatuh tempo + tagihan jatuh tempo** (logika yang sama dengan widget Monthly Grid di `widgets.tsx:60`, dipindah ke fungsi murni agar dipakai bersama).
- "New event" (judul 1–200, tanggal, jam opsional HH:MM), edit, centang selesai, hapus (= arsip). Tanpa perubahan layar lain; widget Overview otomatis menampilkan data nyata; banner "Agenda is not saved to the database yet" hilang (`components/shell/data-mode-notice.tsx`).
- Kegagalan tulis tampil "Not saved", tidak pernah "saved" (konvensi yang ada).

**Model data.** **Tidak ada migrasi.** Tabel `agenda_items` sudah memadai. *Yang harus diperiksa saat implementasi* (belum saya buka sampai baris grant): bahwa migrasi 5 memberi `select, insert, update` ke `authenticated` untuk `agenda_items` dan tanpa DELETE. Bila ternyata kurang, itu menjadi satu migrasi kecil aditif (`grant`), bukan perubahan skema.
Opsi kolom tambahan (`end_time`, `location`, `note`) **ditunda**; menambah kolom nanti aditif.

**Antarmuka & API.**
- `AgendaRepository` diperluas menjadi `CrudRepository<AgendaItem>`; `list()` mengembalikan **jendela** default (hari ini −31 s/d +92 hari) agar snapshot kecil; metode tambahan `range(from, to)` untuk navigasi bulan di luar jendela.
- Route baru `lib/api/agenda.ts` (didaftarkan di `router.ts`): `GET /agenda?from&to` (maks 500 baris), `POST /agenda`, `PATCH /agenda/:id`, `DELETE /agenda/:id` (arsip). Validasi: `object({date, title: str({min:1,max:200})}, {time: str(HH:MM), done: bool, opId: uuid})`; `patch(...)` untuk ubah; `time` kosong → `NULL`.
- Adapter: `lib/adapters/supabase/agenda.ts` (pola `journal.ts`: `fetchAll`, `insertIdempotent`, `updateRow`, `archiveRow`; urut `item_date, item_time nulls last, id`), `lib/adapters/http/agenda.ts` atau tambahan di `life.ts`/`activities.ts` (pilih modul yang paling kecil; **jangan** menaruh agenda di `/life/snapshot` agar snapshot tidak membesar), `lib/adapters/memory/index.ts` (CRUD di atas seed), dan **hapus `agenda` dari `NotConnectedRepositories`** (`not-connected.ts`) + `container.ts`.
- Pemuatan snapshot server (`lib/repositories/index.ts` ±baris 239 memanggil `r.agenda.list()`) tidak berubah bentuknya.

**File UI.** Baru: `components/features/activities/calendar-tab.tsx`, dialog event di `dialogs.tsx`, `lib/domain/agenda.ts` (grid bulan + penggabungan agenda/tugas/tagihan + urutan). Ubah: `activities-view.tsx:47` (hilangkan `disabled`, hapus chip "Should"), `widgets.tsx` (pakai fungsi bersama), `data-mode-notice.tsx`, `export-panel.tsx` (dataset Agenda).

**Tes.** Vitest: `lib/domain/agenda.test.ts` (grid, jam kosong, zona tanggal, bulan 28/29/30/31), `lib/repositories/agenda.contract.test.ts` (memory, Supabase-palsu, HTTP: buat/ubah/centang/arsip, `opId` ganda tidak menggandakan, tanggal tidak valid ditolak, `range` terbatas, kepemilikan), `lib/api/agenda.test.ts` (validasi, 401, origin, kunci tak dikenal). PGlite: tes kecil bahwa insert/update `agenda_items` oleh `authenticated` lolos RLS, owner lain tidak terlihat, DELETE ditolak.

**Rollback.** Tanpa migrasi → revert commit. Data yang sudah dibuat tetap di tabel (aman; tidak terbaca UI lama yang menganggap kosong).

**Risiko.** Tanggal dan zona (gunakan `todayInJakarta`, jangan `new Date()` lokal); jam kosong vs `00:00`; kerapatan data kecil sehingga risiko 1102 rendah.

**Tidak bisa diverifikasi tanpa produksi.** RLS dengan sesi Google nyata untuk `agenda_items`; grant nyata di proyek produksi; tampilan 375 px grid bulan.

**Usaha:** M (±2 hari). **Butuh migrasi produksi:** tidak (kemungkinan nol; lihat catatan grant).

---

### Batch 2 — Knowledge (notes/resources) dan Growth

**Apa data sebenarnya** (dari UI + tipe, bukan asumsi):
- *Knowledge*: `Note {title, text, tags, date}`; layar mendukung buat, cari, filter tag, hapus. Tidak ada tipe "resource". Usul: satu tabel `notes` dengan `kind` ('note' | 'resource') dan `url` opsional, sehingga "resources" (tautan/referensi) tidak butuh tabel kedua. Edit catatan ditambahkan (sekarang tidak ada).
- *Growth*: tiga hal berbeda, hanya satu yang nyata di UI: **skills** (nama + level 0–100), **job applications** (perusahaan, posisi, status, tanggal pembaruan), dan **learning plan + certifications** (ada hanya sebagai teks demo). Usul: tiga tabel kecil `skills`, `learning_items` (kind `course|book|certification`, status, progres selesai/total, target/selesai pada), `job_applications`. Blok demo "Learning plan" diganti data nyata.

**Perilaku bagi pengguna.**
- Knowledge: buat/ubah/hapus catatan, tipe Note atau Resource (URL, hanya `https://`/`http://`, ditampilkan sebagai tautan `rel="noopener noreferrer"`), tag, cari. Snapshot memuat **100 catatan terbaru**; pencarian di luar itu lewat `GET /notes?q=&tag=&limit=` (server). Kartu menampilkan 300 karakter pertama; isi penuh di dialog.
- Growth: tambah/ubah/hapus skill (slider 0–100), learning item (progres "6 of 10 modules" dengan bilah), sertifikasi (target/selesai), lamaran kerja (status: Wishlist, Applied, Interview, Offer, Rejected, Withdrawn). Teks "Growth is not connected yet" dan catatan demo dihapus.

**Model data** — migrasi baru `20261217000000_knowledge_growth.sql` (aditif; empat tabel baru, satu file):
- `notes`: `id`, `owner_id`, `note_date date`, `title text` (1–200), `body text` (≤10.000, boleh kosong), `tags text[]` (≤20 × ≤40; huruf kecil), `kind text check in ('note','resource') default 'note'`, `url text null check (url ~ '^https?://')` + panjang ≤2000, timestamps, `archived_at`. Indeks `(owner_id, note_date desc) where archived_at is null`. **Tanpa kolom `search` turunan** pada v1 (UI memfilter di klien seperti jurnal; menambah kolom turunan berarti menambah `SKIP_COLUMNS`); bila volume nanti butuh, tambah kolom + GIN secara aditif.
- `skills`: `name` (1–80, unik per pemilik di antara baris aktif: indeks unik parsial `(owner_id, lower(name)) where archived_at is null`), `level smallint check 0..100`, `archived_at`.
- `learning_items`: `kind check in ('course','book','certification')`, `title` (1–160), `status check in ('planned','active','done')`, `progress_done int ≥0`, `progress_total int null ≥ progress_done`, `target_date date null`, `completed_on date null`, `archived_at`.
- `job_applications`: `company` (1–120), `role` (1–120), `status check in (...)`, `applied_on date null`, `url null`, `note text ≤500`, `archived_at`. `updated_on` = turunan dari `updated_at`.
- Semua mengikuti konvensi §0; tanpa FK antar-tabel (mandiri), sehingga **urutan `TABLES` bebas** (taruh di akhir, sebelum `profiles`/`app_settings` mana pun, asal setelah tabel induknya — di sini tidak ada).
- **Perubahan tipe domain (menyentuh banyak berkas, itu inti usaha):** `JobApplication` + `id`; `Snapshot.skills` dari tuple `[name, level][]` menjadi `Skill {id, name, level}[]`; `Snapshot.learning: LearningItem[]` baru; `GrowthRepository` menjadi `{ skills, learning, applications }` masing-masing `CrudRepository`. Terdampak: `lib/domain/types.ts`, seed memory (`seed.ts`), `createEmptySeed`, `growth-view.tsx`, ekspor, tes `phase2.test.ts`.

**API.** `lib/api/knowledge.ts`: `GET/POST /notes`, `PATCH/DELETE /notes/:id`; `lib/api/growth.ts`: `GET /growth/snapshot` (skills+learning+applications satu request, meniru `/life/snapshot`), `POST/PATCH/DELETE /growth/{skills|learning|applications}[/:id]`. Validasi lewat `validate.ts`; URL divalidasi ketat (skema http/https saja; **menolak `javascript:`/`data:`**).

**Adapter.** `lib/adapters/supabase/knowledge.ts`, `growth.ts` (pola `journal.ts`), `lib/adapters/http/knowledge.ts`, `growth.ts`, memory diperluas; `not-connected.ts` tidak lagi memuat `notes` dan `growth` (tersisa hanya bagian Workspace lokal); `container.ts` disesuaikan. Pola ketahanan "tabel belum ada": bila migrasi belum diterapkan, daftar kosong + banner "Knowledge/Growth database is not set up yet", tulis ditolak (sama dengan Activities).

**File UI.** `knowledge-view.tsx` (edit, tipe resource, URL, 300 karakter pratinjau), `growth-view.tsx` (CRUD + learning), dialog baru (`components/features/phase2/growth-dialogs.tsx`), `data-mode-notice.tsx`, ekspor (dataset baru), `docs/DATA-ARCHITECTURE.md` §6.

**Tes.** Domain (validasi level, progres ≤ total, normalisasi tag, URL aman); kontrak adapter (memory/palsu/HTTP) untuk tiga repo; API (validasi, `javascript:` ditolak, batas panjang, 401, origin); **PGlite**: migrasi idempoten (dijalankan dua kali), constraint check (level 101 ditolak, URL `javascript:` ditolak), RLS (pemilik lain tak terlihat), tanpa DELETE, indeks unik parsial skill; tes backup: tabel baru masuk `TABLES`, round-trip backup→restore PGlite.

**Rollback.** Tabel baru dan kosong → aman: `drop table` hanya bila `count(*) = 0` (periksa dulu; jangan jalankan bila ada data). Kode: revert commit; UI lama membaca `[]`. Data yang sudah masuk **tidak dihapus** oleh revert kode.

**Risiko.** Perubahan tipe `Snapshot.skills` meluas (mitigasi: tipe + `tsc` menangkap semua, tes `phase2.test.ts`); isi catatan besar membebani snapshot (mitigasi: 100 terbaru + 300 karakter pratinjau + batas 10.000 karakter; **belum diukur di Worker nyata**); XSS lewat catatan (React meng-escape; URL divalidasi; CSP Batch 6 menambah lapis); catatan lama di Notion **tidak** diimpor (Notion dibaca-saja tidak dilakukan; lihat Q1).

**Tidak bisa diverifikasi tanpa produksi.** Ukuran dan waktu snapshot dengan data nyata di Cloudflare; RLS nyata; migrasi terhadap Postgres Supabase nyata (PGlite ≈ Postgres tetapi bukan identik).

**Usaha:** L (±5 hari; Knowledge ±1,5 hari, Growth ±2,5 hari termasuk perubahan tipe, ±1 hari backup/ekspor/dokumen). **Migrasi produksi: YA** (`20261217000000_knowledge_growth.sql`).

---

### Batch 3 — Review mingguan / bulanan

**Cakupan.** Halaman ringkasan tetap: **minggu** (Senin–Minggu, terakhir selesai atau sedang berjalan) atau **bulan kalender**, dibandingkan dengan periode sebelumnya, ditambah refleksi singkat yang tersimpan. Seluruh angka **deterministik** dari fungsi domain yang sudah ada. Narasi AI **opsional**, terpisah (3b).

**Perilaku bagi pengguna.** Tab **Review** di Insights (bukan item menu baru): pilih Weekly/Monthly + periode (‹ ›). Kartu: (1) Tasks — selesai, dibuat, terlambat saat ini; (2) Habits — adherence per habit + streak (`adherenceInRange`); (3) Money — pemasukan, pengeluaran, selisih, 5 kategori terbesar, anggaran yang terlampaui (`budgetStatus`), tagihan terbayar; (4) Journal — jumlah entri, rata-rata mood (`moodAverage`); (5) Goals — milestone selesai pada periode, goal bergerak; (6) Agenda — jumlah acara (setelah Batch 1). Setiap kartu menyebut rentang tanggal dan sumber (konvensi FR-ANA-002) dan **panah ▲▼ vs periode sebelumnya**. Bagian bawah: tiga isian (What went well / What I learned / Focus next) → **Save review**.

**Batas data yang harus ditampilkan jujur** (bukan disembunyikan): tugas selesai hanya dimuat 60 hari (`TASK_DONE_WINDOW_DAYS`), transaksi 150 hari (`windowStartFor`), check-in 400 hari. Bila awal periode (atau periode pembanding) melewati jendela itu, kartu terkait menampilkan "n/a — outside the loaded window" alih-alih angka yang menyesatkan. Review bulan sebelumnya pada awal bulan masih di dalam jendela.

**Model data.** **Tanpa migrasi.** Refleksi disimpan sebagai **entri jurnal** (tabel `journal_entries` yang sudah ada) berjudul `Weekly review 2026-W50` / `Monthly review 2026-11`, tag `review` + `weekly|monthly`, isi = tiga bagian teks. Simpan ulang = **update** entri yang judulnya sama (bukan membuat baru) → idempoten tanpa kunci khusus. Konsekuensi: refleksi muncul di Journal dan ikut backup/ekspor otomatis; **tetapi** ikut terkirim ke AI bila `aiScope.jr` aktif (diberitahukan di UI).

**API.** Tidak ada route baru untuk 3a (semua dari snapshot + jurnal yang ada). Fungsi murni baru `lib/domain/review.ts`: `reviewPeriod(kind, anchor, weekStart)`, `buildReview(period, data, today)` → objek angka + penanda `outsideWindow`; `expenseByCategory` (agregasi kategori; belum ada di `finance.ts` — hanya `spentInCategory` per kategori).

**3b — narasi AI (opsional, dipisah supaya 3a tetap dikirim tanpa AI).** `POST /api/v1/ai/review {period, kind}` di `lib/api/ai.ts` meniru `/ai/analyze`: gerbang persetujuan sama (`aiConsented`, `aiEnabled`, cakupan per kategori data `aiScope.tx/task/jr/hab`), memakai **satu** jatah dari batas 20/jam & 100/hari, angka dikirim sebagai fakta hasil hitung kode (model hanya menarasikan), jurnal hanya bila `aiScope.jr` aktif. Hasil terakhir hanya di localStorage (seperti AI Analysis). **Risiko khusus:** menambah cakupan data ke AI dapat menuntut menaikkan `AI_CONSENT_VERSION` (`lib/ai/consent.ts`) sehingga pemilik diminta setuju ulang. Panggilan Claude nyata belum pernah diuji untuk fitur ini.

**File UI.** `components/features/insights/review-view.tsx`, penambahan tab di `insights-view.tsx`, `lib/domain/review.ts` (+ tes).

**Tes.** Domain: batas minggu (Senin awal; pergantian bulan/tahun; minggu ISO 53), periode kosong, periode di luar jendela, perbandingan dengan pembagi nol, kategori terbesar stabil saat seri. Kontrak: simpan refleksi dua kali = satu entri. 3b: tes API dengan jaringan palsu (gerbang 403, 429, 503 tanpa kunci, tidak ada teks jurnal di prompt bila `jr` mati).

**Rollback.** Revert kode. Entri jurnal bertag `review` yang sudah dibuat tetap (data pemilik; bisa dihapus dari Journal).

**Risiko.** Angka yang salah sangat merusak kepercayaan → seluruh angka lewat fungsi yang sudah dites; hindari duplikasi logika di komponen. Minggu mulai Senin (Q6).

**Tidak bisa diverifikasi tanpa produksi.** Kecocokan angka dengan data nyata 150 hari; panggilan Claude (3b); tampilan 375 px.

**Usaha:** 3a = M (±2,5 hari); 3b = S–M (±1,5 hari). **Migrasi produksi: tidak.**

---

### Batch 4 — Transaksi berulang (gaji, tetap)

**Cakupan.** Aturan untuk **pemasukan** dan **pengeluaran tetap** yang memunculkan transaksi biasa pada tanggal jatuh tempo — **dengan konfirmasi pemilik**, bukan otomatis diam-diam. **Langganan dan cicilan yang berupa tagihan tetap di Bills** (sudah ada: `subscription`, frekuensi, tombol Pay, sisa cicilan lewat nama/seed "Phone installment 7/12") — jangan digandakan; aturan berulang dipakai untuk **gaji/pemasukan** dan pengeluaran tetap yang tidak ingin diperlakukan sebagai tagihan (lihat Q4). Cicilan dengan jumlah kali terbatas didukung lewat `total_runs`. **Transfer berulang ditunda** (transfer = dua baris lewat `record_transfer`; menambah risiko pasangan tidak lengkap).

**Bagaimana dibuat (keputusan yang diminta).** Dibandingkan:
| Cara | Kelebihan | Kekurangan |
|---|---|---|
| Otomatis saat aplikasi dibuka | Tanpa klik | Transaksi uang muncul tanpa sadar; dua tab/perangkat berpotensi balapan; gagal diam-diam di tengah memuat; nominal gaji bervariasi salah |
| Terjadwal (Cron Trigger Worker) | Tepat waktu | Berjalan **tanpa sesi pemilik** → butuh kunci server berhak penuh (menembus RLS owner-only); membutuhkan entry Worker kustom di OpenNext; bertentangan dengan keputusan Phase 3A |
| **Daftar "Due" + konfirmasi (rekomendasi)** | Pemilik melihat dan menyetujui; nominal bisa diubah per kejadian; tanpa kunci khusus; mengikuti pola tagihan | Satu klik per kejadian (tersedia "Post all due" untuk beberapa sekaligus) |

**Perilaku bagi pengguna.** Finance › kartu/tab **Recurring**: daftar aturan (nama, jenis, nominal, akun, kategori, frekuensi, tanggal berikutnya, sisa kejadian). Banner di Finance dan Overview: "2 recurring items due". Tiap kejadian jatuh tempo menampilkan tombol **Post** (dialog terisi, nominal dapat diubah untuk kejadian itu), **Skip** (maju tanpa membuat transaksi), dan **Post all due**. Kejadian terlewat **tidak diisi diam-diam**: kejadian yang ketinggalan dicantumkan satu per satu (maks 12 terakhir; selebihnya "Skip older"). Peringatan kemungkinan duplikat: transaksi serupa (jenis sama, akun sama, nominal sama, ±3 hari) sudah ada — ini penting karena pemilik mungkin sudah mencatat gaji manual atau lewat Quick Capture dari HP.

**Model data** — migrasi `20261218000000_recurring_transactions.sql`:
- Tabel `recurring_rules`: `id`, `owner_id`, `name` (1–120), `kind check in ('income','expense')`, `amount bigint check > 0`, `account_id` + `category_id` (FK komposit `(…, owner_id)` ke `accounts`/`categories`), `note` (≤500), `frequency check in ('weekly','monthly','yearly')`, `day_of_month smallint null` (1–31; 29–31 dijepit ke akhir bulan seperti `bill_next_due`), `weekday smallint null` (0–6), `start_date`, `end_date null`, `next_run date not null`, `total_runs int null`, `runs_done int not null default 0`, `paused bool`, timestamps, `archived_at`; check kombinasi frekuensi/hari. Indeks `(owner_id, next_run) where archived_at is null and not paused`.
- RPC `post_recurring(p_rule_id uuid, p_run_date date, p_amount bigint default null) returns jsonb` (`security invoker`): kunci advisory per aturan; **hanya** menerima `p_run_date = next_run` (kejadian berikutnya yang menunggu; menolak melompat → tidak ada pembuatan massal tak sengaja); membuat transaksi dengan **id turunan deterministik** `md5('lifloo:rec:' || rule_id || ':' || run_date)::uuid` dan `ON CONFLICT (id) DO NOTHING` (trik yang sama dengan `pay_bill`); lalu memajukan `next_run`, menaikkan `runs_done`, dan mengarsipkan/menjeda aturan saat `runs_done = total_runs` atau melewati `end_date`. Mengembalikan `{transactionId, created, nextRun}`; panggilan ulang = `created:false` tanpa efek (idempoten).
- RPC `skip_recurring(p_rule_id, p_run_date)`: hanya memajukan `next_run`.
- `jakarta_today()` untuk perbandingan "due"; tanggal transaksi = `run_date` (bukan hari ini), agar laporan bulan benar.
- Rollback: `drop function` kedua RPC, lalu `drop table recurring_rules` **hanya bila kosong** (periksa dahulu). Transaksi yang sudah dibuat adalah baris biasa dan tetap.

**Interaksi dengan sistem lain (diverifikasi di kode / harus dites).**
- **Reconcile** (Phase 6 Batch 1): transaksi hasil Post adalah transaksi biasa; saldo hitung bergeser tepat sebesar nominal pada tanggal itu. Karena `run_date` bisa lebih lama dari rekonsiliasi terakhir suatu akun, dialog Post memperingatkan bila `run_date` < tanggal rekonsiliasi terakhir akun itu (kunci penanda di `app_settings`; nama kunci diperiksa di `docs/PHASE6-BATCH1.md` / `lib/adapters/supabase/settings.ts` saat implementasi — **belum saya verifikasi**).
- **Anggaran**: pengeluaran dihitung di bulan `run_date` oleh `spentInCategory` seperti pengeluaran biasa; pemasukan tidak memengaruhi anggaran.
- **Net worth, Financial Health (savings rate), Insights/Review**: otomatis ikut karena transaksi biasa; transfer tetap tidak dihitung.
- **Quick Capture HP** (`capture_transaction`): dapat menghasilkan duplikat dengan aturan yang sama → peringatan duplikat di atas; tidak ada deduplikasi otomatis.
- **Bills**: tidak ada tumpang tindih bila pemilik memegang aturan "pengeluaran → Bills, pemasukan → Recurring" (Q4).
- **Recategorize/Clean-up**: tidak terpengaruh (kategori eksplisit di aturan).

**API.** `lib/api/recurring.ts`: `GET /recurring` (aturan + `due` dihitung), `POST /recurring`, `PATCH /recurring/:id` (jeda, ubah, arsip), `POST /recurring/:id/post {runDate, amount?, opId?}`, `POST /recurring/:id/skip {runDate}`, `POST /recurring/post-due {ids≤20}` (berurutan, berhenti pada kegagalan pertama). Validasi: `object` + `oneOf` frekuensi + `date`; nominal `int(1, MAX)`.

**Adapter.** `RecurringRepository` baru di `lib/repositories/index.ts` (+ tipe domain `RecurringRule`, fungsi murni `lib/domain/recurring.ts`: `nextRunAfter`, `dueRuns(rule, today)` — **satu sumber kebenaran** untuk tanggal; RPC di SQL harus identik dan diuji silang di PGlite), adapter memory/supabase/http, kontrak test seperti Activities (pola RPC + fake RPC di `fake-supabase.ts`).

**File UI.** `components/features/finance/recurring-tab.tsx`, dialog Post/Edit, banner di `finance-view.tsx` dan widget Overview, `lib/domain/recurring.ts`, ekspor + `tables.ts` (`recurring_rules` setelah `accounts`, `categories`).

**Tes (terberat di seluruh rencana, sesuai risiko uang).** PGlite: klik ganda/`replay` (2× Post = 1 transaksi), Post dengan `run_date ≠ next_run` ditolak, akhir bulan (31 Jan → 28/29 Feb; 29 Feb tahun kabisat), `weekly`, `yearly` 29 Feb, `end_date`, `total_runs` terakhir mengarsipkan aturan, `paused` tidak muncul di due, akun/kategori terarsip ditolak oleh trigger `tx_validate`, pemilik lain tak terlihat, `anon` tanpa EXECUTE; tes silang domain TS ↔ SQL pada ±200 tanggal; kontrak adapter; API (validasi, `post-due` berhenti pada kegagalan). Tidak ada tes yang dapat menyentuh uang nyata.

**Risiko.** Uang ganda/hantu bila derivasi id atau tanggal salah (mitigasi: tes di atas + konfirmasi manual); nominal gaji berubah (dialog bisa mengubah per kejadian); salah anggap tumpang tindih dengan Bills (Q4); zona waktu (Jakarta).

**Tidak bisa diverifikasi tanpa produksi.** RPC terhadap Postgres Supabase nyata (`security invoker` + RLS dengan sesi nyata); perilaku dua tab/perangkat serentak; tampilan 375 px.

**Usaha:** L (±5 hari). **Migrasi produksi: YA** (`20261218000000_recurring_transactions.sql`; diterapkan SEBELUM deploy; tanpa itu muncul banner dan tulis ditolak).

---

### Batch 5 — Notion → LIFLOO untuk STATUS tugas saja (dua arah, terbatas)

**Rekomendasi di muka: bangun, tetapi paling akhir dan hanya bila pemilik memang mengubah status di Notion (Q5).** Alasan: biayanya kecil (±1 panggilan Notion per sinkron; tanpa migrasi; tanpa izin baru), tetapi nilainya nol sampai Notion terhubung nyata dan dipakai untuk mengubah status — padahal **seluruh ekspor satu arah belum pernah diuji dengan Notion asli** (`docs/NOTION-WORK.md`). Membangun arah balik di atas sesuatu yang belum terbukti menambah permukaan galat. Jalan aman: uji dulu ekspor nyata ≥1 minggu, baru putuskan.

**Perbandingan cara tarik.**
| Cara | Biaya / risiko | Putusan |
|---|---|---|
| **Cron / polling berkala** | Tidak ada pemicu di Worker kecuali Cron Trigger → berjalan tanpa sesi → butuh kunci server menembus RLS owner-only dan entry Worker kustom di OpenNext; melanggar prinsip "semua tulis memakai sesi pemilik + RLS" | **Tolak** |
| **Saat Activities dibuka + tombol "Pull from Notion"** (rekomendasi) | Memakai sesi pemilik; throttle 5 menit (stempel di localStorage); 1–3 panggilan Notion per tarik (anggaran subrequest 40 sudah ada, `NOTION_MAX_CALLS`) | **Pilih** |
| Webhook Notion | Butuh endpoint publik tanpa sesi + verifikasi tanda tangan + rahasia baru | Tolak (permukaan serangan baru) |

**Perilaku bagi pengguna.** Activities menampilkan hasil tarik: "2 tasks updated from Notion", dan daftar **konflik** (LIFLOO menang, ditampilkan agar jelas). Hanya `Status` yang ditarik: bukan judul, tanggal, prioritas, isi.

**Aturan konflik (tanpa cap waktu, karena `Task` tidak punya `updatedAt` dan `last_edited_time` Notion ikut berubah oleh dorongan kita sendiri).** Entri `notionMap` bertambah satu kolom `st` = status **terakhir yang dicerminkan** (diisi saat mendorong dan saat menarik). Untuk tiap tugas terpetakan: N = status di Notion (dipetakan ke 3 nilai LIFLOO), L = status LIFLOO sekarang, M = `st`.
- N = M → Notion tidak berubah → tidak ada tindakan.
- N ≠ M dan L = M → hanya Notion berubah → **terapkan N ke LIFLOO**.
- N ≠ M dan L ≠ M → keduanya berubah → **LIFLOO menang**, dicatat sebagai konflik, status LIFLOO didorong pada sinkron berikutnya.
- Entri lama tanpa `st` → **baseline**: catat N sebagai M, tanpa menerapkan apa pun (tarikan pertama tidak mengubah satu pun tugas).
- Status Notion yang mirip "cancelled/dropped" atau tidak terpetakan → dilewati dan dilaporkan (LIFLOO tidak punya "Cancelled").

**Pencegahan loop.** (1) Pembanding adalah status yang dicerminkan (`st`), bukan waktu. (2) Setelah menerapkan N ke LIFLOO, entri peta langsung ditulis ulang dengan `st` baru **dan hash baru** dari keadaan tugas sekarang → `autoSync`/Sync berikutnya melihat "unchanged" dan **tidak menulis balik ke Notion**. (3) Rute tarik tidak memanggil `autoSync`. (4) Tarik hanya menyentuh `status`, tidak pernah membuat/mengarsipkan halaman Notion. (5) Menyelesaikan tugas berulang lewat tarik memakai RPC `complete_task` (penerus dibuat atomik) dengan `opId` deterministik dari `taskId + N` sehingga ulangan tidak menggandakan penerus; penerus baru ikut diekspor seperti biasa (perilaku yang sama dengan menyelesaikan di LIFLOO).

**Yang harus ditambahkan pada allow-list `lib/notion/*`** (kecil; **tidak ada operasi HTTP baru**, `query_data_source` sudah diizinkan dan sudah dipakai `findByLiflooId`):
- `client.ts`: fungsi `queryStatuses(d, dataSourceId, props, cursor?)` — body kueri berfilter (`LIFLOO ID is_not_empty`), `page_size ≤ 100`, maksimum 3 halaman per tarik; hasil dipangkas ke `{pageId, liflooId, statusRaw, databaseId, inTrash}` oleh pengurai ketat (tidak ada properti lain yang dibaca/disimpan).
- `work.ts`: kebalikan `mapStatusName`: `statusFromProperty(RawProperty, value, overrides) → LiflooStatus | 'unmapped'` (grup *status*: To-do/In progress/Complete; *select*: nama), memakai override `statusMap` yang sama.
- `sync.ts`: `pullStatuses(c)` + guard yang ada diterapkan ulang: halaman harus berada di database terkonfigurasi (`pageDatabaseId`), `LIFLOO ID` harus berupa UUID tugas yang ada **dan** `pageId` harus sama dengan yang ada di peta (halaman palsu dengan `LIFLOO ID` tugas lain tidak diterima), tidak `in_trash`.
- Route: `POST /api/v1/work/notion/pull` → `{results:[{taskId, from, to, outcome: applied|unchanged|conflict|skipped|baseline, message?}], remaining}`; butuh sesi + origin sama (seperti `/sync`).
- Izin integrasi Notion **tidak berubah** (sudah "Read content" + "Insert" + "Update"); data Notion yang masuk hanya salah satu dari 3 nilai enum status → tidak ada teks bebas dari Notion masuk ke LIFLOO/AI.

**Tes.** Domain: tabel kebenaran (N/L/M) lengkap, baseline, tak terpetakan, "complete" pada tugas berulang. Sync dengan `fetch` palsu (fixtures `lib/notion/fixtures.ts`): halaman dari database lain ditolak, `LIFLOO ID` salah, `pageId` tak cocok peta, 429/5xx berhenti, anggaran 40 tidak terlampaui, paginasi 3 halaman, tarik dua kali = efek sekali, dorong setelah tarik = tanpa panggilan tulis (loop). Tidak ada tes dengan Notion asli.

**Rollback.** Revert kode; kolom `st` tambahan di JSON `notionMap` diabaikan oleh kode lama (`readNotionMap` perlu diperiksa agar tidak menolak kunci tak dikenal — **verifikasi saat implementasi**). Tanpa migrasi.

**Risiko.** Status berubah tanpa sepengetahuan (mitigasi: ringkasan hasil + baseline); semantik status Notion kustom pemilik; menutup tugas berulang dari Notion membuat penerus; Notion nyata belum teruji.

**Tidak bisa diverifikasi tanpa produksi.** Seluruhnya terhadap Notion asli (bentuk respons kueri berfilter pada versi API `2026-03-11`, properti Status vs Select), latensi dari Worker, batas laju Notion.

**Usaha:** M (±2,5 hari). **Migrasi produksi: tidak.**

---

### Batch 6 — CSP enforcing (nonce) di OpenNext/Workers

**Keadaan sekarang (diverifikasi di kode).** Header dibentuk satu fungsi (`lib/security/headers.ts`) dan dipasang di dua tempat: `next.config.mjs` (`headers()`, statis; hanya aset/halaman yang dilayani Next) dan `middleware.ts` (`secure()`; untuk respons yang dibuat middleware — redirect, 401, 503 — karena di OpenNext respons itu melewati `headers()`). CSP dikirim sebagai **Report-Only** dengan `script-src 'self' 'unsafe-inline'`. Tidak ada nonce dan tidak ada endpoint laporan; pelanggaran hanya terlihat di konsol browser (`docs/PHASE8-SECURITY.md`). `open-next.config.ts` tidak memakai cache inkremental → HTML tidak di-cache oleh OpenNext, jadi nonce per permintaan layak secara prinsip (**belum dibuktikan pada build nyata**).

**Pendekatan.** Next.js 15 membaca header `Content-Security-Policy` dari **request** yang dikirim middleware, mengambil nonce-nya, dan menempelkannya ke skrip framework yang ia sisipkan. Jadi:
- `middleware.ts` membuat nonce per permintaan (`crypto.randomUUID()` → base64), menaruhnya di header request `x-nonce` **dan** header CSP request, serta di header CSP respons.
- `script-src 'self' 'nonce-<n>' 'strict-dynamic'` — **tanpa** `'unsafe-inline'` (di browser modern `'unsafe-inline'` diabaikan bila ada nonce; ditaruh hanya sebagai fallback tidak berbahaya). Produksi tanpa `unsafe-eval`.
- `style-src` **tetap `'unsafe-inline'`**: React memakai atribut `style={{…}}` yang tidak bisa diberi nonce. Risiko sisa (injeksi gaya, bukan skrip) diterima secara eksplisit dan dicatat (Q7).
- CSP dipindah dari `next.config.mjs` (statis, tak bisa bernonce) ke middleware; header lain tetap statis. Fungsi baru `buildCsp(nonce)`; tes unit pada string hasil.
- Setiap halaman HTML harus **dinamis** (nonce berubah per permintaan; HTML prerender membawa nonce basi). Halaman terlindungi sudah dinamis (cookie). `/login` perlu diperiksa dan dipaksa dinamis (mis. membaca `headers()` di layout akar). Pastikan tidak ada `Cache-Control: s-maxage` pada HTML.
- Skrip inline buatan sendiri (inisialisasi tema, pendaftaran service worker PWA) — **belum diinventarisasi**; langkah pertama implementasi: `grep` `dangerouslySetInnerHTML`, `<script`, dan baca `app/layout.tsx`; yang ditemukan diberi nonce lewat `x-nonce` atau dipindah ke berkas.

**Rollout bertahap (staging tidak ada: `STAGING_ENABLED` kosong, jadi tidak ada lingkungan uji produksi-serupa selain preview lokal workerd).**
1. **S0 — alat ukur.** Variabel `CSP_MODE = off | report | enforce` dibaca di middleware; nilai diteruskan lewat `wrangler deploy --var CSP_MODE:<nilai>` seperti `DATA_MODE` (perubahan pada `.github/workflows/deploy.yml` → harus ditinjau terpisah; **variabel polos di dashboard dihapus oleh `deploy.yml`**, jadi tidak bisa diubah tanpa deploy). Endpoint `POST /api/csp-report` (hanya sesi pemilik; isi ≤4 KB; hanya mencatat `violated-directive` dan **origin** `blocked-uri`, tidak menyimpan apa pun; tanpa URL penuh/kueri). Mode `report` = nonce + CSP ketat sebagai **Report-Only** (bukan lagi `'unsafe-inline'`).
2. **S1 — uji lokal.** `npm run preview` (OpenNext + workerd): periksa `/login`, `/overview`, `/finance`, `/activities`, `/settings` (ekspor memakai blob/worker), `/auth/callback`; konsol browser bersih; header respons berisi nonce berbeda pada dua permintaan berturut-turut dan nonce yang sama di header dan atribut `<script nonce>`.
3. **S2 — produksi, Report-Only dengan nonce selama ≥7 hari.** Pemilik memakai semua halaman dan **login Google baru di jendela privat** (login adalah jalur paling rapuh: skrip tombol Google di `app/login/google-login.tsx`; `form-action` sudah mengizinkan `https://accounts.google.com` dan origin Supabase). Hitung laporan di log.
4. **S3 — enforce.** Setelah 7 hari tanpa pelanggaran sah. **Sebelum deploy, pemilik membiarkan satu sesi login tetap terbuka di profil browser lain**; bila login rusak, sesi itu masih bisa dipakai sementara rollback dideploy.
5. **Rollback:** set `CSP_MODE=report` (atau `off`) di deploy berikutnya + Approve; ±5–10 menit. Kode tidak perlu direvert.

**Cara memverifikasi tanpa merusak login.** Urutan di atas (report dulu, enforce terakhir); uji login di jendela privat saat `report`; sesi cadangan saat `enforce`; `scripts/check-csp.mjs` (baru, kecil) memeriksa dua permintaan beruntun ke URL tertentu (header ada, nonce berbeda, nonce di HTML sama dengan header, tidak ada `unsafe-inline` pada `script-src`). Jangan menguji login lewat pengguna otomatis (tidak ada akun uji; Google OAuth tidak boleh diotomatisasi).

**Tes.** Vitest: `buildCsp(nonce)` (setiap direktif, tanpa `unsafe-eval` di produksi, origin Supabase), middleware (nonce unik, header di redirect/401/503 juga), mode `off/report/enforce` memilih nama header yang benar, endpoint laporan (batas ukuran, 401 tanpa sesi). Browser/Workers nyata: tidak dapat dibuktikan dari tes.

**Risiko.** Login rusak (terbesar; mitigasi di atas); biaya CPU Worker per permintaan (kecil, tetapi **belum diukur**; ukur di `docs/PERF-REPORT.md` cara yang sama); `strict-dynamic` dan pustaka pihak ketiga yang memuat skrip (belum ada pihak ketiga, hanya aset sendiri); PWA/service worker memakai `worker-src 'self' blob:` (sudah ada).

**Tidak bisa diverifikasi tanpa produksi.** Seluruh perilaku di Cloudflare nyata, login Google nyata di bawah CSP enforcing, PWA terpasang di HP.

**Usaha:** M (±3 hari kode+tes, ditambah ±7 hari kalender masa Report-Only yang tidak memakan waktu kerja). **Migrasi produksi: tidak.** **Perubahan workflow:** ya (`deploy.yml` meneruskan `CSP_MODE`).

---

### Batch 7 — Restore drill (latihan pemulihan backup `.age` ke proyek Supabase kosong)

**Tujuan.** Membuktikan bahwa backup mingguan **benar-benar dapat dipulihkan** dan mengukur waktunya (RTO nyata), tanpa menyentuh produksi.

**Prasyarat (pemilik).** (a) Satu berkas backup `.age` terbaru dari repo privat `lifloo-backup` (unduh lewat GitHub web atau `gh`); (b) berkas kunci privat age (di luar OneDrive); (c) **proyek Supabase kedua** sementara — Supabase Free memperbolehkan dua proyek aktif, produksi memakai satu (**belum diverifikasi ulang terhadap kebijakan Supabase saat ini; pemilik cek di dashboard**); (d) repo `lifloo` di **salinan bersih** dengan `npm ci` (jangan di folder OneDrive).

**Skrip yang akan dibuat** (`scripts/drill/`, tidak menyentuh produksi):
1. `scripts/drill/build-schema.mjs` — menyambung semua `supabase/migrations/*.sql` berurutan nama menjadi **satu berkas** `drill-schema.sql` (header: daftar migrasi + hash SHA-256) agar pemilik cukup menempelkan ke SQL Editor proyek **drill** (bila editor menolak ukuran, skrip dapat `--split` per berkas).
2. `scripts/drill/restore-drill.mjs` — penghubung `.age` → pemulihan:
   - **Pengaman:** menolak jalan bila `SUPABASE_URL` memuat ref produksi (`tgwjtcjfthlzlssntaki`, daftar tolak dibaca dari argumen/`PROD_REF` agar tidak tertanam rahasia — ref bukan rahasia) atau bila `--confirm-project` ≠ ref tujuan.
   - Dekripsi lokal (pustaka `age-encryption`, sama dengan `verify-backup.mjs`) ke **folder sementara baru** (izin pemilik saja), memanggil logika `verify-backup` (baris vs manifest), lalu memberi jalur `.json.gz` itu ke fungsi `restore()` yang **sudah ada** (`lib/jobs/restore/restore.ts`; tidak menulis ulang logika pemulihan): **dry-run dulu**, lalu `--apply` hanya bila dry-run lulus.
   - **Verifikasi independen setelah pemulihan** (di luar pemeriksaan bawaan restore): (i) `SELECT count(*)` per tabel lewat PostgREST (`Prefer: count=exact`, `HEAD`) = jumlah baris di bundel **dan** manifest; (ii) saldo tiap akun dari `v_account_balances` = saldo di manifest; (iii) total pemasukan/pengeluaran per bulan (`v_monthly_cashflow`) = manifest; (iv) sampel 25 transaksi acak (dipilih dengan seed, id dicetak, **tanpa isi**) dicocokkan kolom demi kolom dengan bundel; (v) tes RLS: permintaan dengan kunci publishable **tanpa sesi** ke `accounts`/`transactions` mengembalikan 0 baris atau ditolak; (vi) setiap tabel di `TABLES` ada di bundel (tabel baru Batch 2/4 tidak terlewat).
   - Keluaran hanya angka, ref proyek, durasi tiap tahap; **tidak pernah isi baris** (kebijakan sama dengan `verify-backup.mjs`). Kode keluar ≠ 0 bila ada ketidakcocokan.
   - Setelah selesai: menghapus folder sementara (menimpa lalu menghapus berkas; catatan jujur: pada SSD/OneDrive penimpaan tidak menjamin penghapusan fisik → folder sementara **harus di luar OneDrive**, mis. `%LOCALAPPDATA%\Temp\lifloo-drill`).
3. `docs/RESTORE-DRILL.md` — prosedur ± satu halaman + **tabel catatan hasil** (tanggal, nama berkas backup, jumlah baris, lulus/gagal, durasi per tahap, catatan) agar drill berikutnya dapat dibandingkan. Sekaligus memperbarui `docs/BACKUP-RESTORE.md` §6 (jalur repo privat + `.age`, urutan tabel dari `tables.ts`).

**Prosedur untuk pemilik (runnable):**
1. Supabase → New project `lifloo-drill` (wilayah sama dengan produksi). Catat ref + URL.
2. `node scripts/drill/build-schema.mjs` → tempel `drill-schema.sql` di SQL Editor proyek drill → Run. Hasil harus "Success"; setiap migrasi idempoten sehingga ulangan aman.
3. Authentication → Users → **Add user** (email + kata sandi sementara, auto-confirm) — tidak perlu Google di proyek drill. Salin UUID pengguna baru (= `<owner-baru>`). `owner_allowlist` tidak dipulihkan dan tidak diperlukan untuk restore.
4. PowerShell:
   ```powershell
   $env:SUPABASE_URL = "https://<ref-drill>.supabase.co"
   $env:SUPABASE_SECRET_KEY = Read-Host "Secret key proyek DRILL"
   node scripts/drill/restore-drill.mjs --backup C:\path\lifloo-2026-12-13.age --identity C:\path\lifloo-backup.agekey --target-owner <owner-baru> --confirm-project <ref-drill>
   ```
5. Baca ringkasan: semua tahap **PASS** dan total baris = angka verify-backup (mis. 4.560 pada backup 2026-12-13 — angka akan bertambah). Catat di `docs/RESTORE-DRILL.md`.
6. (Opsional, manual) jalankan aplikasi lokal dengan URL + kunci publishable drill dan masuk dengan pengguna langkah 3 untuk melihat Finance — **tidak otomatis** dan membutuhkan konfigurasi Auth tambahan.
7. **Hapus proyek drill** (Settings → General → Delete project): berisi seluruh data pribadi. Hapus berkas `.age`, bundel dekripsi, dan berkas kunci dari folder kerja.

**Tes (di repo).** Vitest dengan PGlite: round-trip backup → bundel → `restore-drill` ke PGlite kosong (memakai `lib/jobs/testing/pglite.ts`); kasus: ref produksi ditolak, target tak kosong ditolak, backup rusak (satu byte) ditolak sebelum menulis, tabel hilang dari bundel terdeteksi, dry-run tidak menulis. Skrip dibuat dapat disuntik `fetch`/target palsu agar dapat dites tanpa jaringan.

**Rollback.** Skrip hanya menambah berkas di `scripts/drill` + dokumen; tidak ada perubahan perilaku aplikasi. Tidak ada yang perlu dikembalikan di produksi (drill tidak pernah menyentuhnya).

**Risiko.** Plaintext data pribadi sementara ada di disk (mitigasi: folder di luar OneDrive, dihapus, proyek drill dihapus); salah mengarahkan `SUPABASE_URL` ke produksi (mitigasi: daftar tolak + `--confirm-project` + tolak DB tak kosong sudah ada di `restore()`); batas ukuran SQL Editor; skema backup lama vs migrasi baru (`--allow-schema-mismatch`, tercatat).

**Tidak bisa diverifikasi tanpa produksi / tanpa pemilik.** Semuanya terhadap Supabase nyata: PostgREST nyata, batas laju Free, durasi pemulihan 4,5 rb baris (**belum ada angka**), SQL Editor menerima skema penuh, bahwa kunci privat benar-benar cocok dengan berkas terbaru (sudah terbukti sekali pada backup 2026-12-13 menurut catatan, bukan oleh saya). Drill ini adalah satu-satunya bukti nyata pemulihan; sebelum dijalankan oleh pemilik, status "pemulihan terbukti" **tidak boleh diklaim**.

**Usaha:** M (±2,5 hari kode+tes+dokumen; drill oleh pemilik ±1 jam). **Migrasi produksi: tidak** (hanya proyek drill menerima SQL).

---

### Batch 8 — Goal ↔ habit

**Cakupan.** Habit dapat ditautkan ke **satu** goal (banyak habit per goal). Habit tidak mengubah progres goal otomatis (progres goal tetap menurut metodenya: milestone atau nilai); tautan hanya untuk tampilan dan ringkasan.

**Perilaku.** Dialog habit: pilihan "Goal" (goal berstatus Planned/Active). Kartu goal: chip "Habits" berisi daftar habit tertaut + adherence 30 hari rata-rata (`adherence` yang ada). Kartu habit: nama goal. Mengarsipkan goal → habit tidak dihapus, tautan dilepas di UI (FK `ON DELETE RESTRICT` seperti `tasks.goal_id`; goal tidak pernah dihapus keras, hanya diarsipkan/ditandai Cancelled).

**Model data** — migrasi `20261219000000_habit_goal_link.sql`: `alter table public.habits add column if not exists goal_id uuid;` + FK komposit `(goal_id, owner_id) → goals (id, owner_id)` (`goals_id_owner_key` **ada**, migrasi `20261212030000`) dengan `if not exists` lewat pemeriksaan `pg_constraint`, `on delete restrict`; indeks parsial `(owner_id, goal_id) where goal_id is not null`. Nullable, kolom lama tidak diubah. `lib/jobs/tables.ts`: tambah `["habits","goal_id","goals"]` ke `FOREIGN_KEYS` (urutan `TABLES` sudah benar: `habits` sebelum `goals`? **Periksa:** di `TABLES` saat ini `habits` berada SEBELUM `goals`; karena restore memasukkan induk dulu, `habits.goal_id` yang menunjuk goal akan gagal FK bila habit dimasukkan lebih dulu → ubah urutan `TABLES` (`goals` sebelum `habits`) **atau** pulihkan `habits` dengan `goal_id` null lalu isi belakangan. Ini temuan nyata yang membuat Batch 8 menyentuh backup/restore; wajib dites round-trip).

**API/adapter.** `habitShape` di `lib/api/life.ts` + `goalId: uuid` opsional (null untuk melepas: gunakan `nullable` — periksa apakah `validate.ts` punya helper; bila tidak, tambahkan `nullable(check)`); `lib/adapters/supabase/habits.ts` (peta kolom), memory, http; tipe `Habit.goalId?`. Tes kontrak diperluas (`life.contract.test.ts`): tautkan, lepas, goal milik pemilik lain ditolak (FK komposit), goal terarsip.

**File UI.** `habits-view.tsx` (dialog + label), `goals-view.tsx` (chip), `lib/domain/goals.ts` fungsi kecil `habitsForGoal` + tes.

**Rollback.** `alter table public.habits drop column goal_id` **hanya bila belum dipakai** (`select count(*) from habits where goal_id is not null` = 0); bila sudah dipakai, biarkan kolom (tidak berbahaya), revert kode saja.

**Risiko.** Urutan restore (di atas); tumpang tindih dengan `goal_task_links` bawaan (tetap tak dipakai).

**Tidak bisa diverifikasi tanpa produksi.** Migrasi `alter table` pada tabel nyata berisi data pemilik (sangat kecil; aditif); RLS nyata.

**Usaha:** S (±1 hari, termasuk pembetulan urutan restore). **Migrasi produksi: YA** (`20261219000000_habit_goal_link.sql`; kecil).

---

## 3. Di luar cakupan (sengaja)

Acara agenda berulang / tab "Routines & recurring"; sinkron Google Calendar; transfer berulang; impor catatan dari Notion; tautan goal↔habit yang menggerakkan progres goal otomatis; pencarian teks penuh di database untuk Knowledge; memulihkan backup ke produksi (hanya ke proyek kosong); webhook/cron Notion.

---

## 4. Urutan yang direkomendasikan dan dependensi

1. **Batch 7 — Restore drill.** Pertama: tidak ada migrasi, melindungi semua data yang ada sebelum skema bertambah, dan membuktikan (atau menyanggah) bahwa backup layak. Ulangi drill (±1 jam) setelah Batch 2 dan 4 karena tabel bertambah.
2. **Batch 1 — Agenda.** Tanpa migrasi; modul "tidak tersambung" terakhir yang tabelnya sudah ada.
3. **Batch 8 — Goal↔habit.** Migrasi kecil; menyentuh urutan restore → paling aman dilakukan setelah drill pertama ada sebagai pembanding.
4. **Batch 3 — Review (3a).** Tanpa migrasi; lebih bermakna setelah Agenda; 3b menunggu keputusan AI.
5. **Batch 2 — Knowledge + Growth.** Migrasi terbesar (empat tabel); dikerjakan setelah drill agar tabel baru langsung terbukti masuk backup.
6. **Batch 4 — Transaksi berulang.** Paling berisiko (uang); dikerjakan setelah pola migrasi/RPC terbukti lagi di Batch 2 dan setelah pemilik memutuskan Q3–Q4.
7. **Batch 6 — CSP enforcing.** Independen; ditempatkan setelah fitur baru agar halaman baru ikut diuji di bawah CSP; masa Report-Only 7 hari bisa berjalan paralel dengan batch lain begitu S0 deploy.
8. **Batch 5 — Notion pull.** Terakhir dan **bersyarat** (Q5): hanya setelah ekspor Notion terbukti di dunia nyata.

**Dependensi.**
- B2, B4, B8 → wajib mengubah `lib/jobs/tables.ts`, tes backup/restore, dataset ekspor, lalu **drill ulang (B7)**.
- B1 → B3 (kartu Agenda di Review; B3 tetap dapat dikirim tanpa kartu itu).
- B3b (AI) → keputusan Q6 + mungkin kenaikan `AI_CONSENT_VERSION`.
- B4 → keputusan Q3, Q4; membaca penanda rekonsiliasi dari Phase 6 Batch 1.
- B6 S0 → perubahan `.github/workflows/deploy.yml` (variabel `CSP_MODE`) yang harus ditinjau pemilik; berpotensi menyentuh aturan ruleset `main` (3 CI wajib).
- B5 → ekspor Notion (Phase 4) terbukti dengan Notion asli.
- Tidak ada batch yang bergantung pada Batch 6 maupun sebaliknya.

**Batch yang butuh migrasi produksi (pemilik menempel SQL di Supabase SQL Editor SEBELUM deploy kode terkait):**
| Batch | Berkas | Isi | Bila belum diterapkan |
|---|---|---|---|
| 2 | `20261217000000_knowledge_growth.sql` | 4 tabel baru | banner "not set up yet", tulis ditolak |
| 4 | `20261218000000_recurring_transactions.sql` | 1 tabel + 2 fungsi | banner, tulis ditolak |
| 8 | `20261219000000_habit_goal_link.sql` | 1 kolom + FK + indeks | pilihan Goal di dialog habit disembunyikan; habit tetap jalan |
Batch 1, 3, 5, 6, 7: **tanpa migrasi produksi** (Batch 1: kemungkinan nol; lihat catatan grant). Ketiga berkas independen dan dapat ditempel dalam satu sesi, berurutan nama. Nama/timestamp di atas adalah usulan; dipakai sebagai "setelah `20261216000000`" dan bisa bergeser bila batch dikerjakan dalam urutan lain (timestamp harus selalu naik di atas yang terakhir diterapkan).

**Perkiraan total:** B7 2,5 + B1 2 + B8 1 + B3 4 (3a+3b) + B2 5 + B4 5 + B6 3 + B5 2,5 ≈ **25 hari kerja** (±30% karena belum ada satu pun yang diuji di produksi). Tanpa 3b dan B5: ≈ 20 hari.

---

## 5. Pertanyaan terbuka untuk pemilik (maks. 8, jawab satu baris; default = rekomendasi saya)

1. **Knowledge:** tambahkan jenis "Resource" (catatan + URL opsional) dan edit catatan, selain catatan biasa? *Default: ya.*
2. **Growth:** cakupan = skills, learning (course/buku/sertifikasi), dan lamaran kerja, ketiganya? *Default: ya, ketiganya.*
3. **Transaksi berulang:** dibuat lewat daftar "Due" + konfirmasi (Post / Skip / Post all), bukan otomatis? *Default: ya, konfirmasi manual.*
4. **Langganan dan cicilan** tetap di Bills (tombol Pay) dan Recurring hanya untuk gaji/pemasukan dan pengeluaran tetap lain? *Default: ya.*
5. **Notion → LIFLOO (status):** tunda sampai ekspor Notion terbukti dengan Notion asli dan Anda memang mengubah status di Notion? *Default: tunda, bangun terakhir.*
6. **Review:** minggu mulai Senin, angka tanpa AI dulu (narasi AI sebagai tahap terpisah yang meminta persetujuan ulang bila cakupan data bertambah)? *Default: Senin, tanpa AI dulu.*
7. **CSP:** boleh `style-src` tetap `'unsafe-inline'` (hanya skrip yang diperketat) dan enforce hanya setelah 7 hari Report-Only bersih? *Default: ya.*
8. **Restore drill:** boleh membuat proyek Supabase kedua sementara (dihapus setelah drill) dan menjalankan skrip dari salinan bersih di luar OneDrive? *Default: ya.*

---

## 6. Yang tidak saya periksa (jujur)

- Tidak membuka data produksi, dashboard Supabase/Cloudflare/Notion, atau repo `lifloo-backup`; semua "terbukti di produksi" di dokumen ini adalah kutipan dari dokumen/memori proyek, bukan pemeriksaan saya.
- Tidak menjalankan tes, `npm ci`, build, atau skrip apa pun; ukuran usaha adalah perkiraan, bukan pengukuran.
- Belum dibuka sampai baris grant: migrasi 5 untuk `agenda_items` (Batch 1), `app/layout.tsx`/`app/login/*` untuk skrip inline (Batch 6), bentuk `readNotionMap` terhadap kunci baru (Batch 5), nama kunci "last reconciled" di `app_settings` (Batch 4), ada/tidaknya helper `nullable` di `validate.ts` (Batch 8), dan tempat tepat snapshot server membangun jendela Agenda. Semuanya ditandai di bagian batch terkait sebagai langkah verifikasi pertama implementasi.
- Perilaku `next` 15 + OpenNext untuk nonce (Batch 6) berdasarkan dokumentasi/pola umum Next.js, **belum dibuktikan pada build proyek ini**.
- Kebijakan batas dua proyek Supabase Free tidak diperiksa ulang.
