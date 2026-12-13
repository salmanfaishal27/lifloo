# PHASE 8 — Security hardening & audit (LIFLOO)

Tanggal: 2026-12-14. Cakupan: header keamanan, audit kode/DB/CI/repo, daftar tindakan pemilik.
**Tidak ada rahasia yang dicetak atau disimpan di dokumen ini.** Temuan diurutkan menurut tingkat keparahan di bagian 9.

## 1. Header keamanan (DIKERJAKAN)

| Header | Nilai |
|---|---|
| Strict-Transport-Security | `max-age=31536000; includeSubDomains` (tanpa `preload`, sengaja) |
| X-Content-Type-Options | `nosniff` |
| X-Frame-Options | `DENY` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| Cross-Origin-Opener-Policy | `same-origin` |
| **Content-Security-Policy-Report-Only** | lihat di bawah (BUKAN enforcing) |

Kode: `lib/security/headers.ts` (pembangun murni, tes `lib/security/headers.test.ts`), dipasang di dua tempat:
1. `next.config.mjs` → `headers()` untuk semua rute (halaman, `/api`, aset). Statis: dihitung sekali, **nol kerja per-request** (aman untuk Error 1102).
2. `middleware.ts` → `secure()` memasang daftar statis yang sama pada respons buatan middleware (redirect 307, 401 JSON, 503).
   **Mengapa dua tempat (hasil verifikasi nyata):** di `next start` `headers()` mencakup semua respons, tetapi di build OpenNext/workerd respons yang dibuat middleware (redirect ke /login, 401 `/api`) TIDAK mendapat header dari `next.config` — terbukti dengan curl pada preview lokal sebelum perbaikan, lalu diperbaiki.

CSP (Report-Only): `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' <origin Supabase dari NEXT_PUBLIC_SUPABASE_URL> wss://<host sama>; worker-src 'self' blob:; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' <supabase> https://accounts.google.com; frame-ancestors 'none'`.
- Origin Supabase diturunkan dari env saat build (tidak ada nilai hardcoded; ditolak bila bukan https kecuali localhost). `unsafe-eval` hanya muncul saat `NODE_ENV!=production` (dev React); tes memastikan produksi tidak memuatnya.
- Login Google adalah navigasi tingkat atas (redirect), bukan fetch, sehingga hanya `form-action` yang perlu menyebut Supabase + accounts.google.com.
- `blob:`/`data:` untuk unduhan Excel/CSV (Blob) dan gambar.

**Mengapa Report-Only, bukan enforcing (jujur):** App Router Next.js menyisipkan skrip inline (bootstrap RSC). Tanpa nonce, CSP enforcing hanya bisa jalan dengan `'unsafe-inline'` pada `script-src`, yang hampir tidak memberi perlindungan XSS; dengan nonce, semua halaman harus dirender dinamis dan middleware harus membuat nonce per-request (kerja tambahan di Worker yang pernah kena Error 1102) dan itu belum dibuktikan di build OpenNext. Karena itu CSP dikirim Report-Only; `frame-ancestors` tetap ditegakkan lewat `X-Frame-Options: DENY`. Belum ada endpoint `report-uri`; pelanggaran hanya terlihat di konsol browser. Langkah lanjutan (di luar fase ini): nonce lewat middleware + uji di preview OpenNext + halaman login/overview/finance diuji di browser sungguhan, lalu ganti ke `Content-Security-Policy`.

### Hasil verifikasi
- `npm run build` ✅; `npm run build:cf` (OpenNext) ✅; `next start` + curl ✅; `opennextjs-cloudflare preview` (workerd lokal, env dummy non-rahasia) + curl ✅.
- Preview OpenNext, setelah perbaikan middleware: `/login` 200, `/overview` 307→/login, `/api/v1/accounts` 401 (`no-store, private`), `/manifest.webmanifest` 200, `/_next/...` 404: **semua** membawa ketujuh header.
- Memuat `/login` di browser pane terhadap preview: tidak ada pelanggaran CSP di konsol (hanya halaman login yang bisa diperiksa; halaman terautentikasi tidak diuji karena butuh sesi nyata).
- **TIDAK diverifikasi:** header di produksi nyata (sampai deploy), HSTS lewat domain khusus, halaman terautentikasi di bawah CSP (Report-Only: pelanggaran tidak akan memblokir, tetapi belum diamati), layanan Supabase nyata.

