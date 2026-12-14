# LIFLOO — Backup, Restore, dan Keep-alive

> Hanya **nama** variabel/secret yang ditulis di sini; tidak ada nilai. Dasar keputusan: `docs/DATA-ARCHITECTURE.md` §8 (v2.1), `docs/AUDIT-BACKEND.md` (DOC-002).
> Kode: `lib/jobs/backup/**` (job), `lib/jobs/restore/**` + `scripts/restore/cli.ts` (restore), `.github/workflows/backup.yml` dan `keepalive.yml`.

## 1. Ringkasan

| | Keputusan |
|---|---|
| Mengapa | Supabase **Free tidak punya backup otomatis/PITR**. Backup ke Drive adalah **satu-satunya** cadangan. |
| Frekuensi | **Mingguan** — Minggu 20:00 UTC (= Senin 03:00 WIB) + tombol manual. |
| Tujuan | Folder Google Drive "LIFLOO Backup" milik pemilik, ditulis lewat **service account** Google. |
| Retensi | **12 backup mingguan terbaru + 12 backup bulanan** (backup tertua tiap bulan kalender WIB). Konfigurabel (§4). |
| Keep-alive | Job **harian** terpisah (`keepalive.yml`), karena Free di-pause setelah ~7 hari tanpa aktivitas dan backup mingguan berjarak tepat 7 hari. |
| Berjalan di | GitHub Actions (Node), bukan di Worker Cloudflare. |
| Rahasia | `SUPABASE_SECRET_KEY` dan `GOOGLE_SERVICE_ACCOUNT_JSON` **hanya** sebagai *GitHub secret* (Environment). Tidak ada di Cloudflare, repo, atau chat. |

### 1.1 Isi satu backup (3 berkas, nama `lifloo-backup-YYYYMMDD-HHMMSS-<jenis>`, waktu UTC)

1. **`….json.gz`** — berkas pemulihan (otoritatif): satu JSON terkompresi gzip berisi `manifest` + satu array JSON **per tabel** (18 tabel data: `accounts` … `app_settings`, termasuk baris terarsip). Kolom turunan (`journal_entries.search`) dibuang karena dibangkitkan database.
2. **`….manifest.json`** — manifest pendamping (bisa dibaca tanpa membuka bundel): versi skema (nama migrasi terakhir di repo saat backup), waktu, `owner_ids`, **jumlah baris + SHA-256 per tabel**, **saldo per akun**, total pemasukan/pengeluaran per bulan, identitas bundel (ukuran + SHA-256 berkas), dan penanda `notion.included=false`.
3. **`….csv.zip`** (opsional, default aktif) — satu CSV per tabel untuk dibuka di Sheets/Excel. **Bukan** berkas pemulihan. Format: UTF-8 dengan BOM, koma, akhir baris CRLF, baris pertama = nama kolom (alfabet), kutip RFC 4180; kosong = null; array/objek = teks JSON; tanggal/waktu ISO apa adanya; rupiah bilangan bulat; teks yang diawali `=`, `+`, `@` (atau `-` bukan angka) diberi awalan `'` agar tidak dibaca sebagai rumus. Impor: Sheets → File → Import → Upload (pisahkan dengan koma).

`kind` pada nama/`backup_runs`: `weekly` (jadwal), `manual` (dijalankan tangan), `monthly` (backup **pertama** di bulan kalender WIB — itulah yang dipertahankan sebagai backup bulanan).

Yang **tidak** termasuk: tabel `backup_runs` (log), `owner_allowlist` (email pemilik; diisi lewat SQL saat menyiapkan proyek), data skema `auth` (akun login Google dibuat ulang saat pemilik login), **tugas/proyek/inbox Notion** (lihat §8).

### 1.2 Alur satu run

