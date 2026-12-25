# Demo portofolio publik (`lifloo-demo`)

Worker **kedua**, terpisah dari produksi (`lifloo`), dibangun dari kode yang sama dengan data karangan. Produksi dan loginnya tidak berubah: hanya akun Google pemilik yang bisa masuk.

## Cara kerjanya

- Pengunjung langsung melihat Overview. Ada label **Demo data**, tombol **Reset**, dan tombol **Log in**.
- Perubahan pengunjung disimpan di `localStorage` browsernya sendiri, paling lama 7 hari sejak perubahan pertama. Tidak ada yang dikirim ke server.
- Halaman login hanya tampilan. Isian tidak dibaca, dikirim, atau disimpan; "Log in" dan "Continue with Google" sama-sama membuka demo.
- Tanggal data mengikuti hari ini (`lib/showcase/seed.ts`), jadi tidak basi.

## Pengaman

| Lapis | Aturan |
|---|---|
| Mode (`lib/auth/mode.ts`) | Aktif hanya bila `AUTH_MODE` **dan** `APP_ENV` sama-sama `showcase`. Salah satu saja, atau ada URL/kunci Supabase, Anthropic, Notion, atau Google Calendar, menghasilkan 503. |
| Rute (`lib/auth/guard.ts`) | `/api`, `/auth`, `/oauth`, `/.well-known`, dan semua metode selain GET/HEAD menjawab 404. |
| Supabase (`lib/supabase/config.ts`) | Klien Supabase tidak pernah dibuat di mode ini. |
| Build (`scripts/showcase.mjs`) | Variabel nyata dibuang dari lingkungan build; berhenti bila ada `.env*` atau `.dev.vars`; seluruh hasil build dipindai untuk alamat Gmail, proyek Supabase, dan kunci. |
| Deploy | Berkas sendiri (`wrangler.showcase.jsonc`) dan workflow manual sendiri. `wrangler.jsonc` dan `deploy.yml` tidak menyebut showcase. |

Jangan pernah menambah secret atau variabel pada Worker `lifloo-demo`.

## Memasang (sekali)

1. Gabungkan `develop` ke `main` seperti biasa. Workflow manual baru muncul setelah ada di `main`.
2. GitHub > **Actions** > **Deploy showcase (demo publik)** > **Run workflow** > branch `main`. Ini membuat Worker `lifloo-demo` di akun Cloudflare yang sama, memakai secret `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID` yang sudah ada.
3. Buka alamat `https://lifloo-demo.<subdomain>.workers.dev` yang dicetak di log, lalu periksa label **Demo data**.

Alternatif dari klon bersih di komputer sendiri: `npm ci`, `npx wrangler login`, `npm run deploy:showcase`.

Memperbarui demo: ulangi langkah 2. Mematikannya: Cloudflare > Workers & Pages > `lifloo-demo` > Settings > hapus Worker. Produksi tidak terpengaruh.

## Batas

Paket gratis Cloudflare memberi 100.000 request per hari **untuk seluruh akun**, jadi lonjakan pengunjung demo ikut memakai jatah aplikasi pribadi. Bila habis, keduanya berhenti sampai hari berikutnya (UTC).

## Mencoba di komputer

`npm run preview:showcase` (membangun lalu menjalankan Worker lokal), atau lebih cepat dengan `APP_ENV=showcase AUTH_MODE=showcase npm run dev`.

Data contoh harus tetap karangan: jangan memakai nama bank, merchant, perusahaan, atau orang nyata di `lib/adapters/memory/seed.ts` dan `lib/showcase/seed.ts`. Gambar pratinjau tautan: `public/showcase-og.png` (1200×630).
