# LIFLOO — Setup Autentikasi (Google, satu pemilik)

> Status: kode siap (PHASE 5); **belum teruji dengan Supabase/Google sungguhan** — semua langkah "uji" di bawah harus dijalankan di proyek `lifloo-staging` lebih dulu. Tidak ada rahasia dan tidak ada email pemilik di repo; Anda mengisinya sendiri di dashboard.

## 1. Rancangan singkat

- Login: tombol **Continue with Google** → server action `signInWithOAuth` (PKCE; *code verifier* disimpan di cookie) → Google → Supabase → `/auth/callback` (tukar kode → sesi di cookie) → `next` (hanya path internal; open redirect ditolak).
- `middleware.ts` memproteksi **semua** rute kecuali `/login`, `/auth/callback`, `/auth/signout`. Setiap request menyegarkan token dan memvalidasi sesi di server dengan `getClaims()` (tanda tangan JWT diperiksa), bukan sekadar membaca cookie. Tanpa sesi → `/login` (`?reason=expired` bila ada cookie sesi yang sudah tidak valid, `?next=` menyimpan tujuan).
- Satu email pemilik: tabel `owner_allowlist` + hook `hook_before_user_created` (migrasi sudah ada). Akun Google lain ditolak saat pembuatan user dan **callback** mengarahkan ke `/login?error=signin` dengan pesan generik yang sama untuk semua kegagalan (tidak membocorkan apakah suatu email terdaftar).
- Sign-out: `POST /auth/signout` (menghapus sesi lokal + semua cookie `sb-*` + cookie demo). Hanya POST.
- Data diakses lewat **server** (komponen/aksi server, route handler) memakai klien Supabase berbasis sesi (`lib/supabase/server.ts`, kunci *publishable*) sehingga RLS tetap berlaku. Browser tidak memegang klien Supabase; tidak ada kunci secret/service_role di kode aplikasi (dicek otomatis: `npm run check:bundle`).
- Mode: `AUTH_MODE=supabase` (default) atau `demo`. `demo` **hanya** bila `APP_ENV=development`. Di luar development, `AUTH_MODE=demo` atau nilai tak dikenal → aplikasi menjawab **503** untuk semua rute (fail closed) dan cookie `lifloo_demo_session` tidak pernah diterima. Di mode supabase cookie demo diabaikan.

## 2. Verifikasi runtime (dikerjakan dalam sesi ini)

| Hal | Hasil |
|---|---|
| `@supabase/supabase-js` 2.120 & `@supabase/ssr` 0.12.7 di Next 15.5 + OpenNext 1.21 | `npm run build:cf` **lulus**; `wrangler deploy --dry-run` lulus. Hanya API Web (fetch/crypto); tidak ada API Node khusus di jalur middleware. Dokumentasi resmi Supabase tidak menyebut Workers secara eksplisit; pernyataan "supabase-js memakai fetch" berasal dari sumber non-resmi; **bukti kami adalah eksekusi nyata** berikut. |
| Runtime Workers lokal (`opennextjs-cloudflare preview`, workerd, variabel DUMMY) | `/overview`, `/finance` tanpa sesi → 307 `/login` (+`?next=`); `/login` 200 dengan tombol Google; `/auth/callback` tanpa/dengan kode palsu → `/login?error=signin` (tanpa open redirect); cookie demo di mode supabase → ditolak; cookie `sb-*` sampah → `/login?reason=expired`; `POST /auth/signout` menghapus cookie; mulai login Google menghasilkan 303 ke `…/auth/v1/authorize?provider=google&code_challenge…&code_challenge_method=s256` + cookie code-verifier; `AUTH_MODE=demo` dengan `APP_ENV=production` → 503 untuk semua rute. |
| `next dev` dengan `APP_ENV=development` + `AUTH_MODE=demo` | login demo tampil; cookie demo diterima. |
| **Belum teruji (perlu staging)** | Penukaran kode Google sungguhan; penolakan hook untuk email lain; refresh token nyata; perilaku toggle *Allow new users to sign up* untuk OAuth; middleware Node (non-edge) di OpenNext pada deploy nyata; `redirectTo` terhadap daftar URL yang diizinkan. |

## 3. Langkah satu kali untuk pemilik (urutan penting)

Kerjakan di **`lifloo-staging` dulu**, ulangi untuk `lifloo-prod` hanya setelah staging lulus dan Anda menyetujui migrasi ke produksi.

1. **Migrasi** (belum ada yang diterapkan): terapkan 10 migrasi sesuai `supabase/README.md`.
2. **Allowlist** (SQL Editor, ganti placeholder; jangan tempel email asli ke repo/chat):
   ```sql
   insert into public.owner_allowlist (email) values (lower('EMAIL_PEMILIK_DI_SINI'));
   ```