## 2. Auth guard

- `middleware.ts` menjaga SEMUA rute kecuali matcher mengecualikan `/_next/`, `favicon.ico`, dan berkas statis berekstensi `png|jpg|jpeg|svg|ico|webp|json|txt|webmanifest` (tidak ada data). Sesi divalidasi di server dengan `getClaims()` (verifikasi tanda tangan JWT), bukan sekadar adanya cookie. Konfigurasi salah → 503 (fail closed). Mode demo ditolak di produksi (`lib/auth/mode.ts`, tes).
- Rute publik hanya `/login`, `/auth/callback`, `/auth/signout` (`lib/auth/guard.ts`, `guard.test.ts`).
- Halaman (semua di `app/(app)/*`): activities, assets, commitments, finance, goals, growth, habits, health, insights, journal, knowledge, overview, settings (+ `/` dan `/login`) → tanpa sesi: 307 ke `/login`. Terbukti curl: `/overview` → 307.
- API: satu rute `app/api/v1/[[...path]]/route.ts` (GET/POST/PUT/PATCH/DELETE → `handleApi`). Middleware menjawab **401 JSON** `Cache-Control: no-store, private` untuk `/api/*` tanpa sesi (terbukti curl); `lib/server/api-context.ts` memeriksa ulang sesi (`getClaims`) di dalam handler (defense in depth, 401/503).
- Tulis (non-GET): `checkSameOrigin` (`lib/api/http.ts`): `Sec-Fetch-Site` harus `same-origin`, atau `Origin` sama dengan origin request; selain itu ditolak. Body: wajib `application/json` (415), batas 64 KB (413) termasuk chunked. Semua respons API `Cache-Control: no-store` (`lib/api/router.ts`, `router.test.ts`).
- **Catatan Low:** `POST /auth/signout` tidak memeriksa origin (dampak: logout paksa lintas situs, `SameSite=Lax` sudah memblokir cookie pada POST lintas situs, jadi praktis tidak dapat dieksploitasi).

## 3. Cookie sesi (DIPERBAIKI)
Bawaan `@supabase/ssr` (diperiksa di `node_modules/@supabase/ssr/dist/main/utils/constants.js`): `path=/`, `sameSite=lax`, **`httpOnly=false`**, tanpa `Secure`. Tidak ada klien browser Supabase di kode (`createBrowserClient` tidak dipakai; semua akses di server), jadi token tidak perlu terbaca JS.
Perbaikan: `lib/supabase/cookie-options.ts` (`hardenCookieOptions`) dipakai di `lib/supabase/middleware.ts` dan `lib/supabase/server.ts` → **HttpOnly, Secure (produksi), SameSite=Lax** (Lax dipertahankan agar cookie ikut kembali dari redirect OAuth). Tes unit ada. **Belum diuji dengan login Google nyata** → setelah deploy: login, refresh, logout harus tetap normal (lihat 8c). Rollback: revert commit ini.

## 4. RLS & hak akses DB
- Setiap tabel `public` mengaktifkan RLS: 19 tabel domain lewat loop di migrasi `…010400` (kebijakan `owner_id = auth.uid()`, `revoke all … from public, anon`); `owner_allowlist`, `capture_tokens`, `capture_events`, `profiles` (RLS + `revoke all`); `tasks`, `task_subtasks`, `inbox_items` (loop migrasi `20261215000000`). **Tidak ada tabel tanpa RLS.** Tes PGlite `supabase/tests/run-pglite.mjs` baris ±38-40 menegaskan `relrowsecurity` di SEMUA tabel public; ±452-459 menegaskan anon tidak bisa SELECT/INSERT satupun tabel/view; ±514-520 menegaskan satu-satunya fungsi yang dapat dieksekusi anon adalah `keepalive` + `capture_transaction`; hook hanya untuk `supabase_auth_admin`. Default privileges `anon` dicabut (`…010400`). `npm run test:db`: **506 lulus, 0 gagal**. Tes yang ada sudah mencakup ini; tidak perlu ditambah.
- View memakai `security_invoker`; hanya `authenticated`.
- Catatan: tabel `capture_*` tanpa policy dan tanpa grant (akses hanya lewat fungsi definer).

