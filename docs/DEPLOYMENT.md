# LIFLOO — Panduan Deployment (Cloudflare Workers + OpenNext)

> Status: konfigurasi siap; **belum pernah di-deploy** (akun Cloudflare dibuat pemilik). Hanya **nama** variabel yang ditulis di sini — tidak ada nilai/rahasia.
> Dasar keputusan: `docs/DATA-ARCHITECTURE.md` §5. Produk yang dipakai: **Cloudflare Workers** (bukan Pages) lewat adapter `@opennextjs/cloudflare`.

## 1. Ringkasan

| Lingkungan | Branch | Worker | Dipicu oleh |
|---|---|---|---|
| Produksi | `main` | `lifloo` | push ke `main` (**pemilik yang menggabungkan**) |
| Staging/preview | `develop` | `lifloo-staging` | push ke `develop` |

- `wrangler.jsonc`: worker `lifloo`, `env.staging` = `lifloo-staging`, flag `nodejs_compat` + `global_fetch_strictly_public`, `observability` aktif, binding aset `ASSETS` (`.open-next/assets`), `WORKER_SELF_REFERENCE`.
- `open-next.config.ts`: konfigurasi minimal (tanpa R2/KV/D1).
- Versi: Next dipin **15.5.29** (OpenNext hanya mendukung minor Next 15 terbaru), `@opennextjs/cloudflare` ^1.21, `wrangler` ^4.
- CI: `.github/workflows/ci.yml` (lint, tsc, test, build OpenNext, ukur bundel; tanpa rahasia). Deploy: `.github/workflows/deploy.yml` — **dilewati (tetap hijau)** bila secrets belum diisi.

## 2. Langkah satu kali untuk pemilik

1. **Akun Cloudflare**: daftar di dash.cloudflare.com (paket Free cukup untuk mulai). Catat **Account ID** (Workers & Pages → panel kanan).
2. **API token (izin minimum)**: My Profile → API Tokens → Create Token → *Create Custom Token*. Izin: **Account → Workers Scripts → Edit**, dibatasi ke akun Anda saja. Jangan beri izin lain. (Bila wrangler meminta izin tambahan saat deploy pertama — mis. akses `workers.dev` subdomain — tambahkan hanya yang disebut galatnya.) Simpan token langsung ke GitHub; jangan ditempel di chat atau repo.
3. **Subdomain workers.dev**: Workers & Pages → Account details → set subdomain (sekali). URL: `https://lifloo.<subdomain>.workers.dev` dan `https://lifloo-staging.<subdomain>.workers.dev`.
4. **Secrets GitHub**: repo → Settings → Secrets and variables → Actions → *New repository secret*:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   Setelah keduanya terisi, push berikutnya ke `develop`/`main` otomatis deploy. (Opsional: buat *Environment* `production` di GitHub dengan *required reviewers* bila ingin persetujuan tambahan.)
5. **Proteksi branch**: aktifkan proteksi `main` (PR + CI hijau). Produksi **hanya** dari `main`; pemilik yang menggabungkan.
6. **Domain sendiri (opsional)**: Workers & Pages → worker `lifloo` → Settings → Domains & Routes → *Add Custom Domain* (domain harus ada di zona Cloudflare Anda). HTTPS otomatis. Daftarkan URL final ke Supabase Auth (redirect URL) dan Google OAuth pada tahap auth nyata.

## 3. Variabel lingkungan (hanya nama)

Saat ini kode **belum** membaca variabel apa pun (login masih simulasi, data contoh di memori). Daftar di bawah untuk tahap Supabase; lihat `.env.example` dan `.dev.vars.example`.

| Nama | Jenis | Tempat mengisi |
|---|---|---|
| `APP_ENV`, `APP_TIMEZONE` | publik | sudah di `wrangler.jsonc` → `vars` (per lingkungan) |
| `APP_URL` | publik | `vars` di `wrangler.jsonc` atau dashboard |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publik, **dibutuhkan saat build** (di-inline Next) | `.env.local` lokal; di CI deploy lewat GitHub *Variables* (bukan secrets) — tambahkan ke langkah `env` workflow saat tahap ini dimulai |
| `NOTION_TOKEN`, `NOTION_DB_KNOWLEDGE`, `NOTION_DB_GROWTH`, `NOTION_DB_TASKS_MIRROR` | **rahasia** (runtime) | `npx wrangler secret put NOTION_TOKEN` (tambah `--env staging` untuk staging) atau dashboard: Worker → Settings → Variables and Secrets |
| `SUPABASE_SECRET_KEY`, kunci Google | **jangan** di Cloudflare | hanya GitHub Actions job backup (DATA-ARCHITECTURE §4.2) |