1. Baca 18 tabel via PostgREST dengan kunci secret, **1000 baris per halaman** (keyset menurut `id`), tabel anak dulu lalu induk; cek integritas (FK, pasangan transfer) dan **baca ulang** (maks 3×) bila tidak konsisten karena ada tulisan di tengah baca.
2. Bangun manifest + bundel + CSV (satu `owner_id` saja; lebih dari satu → berhenti).
3. Unggah, lalu **unduh ulang** dan bandingkan ukuran + SHA-256; bundel hasil unduh juga dibuka dan dicocokkan dengan manifest-nya. Gagal → berkas parsial dibuang, `backup_runs` dicatat `failed`, job **merah**.
4. Retensi (hanya setelah unggahan terverifikasi): hanya berkas bernama `lifloo-backup-YYYYMMDD-HHMMSS-(weekly|monthly|manual).(json.gz|manifest.json|csv.zip)` yang dapat disentuh; berkas lain di folder tidak pernah. Penghapusan = **pindah ke Sampah Drive** (pulih ~30 hari). Pengaman: bila satu run akan membuang lebih dari `BACKUP_MAX_DELETES` (default 10) backup, retensi dilewati dan dilaporkan.
5. Satu baris `backup_runs` (jenis, status, jumlah baris per tabel, versi skema, checksum bundel, id file Drive). Kunci `_bytes` di `row_counts` = ukuran bundel (bukan nama tabel). Tanpa data pribadi: hanya angka dan id teknis; pesan galat disaring dari rahasia dan dipotong 500 karakter.

## 2. Langkah SATU KALI untuk pemilik

Sampai langkah ini selesai, run backup berakhir dengan peringatan kuning **"BACKUP TIDAK BERJALAN"** (bukan sukses).

1. **Google Cloud**: console.cloud.google.com → buat proyek (mis. `lifloo-backup`) → *APIs & Services* → *Enable APIs* → aktifkan **Google Drive API**.
2. **Service account**: IAM & Admin → Service Accounts → Create (nama `lifloo-backup`, tanpa peran proyek). Tab *Keys* → *Add key* → JSON → berkas terunduh. Catat alamat email service account (`…@…iam.gserviceaccount.com`).
3. **Folder Drive**: di Drive Anda buat folder **"LIFLOO Backup"** → *Share* → tambahkan email service account sebagai **Editor** (tanpa tautan publik). ID folder = bagian URL setelah `/folders/`.
4. **GitHub secrets** (repo → Settings → Environments → `production` → *Environment secrets*): 
   - `GOOGLE_SERVICE_ACCOUNT_JSON` — **tempel seluruh isi** berkas JSON langsung ke kolom secret, lalu **hapus berkas JSON dari komputer**.
   - `SUPABASE_SECRET_KEY` — kunci **secret** (`sb_secret_…`) proyek `lifloo-prod`: Supabase → Project Settings → API Keys. Kunci ini melewati RLS; jangan ditaruh di tempat lain.
