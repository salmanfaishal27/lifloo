# LIFLOO — Panduan Deployment (Cloudflare Workers + OpenNext)

> Status: produksi sudah ter-deploy lewat GitHub Actions (`https://lifloo.salman-3d9.workers.dev`). Hanya **nama** variabel yang ditulis di sini — tidak ada nilai/rahasia.
> Dasar keputusan: `docs/DATA-ARCHITECTURE.md` §5. Produk yang dipakai: **Cloudflare Workers** (bukan Pages) lewat adapter `@opennextjs/cloudflare`.

## 1. Ringkasan

| Lingkungan | Branch | Worker | Dipicu oleh |
|---|---|---|---|
| Produksi | `main` | `lifloo` | push ke `main` (**pemilik yang menggabungkan**) |
| Staging/preview | `develop` | `lifloo-staging` | push ke `develop` |

- `wrangler.jsonc`: worker `lifloo`, `env.staging` = `lifloo-staging`, flag `nodejs_compat` + `global_fetch_strictly_public`, `observability` aktif, binding aset `ASSETS` (`.open-next/assets`), `WORKER_SELF_REFERENCE`.
- `open-next.config.ts`: konfigurasi minimal (tanpa R2/KV/D1).
- Versi: Next dipin **15.5.29** (OpenNext hanya mendukung minor Next 15 terbaru), `@opennextjs/cloudflare` ^1.21, `wrangler` ^4.
- CI: `.github/workflows/ci.yml` — 3 job: `verify` (lint, `tsc --noEmit`, `npm test`), `db-test` (`npm run test:db`, PGlite), `build` (build OpenNext + `wrangler deploy --dry-run`); tanpa rahasia.
- Deploy: `.github/workflows/deploy.yml` — memanggil `ci.yml` (job `checks`), lalu `deploy-staging` (develop) atau `deploy-production` (main) **hanya bila semua cek lulus**. Bila secrets Cloudflare kosong, job deploy **GAGAL (merah)**, bukan dilewati.

### 1.1 Alur CI → deploy

```
push ke develop/main ──► deploy.yml
                          ├─ checks (ci.yml, commit yang sama):
                          │    verify ─ db-test ─ build(+dry-run)   (paralel)
                          └─ needs: checks (SEMUA harus hijau)
                               ├─ develop → deploy-staging   (Environment `staging`,    worker lifloo-staging)
                               └─ main    → deploy-production (Environment `production`, worker lifloo)
pull_request / push branch lain ──► ci.yml langsung (tanpa deploy)
```

- Commit yang dicek = commit yang dideploy: kedua tahap berada dalam satu run dan `actions/checkout` memakai `github.sha` run itu.
- `ci.yml` sengaja **tidak** dipicu langsung oleh push ke `main`/`develop` (menghindari run ganda); untuk dua branch itu pemeriksaan hanya lewat `deploy.yml`.
- Tiap job deploy memeriksa dulu `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID` (nilai tidak pernah dicetak). Kosong → `::error::` + ringkasan "GAGAL", exit 1, **tidak ada yang terdeploy**. Alasan memilih gagal (bukan "skipped"): run hijau di tab Actions harus berarti Worker benar-benar diperbarui.
- `concurrency`: `deploy-staging` / `deploy-production` (tanpa membatalkan deploy yang sedang berjalan); `permissions: contents: read`; `timeout-minutes` di semua job; cache npm; action diacu dengan tag mayor (`actions/checkout@v4`, `actions/setup-node@v4`).
- `workflow_dispatch` (jalankan manual dari tab Actions) memakai branch yang dipilih: `develop` → staging, `main` → produksi, branch lain hanya menjalankan cek.
- Environment `staging` dan `production` dibuat otomatis oleh GitHub saat run pertama yang merujuknya, tanpa aturan perlindungan, sehingga deploy tetap berjalan seperti sebelumnya.

## 2. Langkah satu kali untuk pemilik

