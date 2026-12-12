# LIFLOO — Personal Life OS

Aplikasi manajemen kehidupan pribadi (single-user), web responsif + PWA, mata uang IDR. **Antarmuka (UI) berbahasa Inggris**; dokumen di `docs/` tetap Bahasa Indonesia.
Dokumen produk: [docs/LIFLOO_Product_Foundation_v1.0.docx](docs/LIFLOO_Product_Foundation_v1.0.docx) ·
arsitektur data: [docs/DATA-ARCHITECTURE.md](docs/DATA-ARCHITECTURE.md) ·
status implementasi: [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).

## Status saat ini

> **Tahap UI saja.** Seluruh layar mengikuti mockup yang disetujui pemilik (template *CEO Dashboard* v0.3, aubergine gelap).
> Data yang tampil adalah **data contoh** di memori (hilang saat halaman dimuat ulang).
> **Belum ada backend nyata**: tidak ada pemanggilan Notion/Google Sheets, dan **belum ada autentikasi nyata**.
> Halaman login + guard route hanyalah **simulasi** (cookie penanda biasa) — jangan dipakai untuk melindungi data sungguhan.

## Menjalankan

Persyaratan: Node.js 20+ (dicoba pada Node 24).

```bash
npm install
npm run dev      # http://localhost:3000
```

Masuk dengan nama pengguna apa saja dan kata sandi apa saja **minimal 8 karakter** (ketik `salah` untuk melihat pesan gagal masuk). Tidak ada kredensial yang disimpan di repo.

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan |
| `npm run build` / `npm start` | Build produksi / jalankan hasil build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Tes unit (Vitest) untuk perhitungan inti di `lib/` |

> `npm run build` mengunduh font Inter dari Google Fonts lewat `next/font`, jadi perlu koneksi internet (kegagalan jaringan sesaat dapat menggagalkan build; ulangi).

> Catatan Windows + OneDrive: bila `next dev` gagal dengan error `EINVAL ... readlink ... .next`, hapus folder `.next` lalu jalankan ulang.

## Teknologi

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · lucide-react · Inter (`next/font`) · Vitest.

## Struktur

```
app/
  layout.tsx                 root: font Inter, provider UI (data, toast, dialog)
  globals.css                token warna aubergine (@theme + :root) dan gaya komponen
  login/                     halaman login (simulasi)
  (app)/                     13 rute berbayang shell: overview, finance, activities, habits, goals,
                             journal, health, growth, knowledge, commitments, assets, insights, settings
components/
  ui/                        primitif: Icon, Badge, Metric/ProgressBar, Widget, Tabs, Alert, ...
  shell/                     Sidebar (desktop), BottomNav (ponsel), Header (cari, catat cepat, notifikasi), AppShell
  modal/                     DialogProvider (focus trap, Escape, pemulihan fokus) + field formulir
  providers/                 AppProvider (snapshot data), ToastProvider
  features/<modul>/          tampilan & dialog per modul
lib/
  domain/                    tipe domain + perhitungan murni (saldo, anggaran, streak, adherence, progres goal) + tes
  repositories/              ANTARMUKA repository per modul (satu-satunya yang dikenal UI)
  adapters/memory/           implementasi tiruan in-memory + data contoh (seed) dari mockup
  container.ts               composition root: memilih adapter
  auth/                      mode (supabase|demo), guard, redirect aman, sesi; demo-session = cookie DEMO (hanya development)
  supabase/                  klien server/middleware (kunci publishable saja)
middleware.ts                guard semua rute: refresh+validasi sesi Supabase (getClaims); fail closed
app/auth/{callback,signout}  OAuth PKCE callback dan sign-out (POST)
```

### Lapisan data (siap diganti)

UI hanya memakai antarmuka di `lib/repositories`. Untuk backend nyata, cukup menulis adapter baru dan mengubah `lib/container.ts`:

- tugas/inbox/jurnal/knowledge → `lib/adapters/notion` (tugas pekerjaan di Notion — keputusan final pemilik)
- keuangan (+ habit, goals bila disetujui) → `lib/adapters/sheets` (Google Sheets — keputusan final pemilik)

Aturan: nominal rupiah bilangan bulat; tanggal ISO `YYYY-MM-DD` zona Asia/Jakarta; saldo, anggaran, streak, adherence, dan progres **dihitung di kode** (`lib/domain`), tidak disimpan. "Hari ini" pada data contoh dikunci ke **12 Des 2026** (`DEMO_TODAY` di `lib/domain/time.ts`) agar sesuai mockup.

## Aksesibilitas & responsif

Bottom nav di ponsel (<1024 px) dan sidebar di desktop; status memakai teks + ikon (tidak hanya warna); teks sekunder ≥ `#aaa1b5`; target sentuh ≥ 44 px; fokus terlihat; dialog dengan focus trap, `Escape`, dan pemulihan fokus; tautan "Lewati ke konten"; `prefers-reduced-motion` dihormati.

## Cabang

`main` = produksi (digabung oleh pemilik setelah persetujuan) · `develop` = pengembangan.

## Deploy (Cloudflare Workers)

Next.js 15 → Cloudflare Workers lewat OpenNext. `develop` → staging (`lifloo-staging`), `main` → produksi (`lifloo`), via GitHub Actions. Perintah: `npm run preview` (uji di runtime Workers), `npm run deploy` / `npm run deploy:staging`. Langkah satu kali pemilik, variabel lingkungan, rollback, dan batas paket Free: lihat [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