Aturan: rahasia tidak pernah di `wrangler.jsonc`, repo, atau chat. Staging memakai proyek Supabase **uji**, bukan produksi. `.dev.vars`, `.env*` (kecuali `.example`), `.wrangler`, `.open-next` sudah di-gitignore. Setelah mengubah `wrangler.jsonc` jalankan `npm run cf-typegen`.

## 4. Menjalankan lokal

- Pengembangan harian: `npm run dev` (Next biasa; `next.config.mjs` menyiapkan binding Cloudflare untuk dev).
- Preview di runtime Workers (workerd): `npm run preview` (build OpenNext + `opennextjs-cloudflare preview`, default `http://localhost:8787`). Salin `.dev.vars.example` → `.dev.vars` bila butuh variabel.
- **Windows**: OpenNext menyatakan dukungan Windows tidak dijamin. Pada verifikasi (Windows 11, Node 24, folder OneDrive) build, `wrangler deploy --dry-run`, dan preview **berhasil**. Bila gagal di mesin Anda (mis. galat symlink/path/OneDrive): pindahkan repo ke luar OneDrive, atau pakai WSL: `wsl --install`, lalu di Ubuntu `git clone`, `npm ci`, `npm run preview`. CI (Linux) tetap menjadi acuan.
- `next build` mengunduh font Inter dari Google Fonts → **butuh internet saat build** (CI punya).

## 5. Memeriksa deploy & rollback

- GitHub → tab **Actions** → run *Deploy*; ringkasan menyatakan bila dilewati karena secrets kosong.
- Cloudflare → Workers & Pages → `lifloo` / `lifloo-staging` → *Deployments* dan *Observability* (log; observability sudah aktif). Cek cepat: buka URL, harus mengarah ke `/login`.
- Terminal: `npx wrangler deployments list` (tambah `--env staging`); log langsung: `npx wrangler tail`.
- **Rollback**: dashboard → Worker → *Deployments* → pilih versi sebelumnya → *Rollback*; atau `npx wrangler rollback` (tambah `--env staging`). Rollback kode saja; data Supabase tidak ikut kembali. Perbaikan permanen: revert commit di `main` (lewat PR, digabung pemilik).

## 6. Batas paket Free dan hasil ukur

Batas (halaman resmi limits, 2026-11-25, lihat DATA-ARCHITECTURE §5.1): **CPU 10 ms/request**, 100.000 request/hari, 128 MB memori, startup 1 detik, ukuran Worker 64 MiB tidak terkompresi (dokumen OpenNext menyebut 3 MiB terkompresi untuk Free — bertentangan; yang berlaku ditentukan wrangler saat deploy sungguhan).

**Hasil ukur** (build lokal Windows, 2026-12-12, Next 15.5.29, Free-tier belum diuji di Cloudflare):

| Item | Ukuran |
|---|---|
| `worker.js` (hasil `wrangler deploy --dry-run --outdir`) | **4.957.072 B ≈ 4,73 MiB** tidak terkompresi |
| Total Upload (worker + 70 aset statis) menurut wrangler | 4.840,89 KiB, **gzip 973,39 KiB (≈0,95 MiB)** |

Angka gzip < 3 MiB → muat di batas terkompresi Free versi OpenNext **dan** jauh di bawah 64 MiB. Ukur ulang setelah menambah dependensi (Supabase, dll.): `npm run build:cf && npx wrangler deploy --dry-run --outdir .wrangler/dry-run` (CI mencatat ini di setiap run).

**Mengukur CPU (belum bisa dari sini)**: waktu CPU hanya bermakna di Cloudflare/preview ber-workerd. Langkah: deploy ke **staging**, buka tiap halaman, lalu Dashboard → Worker → Observability/Metrics → *CPU time* (p50/p99), atau `npx wrangler tail --env staging` dan lihat `cpuTime` per request. Bila sering `Exceeded CPU` (>10 ms) → pertimbangkan paket Workers berbayar (cek harga resmi). Putuskan setelah pengukuran nyata.