1. **Akun Cloudflare**: daftar di dash.cloudflare.com (paket Free cukup untuk mulai). Catat **Account ID** (Workers & Pages → panel kanan).
2. **API token (izin minimum)**: My Profile → API Tokens → Create Token → *Create Custom Token*. Izin: **Account → Workers Scripts → Edit**, dibatasi ke akun Anda saja. Jangan beri izin lain. (Bila wrangler meminta izin tambahan saat deploy pertama — mis. akses `workers.dev` subdomain — tambahkan hanya yang disebut galatnya.) Simpan token langsung ke GitHub; jangan ditempel di chat atau repo.
3. **Subdomain workers.dev**: Workers & Pages → Account details → set subdomain (sekali). URL: `https://lifloo.<subdomain>.workers.dev` dan `https://lifloo-staging.<subdomain>.workers.dev`.
4. **Secrets GitHub**: repo → Settings → Secrets and variables → Actions → *New repository secret*:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   Setelah keduanya terisi, push berikutnya ke `develop`/`main` otomatis deploy (setelah cek lulus). Secret boleh tetap di tingkat repo; bila ingin memisahkan token staging/produksi, taruh sebagai *environment secrets* dengan nama sama di Environment `staging` / `production` (yang di Environment menimpa yang di repo).
5. **Proteksi branch & Environment (diatur pemilik, tidak bisa lewat kode)**:
   - Settings → Branches: aktifkan proteksi `main` (PR + status check wajib). Nama check yang tampil untuk PR: `Lint, typecheck, unit tests`, `Database tests (PGlite)`, `OpenNext build + Cloudflare dry-run`. Produksi **hanya** dari `main`; pemilik yang menggabungkan.
   - Settings → Environments → `production` → *Required reviewers* = pemilik (persetujuan manual sebelum job `deploy-production` berjalan) dan *Deployment branches* = `main`. Untuk `staging` → *Deployment branches* = `develop`. Tanpa ini deploy produksi berjalan otomatis begitu cek lulus.
6. **Domain sendiri (opsional)**: Workers & Pages → worker `lifloo` → Settings → Domains & Routes → *Add Custom Domain* (domain harus ada di zona Cloudflare Anda). HTTPS otomatis. Daftarkan URL final ke Supabase Auth (redirect URL) dan Google OAuth pada tahap auth nyata.

## 3. Variabel lingkungan (hanya nama)

Kode membaca `APP_ENV`, `AUTH_MODE`, `DATA_MODE`, `APP_URL` dan `NEXT_PUBLIC_SUPABASE_*` (auth Google; lihat `docs/AUTH-SETUP.md`). Selama `DATA_MODE` belum diisi, data masih contoh di memori; dengan `DATA_MODE=supabase` modul **Finance + Settings** tersimpan di Supabase, modul lain tetap contoh (§3.1). Daftar di bawah; lihat `.env.example` dan `.dev.vars.example`.

| Nama | Jenis | Tempat mengisi |
|---|---|---|
| `APP_ENV`, `AUTH_MODE`, `APP_TIMEZONE` | publik | sudah di `wrangler.jsonc` → `vars` (per lingkungan) |
| `DATA_MODE` | publik, **runtime Worker** (bukan `NEXT_PUBLIC`) | GitHub *Environment variables* (`vars.DATA_MODE`) per environment; `deploy.yml` meneruskannya ke `wrangler deploy --var DATA_MODE:<nilai>`. **Diisi pemilik** (nilai: `supabase`). Lokal: `.env.local` (`memory`) |
| `APP_URL` | publik | `vars` di `wrangler.jsonc` atau dashboard |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publik, **dibutuhkan saat build** (di-inline Next) | `.env.local` lokal; di CI deploy lewat GitHub *Environment variables* (`vars.*`, bukan secrets) per environment; `deploy.yml` meneruskannya dan `scripts/check-build-env.mjs` menggagalkan deploy bila kosong/salah |
| `NOTION_TOKEN`, `NOTION_DB_KNOWLEDGE`, `NOTION_DB_GROWTH`, `NOTION_DB_TASKS_MIRROR` | **rahasia** (runtime) | `npx wrangler secret put NOTION_TOKEN` (tambah `--env staging` untuk staging) atau dashboard: Worker → Settings → Variables and Secrets |
| `SUPABASE_SECRET_KEY`, kunci Google | **jangan** di Cloudflare | hanya GitHub Actions job backup (DATA-ARCHITECTURE §4.2) |

Aturan: rahasia tidak pernah di `wrangler.jsonc`, repo, atau chat. Staging memakai proyek Supabase **uji**, bukan produksi. `.dev.vars`, `.env*` (kecuali `.example`), `.wrangler`, `.open-next` sudah di-gitignore. Setelah mengubah `wrangler.jsonc` jalankan `npm run cf-typegen`.

### 3.1 `DATA_MODE` — sumber data (variabel baru; diisi pemilik)

| Nilai | Arti |
|---|---|
| kosong (kondisi sekarang) | **Masa transisi.** Aplikasi tetap jalan seperti sebelumnya (data contoh, tidak menyimpan) dan menampilkan banner peringatan permanen *"Sample data only…"*. Deploy **tidak gagal**; `check-build-env` hanya memberi `::warning::`. |
| `supabase` | Finance + Settings (preferensi, ambang Financial Health) dibaca/ditulis lewat server ke Supabase dengan sesi pengguna dan RLS. Modul lain (Habits, Goals, Journal, Health, Growth, Knowledge, Commitments, Assets, Insights) tetap data contoh dan diberi banner. **Tugas tidak pernah di Supabase** (Notion). Butuh `AUTH_MODE=supabase`. |
| `memory` | Hanya development/tes. **Ditolak** di staging/production bila `AUTH_MODE=supabase` (runtime 503 dan deploy gagal): login nyata dengan data palsu yang tampak tersimpan. |
| nilai lain | Ditolak (runtime 503, deploy gagal). |

