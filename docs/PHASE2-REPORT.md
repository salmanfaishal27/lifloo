# PHASE 2 — Bersihkan data contoh & fitur tiruan di production

Cabang `develop`. Tidak ada merge ke `main`, tidak ada deploy, tidak ada SQL yang diterapkan ke Supabase production.

## Temuan
1. `lib/container.ts` (klien) dan `createServerRepositories` (server) memakai `createMemoryRepositories(createSeed())` untuk modul tanpa adapter database, sehingga tugas, inbox, agenda, Knowledge, Growth, Top 3, Links, 3 backup palsu, dan perangkat palsu tampil di production.
2. Header menulis `Hello, Owner` langsung; notifikasi diturunkan dari tugas contoh.
3. Widget Overview `quote`, `vision`, `values` berisi teks tetap; subjudul Finance tertulis "December 2026" di `DEFS` (sudah ditimpa `monthLabel`, kini juga netral); label pekan Top 3 "8–14 Dec" tertulis langsung.
4. Settings: Backup, Sessions & devices, Change password, Export (hanya salin teks), Restore (simulasi) semuanya tiruan.
5. Growth menampilkan rencana belajar/sertifikat tetap (teks di komponen, bukan seed).

## Perubahan
- **Seed kosong** `createEmptySeed()` (+ `defaultWidgets()`, `defaultPrefs()`) di `lib/adapters/memory/seed.ts`. Dipakai di kedua jalur `supabase`. Mode `memory` tetap memakai seed demo.
- **`NotConnectedError`** (`lib/repositories/errors.ts`, kode `not_connected`): "This module is not saved to the database yet. Nothing was saved."
- **`lib/adapters/not-connected.ts`**: `createNotConnectedRepositories()` (tasks, inbox, notes: baca kosong / tulis ditolak; agenda, growth: kosong) dan `guardLocalWorkspace()` (hanya `widgets` boleh ditulis lokal; top3/focusRefs/links/backups/devices/addBackup ditolak).
- **Penanganan global** di `app-provider.tsx`: listener `unhandledrejection` menampilkan toast untuk `RepoError` (kecuali sesi berakhir); dialog sudah menampilkan pesan di form. Tata letak tersimpan dibersihkan lewat `mergeLayout()` (`lib/domain/layout.ts`): id lama (quote/vision/values) dibuang, tidak crash.
- **Profil pemilik**: migrasi `20261214000000_profiles.sql`; `Workspace.profile.displayName`; adapter membaca `profiles` (kegagalan/baris tak ada -> "Owner"); `PATCH /api/v1/settings` menerima `profile.displayName` (1–80, trim); Settings › General › Display name; header memakai nama + inisial avatar.
- **UI**: widget quote/vision/values dihapus; empty state ramah (Priority Tasks, Today's Radar, Upcoming, Top 3, Inbox, Links, Activities, Knowledge, Growth); notifikasi 0 = tanpa titik angka; label pekan dinamis; Growth tanpa rencana belajar tetap di mode supabase; banner `DataModeNotice` diperbarui; Settings: Backup = status jujur "There is no automatic backup yet…", Export = "Full Excel/CSV export is coming" tanpa tombol, Restore/devices/password dihapus (tab "Account" hanya info Google sign-in + Sign out).

## Berkas diubah
Baru: `supabase/migrations/20261214000000_profiles.sql`, `lib/adapters/not-connected.ts`, `lib/domain/layout.ts`, `lib/adapters/phase2.test.ts`, `docs/PHASE2-REPORT.md`.
Diubah: `lib/adapters/memory/seed.ts`, `lib/adapters/supabase/index.ts`, `lib/adapters/supabase/settings.ts`, `lib/adapters/hybrid-workspace.ts`, `lib/container.ts`, `lib/container.test.ts`, `lib/domain/types.ts`, `lib/repositories/errors.ts`, `lib/api/http.ts`, `lib/api/router.ts`, `components/providers/app-provider.tsx`, `components/shell/header.tsx`, `components/shell/data-mode-notice.tsx`, `components/features/overview/{overview-view,widgets}.tsx`, `components/features/settings/settings-view.tsx`, `components/features/phase2/{growth,knowledge}-view.tsx`, `components/features/activities/activities-view.tsx`, `supabase/tests/{run-pglite.mjs,prelude_pglite.sql}`, `docs/IMPLEMENTATION-STATUS.md`.

## Tabel terdampak
Baru: `public.profiles` (owner_id PK -> auth.users on delete cascade, display_name 1–80, created_at, updated_at; RLS owner-only select/insert/update; tanpa delete; `anon` dicabut; trigger `set_updated_at` dan `forbid_owner_change`; seed idempoten satu baris "Salman Faishal" untuk pengguna tertua). Tabel lain tidak diubah.

## Hasil tes
Lihat laporan akhir sesi (angka dijalankan pada commit ini): `npx tsc --noEmit` bersih, `npm run lint` bersih, `npx vitest run` 28 file / 448 tes lulus (sebelum: 27 / 432), `npm run test:db` 348 lulus 0 gagal, `npm run check:bundle` bersih.

## BELUM terhubung / belum diverifikasi
- Activities/Tugas, Inbox, Agenda, Top 3, Focus, Links: kosong dan menolak tulis (Activities -> Supabase di PHASE 3). Knowledge, Growth: Notion nanti. AI Finance ditunda. Backup nyata dan Export penuh belum ada.
- Migrasi `profiles` BELUM diterapkan di production; sebelum itu header menampilkan "Owner" (fallback aman).
- Tampilan visual (browser) belum diperiksa; hanya tsc/lint/tes. Tidak diuji terhadap Supabase nyata (hanya klien palsu + PGlite).
- Insights bagian Tasks menghitung dari koleksi kosong (menampilkan 0) di mode supabase.