3. **Hook**: Dashboard → Authentication → Hooks → *Before User Created* → Postgres function → `public.hook_before_user_created`.
4. **Google OAuth client**: Google Cloud Console → APIs & Services → Credentials → *Create OAuth client ID* → *Web application*.
   - *Authorized redirect URIs*: `https://<PROJECT_REF>.supabase.co/auth/v1/callback` (satu per proyek Supabase: staging dan prod berbeda).
   - Salin Client ID dan Client Secret **langsung ke dashboard Supabase** (Authentication → Providers → Google → aktifkan). Jangan ke repo/chat. Consent screen: *External* atau *Internal*; tambahkan akun Anda sebagai test user selama status *Testing*.
5. **URL Configuration** (Supabase → Authentication → URL Configuration):
   - *Site URL*: staging `https://lifloo-staging.<subdomain>.workers.dev`; prod `https://lifloo.<subdomain>.workers.dev`.
   - *Redirect URLs* (allow list): `http://localhost:3000/auth/callback`, `http://localhost:8787/auth/callback` (preview Workers lokal; hanya di proyek staging), `https://lifloo-staging.<subdomain>.workers.dev/auth/callback` (staging), `https://lifloo.<subdomain>.workers.dev/auth/callback` (prod). Jangan pakai wildcard lebar.
6. **Pendaftaran umum**: pendaftaran email/kata sandi tidak dipakai — nonaktifkan provider *Email* (Authentication → Providers → Email → matikan *Enable email signups*; bila tidak ada pemakaian email lain matikan providernya). Hook tetap menjadi penjaga utama: hanya email di `owner_allowlist` yang bisa menjadi user.
   - **Bootstrap pemilik pertama**: biarkan *Allow new users to sign up* **aktif** sampai login Google pertama pemilik berhasil (hook sudah membatasi ke satu email, jadi aman), lalu **matikan**. Perilaku toggle ini untuk OAuth belum terverifikasi: bila setelah dimatikan login pemilik yang sudah ada tetap berhasil, biarkan mati; bila gagal, aktifkan kembali (hook tetap melindungi).
7. **2FA**: aktifkan 2-Step Verification (idealnya passkey/kunci keamanan) pada akun Google pemilik — itu faktor kedua efektif karena login memakai Google. Aktifkan juga 2FA pada akun GitHub, Cloudflare, dan Supabase.
8. **Variabel GitHub per Environment** (Settings → Environments → `staging` / `production` → *Environment variables*, bukan secrets):
   | Nama | staging | production |
   |---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | URL proyek `lifloo-staging` | URL proyek `lifloo-prod` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | kunci `sb_publishable_…` staging | kunci `sb_publishable_…` prod |
   | `AUTH_MODE` | `supabase` | `supabase` |
   | `APP_ENV` | `staging` | `production` |
   Hanya kunci **publishable**. Jangan isi kunci secret/service_role di mana pun di sini.
9. **Variabel runtime Worker** (`APP_ENV`, `AUTH_MODE`) sudah di `wrangler.jsonc`. Opsional `APP_URL` (basis `redirectTo`; bila kosong dipakai host request).

> **Dampak deploy**: setelah perubahan ini, job `deploy-staging` / `deploy-production` **gagal sebelum build** bila variabel di langkah 8 kosong/tidak valid, dan `AUTH_MODE=demo` ditolak. Produksi yang sedang berjalan tidak berubah sampai Anda mengisi variabel dan menggabungkan ke `main`.

## 4. Pengembangan lokal

- Tanpa Supabase: salin `.env.example` → `.env.local` (`APP_ENV=development`, `AUTH_MODE=demo`) → `npm run dev`. Login demo menerima sandi apa saja ≥ 8 karakter (simulasi; bukan keamanan).
- Dengan proyek staging: `APP_ENV=development`, `AUTH_MODE=supabase` (atau kosong), isi dua variabel `NEXT_PUBLIC_SUPABASE_*` staging. Jangan arahkan ke prod.
- `npm run preview` (Workers lokal): `NEXT_PUBLIC_*` harus ada di lingkungan saat **build**; `APP_ENV`/`AUTH_MODE` di `.dev.vars`.

## 5. Uji manual di staging (daftar centang)

- [ ] Login pemilik: klik *Continue with Google* dengan akun pemilik → mendarat di `/overview`.
- [ ] Email lain: akun Google berbeda → kembali ke `/login` dengan pesan generik; tidak ada user baru di Authentication → Users.
- [ ] Sesi tetap setelah reload dan setelah menutup/membuka tab.
- [ ] Logout (Settings atau menu header): kembali ke `/login`, cookie `sb-*` hilang; tombol Back tidak membuka halaman terlindungi.
- [ ] Kedaluwarsa: hapus/ubah cookie `sb-*-auth-token` di DevTools lalu buka rute → `/login?reason=expired`.
- [ ] Akses langsung `/finance`, `/settings`, `/overview` tanpa login → `/login` (lalu kembali ke tujuan setelah login).
- [ ] Cookie `lifloo_demo_session=1` buatan sendiri → tetap ditolak.
- [ ] `/auth/callback?next=//evil.example` tidak mengarahkan keluar situs.
- [ ] Respons mengandung Set-Cookie `sb-…` `HttpOnly`? (cookie sesi `@supabase/ssr` default **tidak** HttpOnly agar klien dapat membacanya; karena browser tidak memegang klien, pertimbangkan pengetatan setelah staging.)