**Mengapa peringatan, bukan error, bila kosong:** variabel ini baru; membuat deploy produksi gagal sebelum pemilik mengisinya akan menghentikan rilis tanpa pemberitahuan. Setelah `DATA_MODE` terisi di kedua Environment dan terverifikasi, ubah dua hal dalam commit kecil: `REQUIRE_EXPLICIT_DATA_MODE = true` di `lib/data-mode.ts` (runtime menolak kosong) dan peringatan di `scripts/check-build-env.mjs` menjadi error.

**Langkah pemilik (urutan penting):**
1. Pastikan migrasi 1–10 sudah terpasang di proyek Supabase **yang sesuai** dan Anda bisa login (`docs/AUTH-SETUP.md`).
2. GitHub → Settings → Environments → pilih environment → *Environment variables* → tambah `DATA_MODE` = `supabase`. Lakukan di `staging` (jika ada) lebih dulu; produksi bila siap.
3. Jalankan ulang deploy (push ke `main`/`develop` atau *Re-run*). Tidak ada rahasia baru; tidak ada perubahan Cloudflare.
4. Buka `/finance` → **Create default categories** → ikuti `docs/SMOKE-TEST-FINANCE.md`.
5. Kembali ke data contoh bila perlu: hapus variabel `DATA_MODE` dan deploy ulang (data di database tidak dihapus).

Catatan teknis: `DATA_MODE` dibaca **saat runtime** (`process.env`), jadi tidak termasuk `NEXT_PUBLIC_*` dan tidak ada di bundel klien; nilainya dikirim ke komponen klien sebagai prop dari server. Halaman aplikasi dan `/api/v1/*` dinamis dan `Cache-Control: no-store`: data pribadi tidak masuk cache bersama. `DATA_MODE` kosong/`memory` membuat `/api/v1/*` menjawab 503.

## 4. Menjalankan lokal

- Pengembangan harian: `npm run dev` (Next biasa; `next.config.mjs` menyiapkan binding Cloudflare untuk dev).
- Preview di runtime Workers (workerd): `npm run preview` (build OpenNext + `opennextjs-cloudflare preview`, default `http://localhost:8787`). Salin `.dev.vars.example` → `.dev.vars` bila butuh variabel.
- **Windows**: OpenNext menyatakan dukungan Windows tidak dijamin. Pada verifikasi (Windows 11, Node 24, folder OneDrive) build, `wrangler deploy --dry-run`, dan preview **berhasil**. Bila gagal di mesin Anda (mis. galat symlink/path/OneDrive): pindahkan repo ke luar OneDrive, atau pakai WSL: `wsl --install`, lalu di Ubuntu `git clone`, `npm ci`, `npm run preview`. CI (Linux) tetap menjadi acuan.
- `next build` mengunduh font Inter dari Google Fonts → **butuh internet saat build** (CI punya).

## 5. Memeriksa deploy & rollback

- GitHub → tab **Actions** → run *Deploy*. Run sehat: `Checks / Lint…`, `Checks / Database tests…`, `Checks / OpenNext build…` hijau, lalu `Deploy staging (develop)` atau `Deploy production (main)` hijau. Cek merah → deploy tidak berjalan (ditandai *skipped* karena `needs`); secrets kosong → job deploy merah dengan pesan jelas.
- Jika deploy produksi merah karena cek: perbaiki di `develop`, gabungkan ulang ke `main`. Jangan memaksa deploy dari mesin lokal.
- Cloudflare → Workers & Pages → `lifloo` / `lifloo-staging` → *Deployments* dan *Observability* (log; observability sudah aktif). Cek cepat: buka URL, harus mengarah ke `/login`.
- Terminal: `npx wrangler deployments list` (tambah `--env staging`); log langsung: `npx wrangler tail`.
- **Rollback**: dashboard → Worker → *Deployments* → pilih versi sebelumnya → *Rollback*; atau `npx wrangler rollback` (tambah `--env staging`). Rollback kode saja; data Supabase tidak ikut kembali. Perbaikan permanen: revert commit di `main` (lewat PR, digabung pemilik); deploy otomatis ikut jalan setelah cek lulus. Rollback lewat dashboard bersifat sementara: push berikutnya ke `main` menimpanya lagi.
- Tes DB lokal: `npm run test:db` (PGlite, tanpa akun cloud).