## 5. Inventaris SECURITY DEFINER (semua `set search_path = ''`)
| Fungsi | Migrasi | Akses | Catatan |
|---|---|---|---|
| `hook_before_user_created(jsonb)` | 000 | hanya `supabase_auth_admin` | allowlist email; tolak akun lain |
| `keepalive()` | 000 | anon+authenticated | hanya mengembalikan waktu server |
| `capture_transaction(...)` | 11 (`20261213000000_phone_capture`) | **anon** (kunci publishable) | dijaga token ≥32 karakter (hash SHA-256 di DB), batas 60/10 menit, nominal ≤ Rp100jt, tanggal ≤45 hari; hanya menambah 1 transaksi untuk pemilik token |

Seluruh RPC lain `security invoker` (RLS berlaku) dan semua fungsi memiliki `set search_path = ''` (grep migrasi: tidak ada fungsi tanpa itu). Risiko Medium-by-design: `capture_transaction` dapat dipanggil publik; kebocoran token = transaksi palsu bertanda "· HP" yang bisa diarsipkan; token dicabut dengan satu UPDATE (didokumentasikan di migrasi).

## 6. Rahasia di repo/riwayat
Dipindai 76 commit (semua ref): `eyJ…` (JWT) = 0 kecocokan; `sb_secret_` + ≥20 karakter = 0 (hanya placeholder/tes di dokumentasi dan kode pendeteksi); kunci privat PEM = 0; berkas `.env*`/`.dev.vars`/`.pem`/`.key`/service-account yang pernah di-commit: hanya `.env.example` dan `.dev.vars.example`. `service_role` di kode aplikasi hanya muncul di komentar/tes (tidak dipakai); `scripts/check-client-bundle.mjs` (CI) memeriksa bundel klien. `.gitignore` menutup `.env*`, `.dev.vars*`, `.wrangler`. (Pemindaian regex, bukan jaminan; lakukan rotasi bila pernah curiga.)

## 7. `npm audit --omit=dev` (6: 1 high, 5 moderate) — triase
| Paket | Tingkat | Asal | Triase |
|---|---|---|---|
| `postcss` (<8.5.x, di `next/node_modules`) | high (GHSA-6g55-p6wh-862q, -fxqj-rqcc-2cmp, -r28c-9q8g-f849: baca file lewat `sourceMappingURL`, XSS `</style>` pada stringify) | transitif lewat `next` 15.5.29 | **Tidak dapat dieksploitasi di runtime**: postcss hanya dipakai saat BUILD memproses CSS milik sendiri; produksi (Worker) tidak mengurai CSS dari pengguna. Perbaikan otomatis = `next@16` (breaking) → tunda; pantau rilis patch 15.x. |
| `terser` → `@node-minify/terser` → `@opennextjs/aws` → `@opennextjs/cloudflare` | moderate (kebocoran sourcesContent dari input sourcemap) | alat build | Alat build saja, tidak ada di runtime. `npm audit fix --force` ingin menurunkan ke 0.2.1 (mundur, merusak) → **jangan**. Tunggu rilis OpenNext. |
Tidak ada celah yang menyentuh kode runtime aplikasi dari input tak tepercaya. Tidak ada perubahan paket dilakukan (berisiko, bukan tambahan aman).

## 8. GitHub Actions
- Semua workflow (`ci.yml`, `deploy.yml`, `backup.yml`, `keepalive.yml`) memakai `permissions: contents: read` tingkat workflow (least privilege); tidak ada `pull_request_target`; rahasia hanya di job deploy/backup lewat Environment. CI memakai nilai dummy non-rahasia.
- Action pihak ketiga hanya `actions/checkout@v4` dan `actions/setup-node@v4` (milik GitHub, ditandai versi mayor, **tidak** di-pin SHA) → Low; opsional pin ke SHA commit.
- `deploy.yml` produksi memakai `environment: production` → perlindungan bergantung pada pengaturan pemilik (di bawah). Tidak ada perubahan workflow dilakukan (sudah least privilege).

