# PHASE 3B — Activities (Tugas, Inbox, Top 3/Links/Focus, bayar tagihan) ke Supabase

Cabang `develop`. Tidak ada merge ke `main`, tidak ada deploy, tidak ada SQL yang diterapkan ke Supabase production.

## Urutan deploy aman
1. Pemilik menempel `supabase/migrations/20261215000000_activities_agenda.sql` di SQL Editor (idempoten, aman diulang; tanpa DROP/TRUNCATE/DELETE; `anon` dicabut dari semua fungsi baru).
2. BARU setelah itu deploy kode.
Kode yang ter-deploy SEBELUM migrasi tetap aman: lihat "Ketahanan" di bawah.

## Perubahan
- **Domain**: `lib/domain/tasks.ts` (pengulangan, `deriveReminders`), `task-form.ts` (logika formulir murni), `workspace-settings.ts` (validasi bentuk+ukuran Top 3/Links/Focus), `lib/repositories/task-rules.ts` (aturan bersama).
- **Repositori/adapter**: `lib/adapters/supabase/activities.ts` (tasks, subtasks, inbox, `process_inbox_item`, `pay_bill`/`unpay_bill`, `v_bill_reminders`), adapter memory + HTTP, Top 3/Links/Focus di `app_settings`.
- **API** `/api/v1/*` (`lib/api/activities.ts`, router): validasi ketat, idempotensi `opId`, owner-only lewat sesi/RLS, `no-store`, 401 tanpa sesi.
- **Selesai tugas** hanya lewat RPC `complete_task` (penerus berulang dibuat atomik; toast bila penerus dibuat). Keputusan pemilik: tugas telat berulang -> tenggat berikutnya SETELAH hari ini; tagihan terlambat -> +1 langkah dari tenggat LAMA; `unpay_bill` atomik.
- **UI (Inggris)**: dialog tugas (prioritas, tenggat, area, goal nyata, pengulangan, subtugas), daftar tugas, Overview (Priority Tasks, Radar, Briefing, Focus, Inbox, Top 3, Links; empty state), Commitments (Pay + pilih akun, Undo payment), notifikasi header dari tugas telat + tagihan nyata.
- **Backup**: `lib/jobs/tables.ts` memuat tasks, task_subtasks, inbox_items, profiles (+ restore, tes).

## Ketahanan urutan deploy (C)
Tabel belum ada (`PGRST205`/`42P01`) -> `list()` kosong, `available()=false`, snapshot membawa `modules.activities=false`; banner "Activities database is not set up yet"; tulis ditolak (`NotConnectedError`, API 501). Galat DB lain TIDAK ditelan. RPC pay/unpay belum ada -> pesan jujur, tak pernah mengaku "paid". Tes: `lib/adapters/supabase/activities.test.ts`, `lib/api/activities.test.ts`.

## Performa (D)
Snapshot: tugas aktif (maks 500) + selesai 60 hari (maks 200) + subtugas tugas termuat saja; inbox 14 hari terakhir dengan batas. Tidak ada prefetch tautan. Tes jendela + batas baris ada.

## Tabel terdampak
Baru: `tasks`, `task_subtasks`, `inbox_items`; view `v_bill_reminders`; RPC `complete_task`, `process_inbox_item`, `pay_bill`, `unpay_bill`, helper `task_next_due`, `bill_next_due`. Tabel lama (termasuk `agenda_items`, RLS-nya) tidak diubah. `app_settings` hanya menerima kunci baru (top3/links/focus).

## Hasil tes (checkout ini)
- `npx tsc --noEmit`: bersih
- `npm run lint`: bersih
- `npx vitest run`: 37 file, 578 tes lulus (sebelumnya 495)
- `npm run test:db`: 474 lulus, 0 gagal (sebelumnya 449+24)
- `npm run check:bundle`: bersih (memeriksa `.next/static` yang ada; build baru tidak dijalankan)

## BELUM terhubung / belum teruji
- **Agenda** (`agenda_items`) tetap tak-terhubung (kosong, tulis ditolak); tidak dikerjakan di tahap ini.
- **Knowledge, Growth**: tetap tak-terhubung (Notion nanti). Utang/tabungan tidak termasuk.
- Belum diuji terhadap PostgREST/Supabase nyata, Cloudflare Worker nyata, dan klaim JWT nyata (PGlite + klien palsu saja). Tampilan visual UI belum diperiksa di browser.
- Perlu smoke test manual setelah migrasi diterapkan dan kode di-deploy.