## 5.1 Staging opsional, backup, dan keep-alive

- **Staging tidak ada** (belum ada proyek/worker staging). Job `deploy-staging` hanya jalan bila variabel **repo** `STAGING_ENABLED` = `true`; jika tidak, job `Staging dilewati (tidak dikonfigurasi)` menulis notice + ringkasan dan `deploy-staging` berstatus *skipped* (abu-abu), sehingga run `develop` tidak lagi merah. Jalur produksi (`main`) tidak berubah. Variabel di tingkat Environment tidak terbaca oleh syarat `if` job, jadi isi di tingkat repo.
- **Backup mingguan + keep-alive harian**: `.github/workflows/backup.yml` dan `keepalive.yml` (berjalan dari `main`). Langkah satu kali, nama secret/variabel, restore dan uji pemulihan: **`docs/BACKUP-RESTORE.md`**. Peringatan: job backup memakai Environment `production` (atau `BACKUP_ENVIRONMENT`); bila `production` memakai *Required reviewers*, run terjadwal menunggu persetujuan — gunakan Environment `backup` terpisah.

## 6. Batas paket Free dan hasil ukur

Batas (halaman resmi limits, 2026-11-25, lihat DATA-ARCHITECTURE §5.1): **CPU 10 ms/request**, 100.000 request/hari, 128 MB memori, startup 1 detik, ukuran Worker 64 MiB tidak terkompresi (dokumen OpenNext menyebut 3 MiB terkompresi untuk Free — bertentangan; yang berlaku ditentukan wrangler saat deploy sungguhan).

**Hasil ukur** (build lokal Windows, 2026-12-12, Next 15.5.29, Free-tier belum diuji di Cloudflare):

| Item | Ukuran |
|---|---|
| `worker.js` (hasil `wrangler deploy --dry-run --outdir`) | **4.957.072 B ≈ 4,73 MiB** tidak terkompresi |
| Total Upload (worker + 70 aset statis) menurut wrangler | 4.840,89 KiB, **gzip 973,39 KiB (≈0,95 MiB)** |

Angka gzip < 3 MiB → muat di batas terkompresi Free versi OpenNext **dan** jauh di bawah 64 MiB. Ukur ulang setelah menambah dependensi (Supabase, dll.): `npm run build:cf && npx wrangler deploy --dry-run --outdir .wrangler/dry-run` (CI mencatat ini di setiap run).

**Mengukur CPU (belum bisa dari sini)**: waktu CPU hanya bermakna di Cloudflare/preview ber-workerd. Langkah: deploy ke **staging**, buka tiap halaman, lalu Dashboard → Worker → Observability/Metrics → *CPU time* (p50/p99), atau `npx wrangler tail --env staging` dan lihat `cpuTime` per request. Bila sering `Exceeded CPU` (>10 ms) → pertimbangkan paket Workers berbayar (cek harga resmi). Putuskan setelah pengukuran nyata.

## Google Calendar di Overview (opsional, baca-saja)

Widget **Monthly Grid** menampilkan acara satu Google Calendar. Tanpa secret ini fitur tidak terlihat. Acara baru tetap dibuat di Google Calendar; LIFLOO tidak menulis apa pun, tidak menyimpannya di database, dan tidak mengirimnya ke MCP atau fitur AI.

1. Buka calendar.google.com di komputer, ikon gir > **Settings**, pilih kalender Anda di "Settings for my calendars".
2. Di bagian **Integrate calendar**, salin **Secret address in iCal format** (diawali `https://calendar.google.com/`). Perlakukan seperti kata sandi: siapa pun yang memegangnya bisa membaca kalender. Bila bocor, tekan **Reset** di halaman yang sama lalu ganti secretnya.
3. Buka dash.cloudflare.com > **Workers & Pages** > `lifloo` > **Settings** > **Variables and Secrets** > **Add**.
4. Pilih tipe **Secret**, bukan Text (variabel teks dari dashboard ditimpa saat deploy berikutnya). Nama: `GOOGLE_CALENDAR_ICS_URL`. Tempel alamatnya, lalu **Deploy**.

Alternatif lewat terminal (nilai diketik di prompt): `npx wrangler secret put GOOGLE_CALENDAR_ICS_URL`.

`wrangler deploy` dari workflow hanya meneruskan `--var DATA_MODE` dan tidak menghapus secret. Feed disimpan di memori paling lama 5 menit; Google sendiri bisa terlambat memperbarui feed. Batas ukuran feed 5 MB.

## Demo portofolio publik

Worker terpisah `lifloo-demo` dengan data karangan: lihat [SHOWCASE.md](SHOWCASE.md). Workflow di atas tidak men-deploy-nya.