## 6. Pemecahan masalah

| Gejala | Penyebab umum | Tindakan |
|---|---|---|
| `redirect_uri_mismatch` (Google) | Redirect URI di OAuth client ≠ `https://<ref>.supabase.co/auth/v1/callback` | Samakan persis, tunggu beberapa menit. |
| Kembali ke `/login?error=signin` untuk pemilik | Email belum di `owner_allowlist` (huruf kecil), hook belum dipasang, atau URL callback tidak ada di *Redirect URLs* | Periksa langkah 2, 3, 5; lihat Logs → Auth di Supabase. |
| Login berhasil tetapi langsung kembali ke `/login` | Cookie tidak tersimpan (domain/skema) atau `APP_URL` salah | Pastikan HTTPS di staging/prod; periksa Set-Cookie pada `/auth/callback`. |
| Semua rute 503 "authentication is misconfigured" | `AUTH_MODE=demo` di luar development, nilai `AUTH_MODE` salah, atau `NEXT_PUBLIC_SUPABASE_*` kosong saat build | Perbaiki variabel lalu deploy ulang (variabel publik dibakukan saat build). |
| Deploy gagal di langkah "Validasi variabel build" | Variabel Environment kosong/salah | Isi sesuai langkah 8. |
| `?reason=expired` terus muncul | Jam sistem salah atau refresh token dicabut | Login ulang; periksa pengaturan sesi Supabase. |

## 7. Rencana wiring data (untuk sesi berikutnya)

> **Diperbarui:** slice 1 (Finance + Settings) dikerjakan dengan rancangan K1 yang disempurnakan: layout server `app/(app)/layout.tsx` memuat snapshot awal lewat sesi pengguna dan memberikannya ke `AppProvider`; mutasi lewat route handler `/api/v1/*` (bukan Server Actions) supaya adapter klien tetap mengikuti antarmuka repository dan dapat diuji tanpa Next. Lihat `docs/DATA-ARCHITECTURE.md` §6.2.1. Teks di bawah dipertahankan sebagai konteks historis.

- `lib/container.ts` kini masih membuat adapter memory **di komponen klien** (`AppProvider`; temuan APP-002/K1). Tidak diubah di tahap ini karena perubahan itu memengaruhi semua halaman (data awal sinkron) dan bukan perubahan kecil.
- Rencana minimal: (1) tambahkan `createServerContainer()` di sisi server yang memanggil `createSupabaseServerClient()` per request dan menyusun `Repositories` dari adapter Supabase (antarmuka repository tidak berubah); (2) `app/(app)/layout.tsx` menjadi komponen server yang memanggil `requireUserId()`, memuat `loadSnapshot(repos)` dan menyerahkan `Snapshot` ke `AppProvider` sebagai prop `initial`; (3) mutasi lewat Server Actions (per modul) yang memanggil `requireUserId()` ulang lalu `revalidatePath`; `AppProvider.refresh()` memanggil aksi pemuatan. Selama adapter belum ada, `AppProvider` tetap memakai memory + seed. Helper `lib/auth/session.ts` (`getSessionUserId`/`requireUserId`) sudah tersedia untuk titik pemeriksaan ulang itu.

## Demo untuk pengunjung (alamat yang sama)

Tanpa sesi, semua halaman aplikasi tampil dengan data karangan (`lib/showcase/seed.ts`). Setelah **Continue with Google** berhasil, halaman yang sama memakai database. **Sign out** kembali ke demo.

- **Penentu:** server, per permintaan (`lib/auth/visitor.ts`, `middleware.ts`, `app/(app)/layout.tsx`). Demo hanya untuk browser tanpa cookie sesi `sb-*` dan tanpa penanda `lifloo_device`. Kedua cookie itu tidak memberi akses; keduanya hanya mematikan demo. Data nyata tetap menuntut sesi terverifikasi, `is_owner()`, dan RLS.
- **Sesi habis atau database gagal:** halaman login atau pesan galat, tidak pernah demo. Untuk melihat demo di perangkat yang pernah masuk: **Sign out**, atau **Explore the demo** di halaman login.
- **API, MCP, OAuth, AI, Notion, kalender:** tetap menolak tanpa sesi. Demo tidak memanggil API.
- **Penyimpanan browser:** semua milik demo berawalan `demo:` di `localStorage` dan habis setelah 7 hari. Reset hanya menghapus awalan itu.
- **Username/password di halaman login:** tampilan saja; tidak dikirim dan tidak disimpan.
- **Tes:** `lib/showcase/access.test.ts`.