## 9. Tindakan manual pemilik
**(a) GitHub** — Settings → Environments → `production` → *Required reviewers* → centang diri sendiri → Save protection rules (opsional: *Deployment branches* → Selected branches → `main`). Catatan: `backup.yml` memakai Environment `production` secara default; bila diberi reviewer, run terjadwal menunggu persetujuan (ganti lewat variabel repo `BACKUP_ENVIRONMENT`, lihat header `backup.yml`). Branch protection: Settings → Branches → *Add branch protection rule* (atau Rulesets) → pattern `main` → centang *Require a pull request before merging*, *Require status checks to pass* (pilih job CI: Lint/typecheck/unit, Database tests, OpenNext build), *Block force pushes*, *Do not allow deletions*.
**(b) Supabase** (Dashboard proyek lifloo-prod): Authentication → URL Configuration: *Site URL* = `https://lifloo.salman-3d9.workers.dev`, *Redirect URLs* hanya `https://lifloo.salman-3d9.workers.dev/auth/callback` (+ localhost bila perlu development; hapus wildcard). Authentication → Providers (atau Sign In / Providers): hanya **Google** aktif; **Email** nonaktif; matikan *Allow new users to sign up* bila ada opsi itu dan pastikan Anonymous sign-ins mati. Authentication → Hooks: *Before User Created* → fungsi `public.hook_before_user_created` **Enabled**. Pastikan tabel `owner_allowlist` hanya berisi email Anda (SQL Editor: `select count(*) from public.owner_allowlist;` — jangan bagikan isi).
**(c) Uji akun Google kedua** — 1) Buka jendela incognito, 2) buka `https://lifloo.salman-3d9.workers.dev`, 3) *Continue with Google* dengan akun Google lain yang TIDAK ada di allowlist, 4) Hasil yang diharapkan: kembali ke `/login?error=signin` dengan pesan generik; tidak ada halaman/data terbuka. 5) Coba langsung `/overview` dan `/api/v1/accounts` di jendela yang sama: redirect ke /login dan 401. 6) Di Supabase → Authentication → Users pastikan akun kedua TIDAK terbuat. 7) Terakhir login dengan akun sendiri: harus berhasil (uji juga logout dan refresh karena cookie diperketat di Phase 8).
**(d) Cloudflare**: Error 1102 = *Worker exceeded resource limits* (CPU/memori). Di paket Workers Free batas CPU ±10 ms/permintaan; paket Paid (Workers Standard, ±US$5/bulan) jauh lebih longgar (default 30 dtk CPU). Jika 1102 tetap muncul pada penggunaan wajar, upgrade ke Paid adalah mitigasi paling langsung (Workers & Pages → Plans). Perubahan Phase 8 tidak menambah kerja per-request (header statis).
**(e)** Setelah deploy: `curl -sI https://lifloo.salman-3d9.workers.dev/login` dan periksa ketujuh header; buka aplikasi dengan DevTools → Console, cari "Content Security Policy" (Report-Only) di halaman utama; bila bersih beberapa hari, jadwalkan fase enforcing (nonce).

## 10. Temuan menurut keparahan
- **Critical:** tidak ada.
- **High (menunggu pemilik):** Required reviewers pada Environment `production` belum diatur (siapa pun yang bisa push ke `main` memicu deploy produksi tanpa persetujuan) + branch protection `main` (a). Uji akun Google kedua belum dilakukan (c).
- **Medium:** (1) Tidak ada header keamanan sebelumnya → **DIPERBAIKI** (CSP masih Report-Only → sisa risiko XSS tanpa CSP enforcing). (2) Cookie sesi non-HttpOnly/tanpa Secure → **DIPERBAIKI** (perlu uji login nyata). (3) `capture_transaction` terbuka untuk anon (by design, token-gated). (4) Pengaturan dashboard Supabase tidak dapat diverifikasi dari repo (b).
- **Low:** `POST /auth/signout` tanpa cek origin; action tidak di-pin SHA; `npm audit` postcss/terser (hanya build-time); HSTS tanpa `preload` (sengaja); belum ada endpoint pelaporan CSP.