5. **GitHub variables** (Environment `production` atau repo): `DRIVE_FOLDER_ID`, `BACKUP_ENABLED` = `true`. URL proyek memakai `NEXT_PUBLIC_SUPABASE_URL` yang sudah ada (atau variabel `SUPABASE_URL`).
6. **Environment & persetujuan**: job memakai Environment `production` (tempat secret). Bila `production` punya *Required reviewers* (disarankan `docs/DEPLOYMENT.md`), **run terjadwal akan menunggu persetujuan Anda** dan backup tidak berjalan sendiri. Solusi: buat Environment terpisah mis. `backup` (tanpa reviewer), pindahkan kedua secret + variabel ke sana, dan isi variabel **repo** `BACKUP_ENVIRONMENT` = `backup`. Bila Environment dibatasi ke branch `main`, jalankan manual dari `main`.
7. **Keep-alive**: isi variabel **repo** (bukan Environment) `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (nilai publik yang sama dengan yang dipakai deploy). Tanpa ini keep-alive memberi peringatan kuning dan **tidak berjalan**.
8. **Workflow harus ada di `main`**: GitHub hanya menjalankan jadwal (`schedule`) dan menampilkan tombol *Run workflow* dari branch default. Gabungkan `develop` → `main` (oleh pemilik) agar `backup.yml` dan `keepalive.yml` aktif.
9. **Uji pertama**: tab Actions → *Backup* → *Run workflow* → centang **dry-run** (hanya butuh Supabase; memastikan pembacaan bekerja) → lalu jalankan tanpa dry-run.
10. **Periksa hasil**: lihat §5.

Opsional (variabel): `BACKUP_KEEP_WEEKLY` (default 12), `BACKUP_KEEP_MONTHLY` (default 12), `BACKUP_INCLUDE_CSV` (`true`/`false`), `BACKUP_MAX_DELETES` (10), `BACKUP_STRICT` (`true` = konfigurasi tidak lengkap membuat run **merah**), `BACKUP_OWNER_ID` (hanya bila database kosong).

## 3. Mengapa "tidak dikonfigurasi" = peringatan kuning, bukan merah/hijau-biasa

- Merah tiap minggu sebelum pemilik sempat membuat service account hanya menjadi noise (dan email gagal yang akhirnya diabaikan). Hijau polos justru menyesatkan.
- Jalan tengah: run **selesai** tetapi dengan anotasi `::warning::` **"BACKUP TIDAK BERJALAN"** yang menyebut variabel yang kurang, plus Job Summary berisi hal yang sama. Run sukses sungguhan selalu memuat ringkasan **"Backup LIFLOO BERHASIL"**.
- Gagal saat sudah dikonfigurasi (Drive menolak, verifikasi gagal, database tak terbaca) → **merah** dan GitHub mengirim email.
- Ingin keras sejak awal? Isi `BACKUP_STRICT=true`.
- Pagar kedua: UI diharapkan memperingatkan bila `backup_runs` sukses terakhir > 8 hari.

## 4. Retensi

Aturan: simpan `BACKUP_KEEP_WEEKLY` backup terbaru (apa pun jenisnya) **ditambah** untuk `BACKUP_KEEP_MONTHLY` bulan WIB terbaru, backup **tertua** di bulan itu. Dengan default (12 + 12) ± 24 backup × 3 berkas, masing-masing puluhan KB untuk satu pengguna. Satu backup dihapus sebagai satu kesatuan. Tahunan tidak dibuat (bisa ditambah nanti).

## 5. Memeriksa hasil (tab Actions)

Run sehat:
- Job **Backup ke Google Drive** hijau; di *Summary* tertulis **"Backup LIFLOO BERHASIL"** (jenis, total baris, ukuran, SHA-256, retensi, tabel baris-per-tabel).
- Log memuat "Unggahan terverifikasi" dan "Retensi: simpan N backup, buang M; K berkas lain di folder tidak disentuh".
- Drive: tiga berkas baru di folder. Supabase → Table editor → `backup_runs`: baris `status=ok` terbaru.

Run belum dikonfigurasi: anotasi kuning **BACKUP TIDAK BERJALAN** + Summary; tidak ada checkout/instalasi.

Keep-alive sehat: *Summary* "Keep-alive OK — waktu server …". Merah = kunci/URL salah, migrasi 1 belum diterapkan, atau **proyek sudah di-pause** (Dashboard → Resume project).

## 6. Prosedur restore / restore drill (backup `.age` dari repo privat)

**Prinsip:** pulihkan ke proyek Supabase **kosong/sementara**, jangan pernah ke produksi. Skrip menolak database yang tidak kosong, **tidak pernah menghapus**, dan defaultnya **dry-run**. Status: jalur ini sudah dites dengan data sintetis (PGlite), tetapi **belum pernah dijalankan terhadap backup nyata/Supabase nyata** — "pemulihan terbukti" baru boleh diklaim setelah drill di bawah dijalankan dan hasilnya dicatat.

**Alat:** `npm run restore:age` (`scripts/restore-from-age.ts` → `lib/jobs/restore/age-restore.ts`): mendekripsi `.age` di memori (tanpa menulis plaintext ke disk) dengan kunci privat Anda, lalu memakai `restore()` yang sama dengan `npm run restore` (validasi manifest + SHA-256 per tabel, upsert/insert urut FK, verifikasi saldo & arus kas). Yang dicetak hanya jumlah baris, tidak pernah isi baris atau kunci.
Pengaman: `SUPABASE_URL` wajib diset; ditolak bila sama dengan produksi (ref `tgwjtcjfthlzlssntaki`, `PROD_REF`, atau host `NEXT_PUBLIC_SUPABASE_URL` di lingkungan yang sama); `--apply` wajib disertai `--confirm-project <ref-tujuan>`.

**Urutan tabel** (sumber kebenaran: `lib/jobs/tables.ts`, induk dulu): `accounts → categories → bills → debts → savings_goals → transactions → budgets → habits → habit_checkins → goals → milestones → goal_logs → goal_task_links → tasks → task_subtasks → inbox_items → journal_entries → assets → health_logs → agenda_items → app_settings → profiles` (22 tabel). Bila daftar itu berubah, urutan di sini ikut diperbarui.

### Prosedur drill (pemilik, ±1 jam)
1. Salinan **bersih** repo di luar OneDrive (`git clone` + `npm ci`). Unduh satu berkas `.age` dari repo privat `lifloo-backup` ke folder di luar OneDrive (mis. `%LOCALAPPDATA%\Temp\lifloo-drill`). Siapkan berkas kunci privat age Anda di luar OneDrive.
2. Supabase → **New project** `lifloo-drill` (proyek kedua sementara). Catat ref dan URL.
3. Terapkan **semua** `supabase/migrations/*.sql` **berurutan nama** di SQL Editor proyek drill (satu per satu). Semua migrasi idempoten.
4. Authentication → Users → **Add user** (email + kata sandi sementara, auto-confirm). Salin UUID-nya (`<id-baru>`). `<id-lama>` = nilai `owner_ids` di manifest (lihat keluaran `node scripts/verify-backup.mjs <berkas.age> --identity <kunci>`).
5. Di PowerShell (kunci secret diketik **sendiri** oleh Anda; jangan tempel ke chat/berkas):
   ```powershell
   $env:SUPABASE_URL = "https://<ref-drill>.supabase.co"
   $env:SUPABASE_SECRET_KEY = Read-Host "Secret key proyek DRILL"
   ```
6. **Dry-run** (default; hanya membaca, memeriksa berkas, skema, owner, DB kosong; mencetak jumlah baris bundel vs manifest):
   ```powershell
   npm run restore:age -- C:\path\lifloo-2026-12-13.age --identity C:\path\lifloo-backup.agekey --map-owner <id-lama>=<id-baru>
   ```
7. **Apply** (hanya setelah dry-run LULUS):
   ```powershell
   npm run restore:age -- C:\path\lifloo-2026-12-13.age --identity C:\path\lifloo-backup.agekey --map-owner <id-lama>=<id-baru> --apply --confirm-project <ref-drill>
   ```
8. **Bandingkan jumlah:** tabel keluaran memuat kolom Bundel, Manifest, Target; semua baris harus "ya" dan akhirnya `HASIL: LULUS (apply)`. Total baris harus sama dengan angka `verify-backup` (mis. 4.560 pada backup 2026-12-13; bertambah seiring waktu). Catat tanggal, nama berkas, jumlah, durasi.
9. **Hapus proyek drill** (Settings → General → Delete project), hapus berkas `.age`, berkas kunci salinan, dan variabel lingkungan (`Remove-Item Env:SUPABASE_SECRET_KEY`).

### Lewat jalur lama (`.json.gz`, mis. dari dekripsi manual)
`npm run restore -- <bundel.json.gz> [--manifest <x.manifest.json>] [--map-owner LAMA=BARU]` (dry-run) lalu tambahkan `--apply --confirm-project <ref>`. Semantik sama; hanya masukan yang berbeda.

### Verifikasi otomatis pasca-pulih
Jumlah baris tiap tabel = manifest; **saldo setiap akun dihitung ulang oleh database** (`v_account_balances`) = manifest; total pemasukan/pengeluaran per bulan (`v_monthly_cashflow`) = manifest. Ada yang GAGAL → jangan pakai proyek itu; hapus/buat ulang lalu ulangi.

Catatan teknis restore:
- Lewat REST tidak ada transaksi lintas-tabel. Bila berhenti di tengah, database tidak kosong lagi → **buat ulang/kosongkan proyek tujuan** lalu ulangi. `--allow-non-empty` hanya melewati pemeriksaan kosong (tetap tidak menghapus; id bentrok membuat penyisipan gagal, jadi bukan upsert yang menimpa).
- Akun/kategori **terarsip** yang masih dirujuk transaksi dimasukkan dulu sebagai aktif lalu dikembalikan ke terarsip + nama asli di akhir (`updated_at` baris itu = waktu restore).
- `owner_allowlist` dan `backup_runs` tidak dipulihkan (lihat `tables.ts`).
- Memulihkan ke produksi yang sebenarnya (bencana) adalah keputusan terpisah dan bukan bagian drill ini; ulangi prosedur terhadap proyek baru lalu arahkan aplikasi ke sana (`NEXT_PUBLIC_SUPABASE_URL`/kunci publishable, deploy ulang).

## 7. Uji pemulihan berkala (checklist, tiap kuartal)

- [ ] Ambil backup mingguan terbaru dari Drive (bukan dari mesin; pastikan unggahan benar-benar ada).
- [ ] Buat/kosongkan proyek Supabase **uji** (bukan produksi), terapkan migrasi, login sekali.
- [ ] Dry-run lulus, lalu `--apply` lulus (semua baris `OK`).
- [ ] Buka aplikasi menunjuk proyek uji: saldo akun dan transaksi bulan ini cocok dengan produksi (selisih hanya data setelah backup).
- [ ] Catat tanggal uji + hasil (boleh baris `backup_runs` jenis `restore_test` secara manual) dan hapus proyek/berkas uji.
- [ ] Cek tab Actions: tidak ada run Backup/Keep-alive merah dalam 3 bulan; folder Drive berisi ≈ 24 backup.
- [ ] Rotasi: kunci service account dan kunci secret Supabase diganti bila pernah bocor/tiap tahun (perbarui secret GitHub).

Lokal tanpa akun cloud: `npm run backup:demo -- --restore` menjalankan backup (dry-run) → kosongkan → restore → verifikasi terhadap PGlite; `npm test` memuat uji yang sama.

## 7b. Mode OAuth (wajib untuk Google Drive pribadi/Gmail)

Service account **tidak punya kuota** di My Drive, sehingga unggahan gagal `storageQuotaExceeded` (kecuali ke Shared Drive di Google Workspace). Untuk akun Gmail biasa pakai OAuth: job mengunggah atas nama akun Anda dengan scope sempit `drive.file` (hanya berkas yang dibuat job ini).

Secret GitHub (Environment `production`, bagian **secrets**): `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`. Jika ketiganya ada, job memakai mode ini dan `DRIVE_FOLDER_ID` tidak diperlukan: folder **"LIFLOO Backup"** dicari/dibuat otomatis di root My Drive (boleh Anda pindahkan; aplikasi tetap menemukannya lewat ID). Layar persetujuan OAuth harus berstatus **In production** agar refresh token tidak kedaluwarsa 7 hari.

## 8. RPO / RTO jujur dan batasan

- **RPO ≤ 7 hari** (kenyataan: sampai 7 hari + jeda antrean GitHub). Transaksi/check-in/jurnal sejak backup terakhir **hilang** bila Supabase rusak/terhapus. Mitigasi: *Run workflow* manual setelah input banyak; Supabase Pro (backup harian) bila tak dapat diterima.
- **RTO**: tidak terukur otomatis. Perkiraan wajar bila semua siap: ±1–3 jam (siapkan proyek + migrasi + login, unduh, dry-run, apply). Belum pernah diuji pada proyek nyata — **uji pertama adalah tugas pemilik** (§7).
- **Notion belum dicadangkan**: adapter Notion belum ada (tugas/proyek/inbox/Knowledge/Growth). Titik ekstensi: `Manifest.notion` (`included:false`) dan kolom `backup_runs.notion_task_count`; modul ekspor Notion nanti ditambahkan di `lib/jobs/backup/` dan dipanggil dari `runBackup`, serta restore perlu memetakan ID halaman lama → baru dan memperbarui `goal_task_links.notion_page_id` (`DATA-ARCHITECTURE.md` §8.4). Sampai itu ada, `goal_task_links` yang dipulihkan menunjuk halaman Notion yang masih ada (selama Notion tidak hilang).
- **Kuota service account (belum terbukti)**: file yang dibuat service account dihitung ke kuota service account dan di Drive pribadi dapat gagal dengan `storageQuotaExceeded`. Job mendeteksinya dan menyarankan solusi, tetapi hanya run pertama yang membuktikan. Cadangan: pakai **Shared Drive** (folder di drive bersama; tambahkan service account sebagai anggota) atau ganti ke OAuth pemilik (token pembaruan sebagai secret) — perubahan terbatas di `lib/jobs/backup/drive.ts`. Scope yang dipakai `drive.file`: service account hanya dapat melihat berkas yang ia buat sendiri, sehingga retensi secara struktural tidak dapat menyentuh berkas lain pemilik.
- Berkas backup berisi seluruh data pribadi dalam teks biasa (JSON/CSV). Folder privat, tanpa tautan publik, 2FA akun Google. Enkripsi berkas belum ada (keputusan terbuka §11 arsitektur).
- GitHub dapat menonaktifkan workflow terjadwal pada repo **publik** tanpa aktivitas ±60 hari (belum diverifikasi di sini); cek tab Actions bila lama tak ada commit.
- Pembacaan antar tabel bukan snapshot tunggal; dimitigasi urutan baca + cek integritas + baca ulang, bukan dijamin transaksi.
- Rahasia: kunci secret Supabase dan JSON service account **hanya** di GitHub secret. Restore lokal memakai kunci via variabel lingkungan sesi, tidak disimpan.
