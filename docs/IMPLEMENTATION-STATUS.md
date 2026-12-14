# LIFLOO — Status Implementasi (UI) terhadap FRS

> **Kondisi terbaru (AI fix terpotong):** Laporan AI pertama dari produksi terpotong. Perbaikan: `thinking: {type:"disabled"}` di `/ai/ask` dan `/ai/analyze`, `max_tokens` analisis 3000, `stop_reason: max_tokens` atau bagian laporan hilang kini `truncated: true` (HTTP 200, pemberitahuan amber di kartu dan panel), `stop_reason` dicatat di log, angka diformat gaya Indonesia (`Rp 55.667.520`, `37,3%`), aturan prompt baru, judul bagian ditampilkan Indonesia. Tanpa migrasi. **Panggilan Claude nyata dan tampilan 375px BELUM diuji.** Rincian: `docs/AI-FINANCE.md`.
> **Kondisi terbaru (AI Analysis):** Kartu "AI analysis" di Finance › Summary dikodekan dan diuji dengan jaringan palsu: `POST /api/v1/ai/analyze` (bulan/kuartal, ringkasan atau dengan catatan), angka dihitung deterministik di kode (perbandingan periode, tren, kategori, anggaran, tagihan, utang, net worth, Financial Health), laporan Claude berbahasa Indonesia dengan judul tetap, memakai satu jatah dari batas 20/jam & 100/hari, gerbang persetujuan sama dengan asisten. Hasil terakhir hanya di localStorage browser. Tanpa migrasi. **Panggilan Claude nyata, tampilan browser/375px, dan perilaku Cloudflare BELUM diuji.** Rincian: `docs/AI-FINANCE.md`.
> **Kondisi terbaru (AI Finance):** Asisten AI baca-saja (Anthropic Claude; sebelumnya Gemini, sudah dihapus) dikodekan dan diuji dengan jaringan palsu: `POST /api/v1/ai/ask`, `GET /api/v1/ai/status`, panel di tombol header, opt-in eksplisit (`aiEnabled` + `aiScope.tx` + `aiConsent` versi 2), catatan transaksi disanitasi, batas 20/jam & 100/hari di `app_settings` (tanpa migrasi). Butuh secret `ANTHROPIC_API_KEY` yang diisi pemilik. **Panggilan Claude nyata BELUM diuji.** Rincian: `docs/AI-FINANCE.md`.
> **Kondisi terbaru (PHASE 8 Security):** Header keamanan (HSTS tanpa preload, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP) dipasang di semua respons (`next.config.mjs` + `middleware.ts`; terbukti lewat curl pada `next start` dan preview OpenNext/workerd lokal); CSP dikirim **Report-Only** (enforcing butuh nonce, belum dibuktikan). Cookie sesi Supabase kini HttpOnly + Secure (produksi) + SameSite=Lax. Audit (auth guard, RLS, SECURITY DEFINER, rahasia di riwayat git, npm audit, workflow) di `docs/PHASE8-SECURITY.md`. **Belum diverifikasi:** header di produksi nyata, login Google nyata setelah perubahan cookie, akun Google kedua, pengaturan dashboard Supabase/GitHub (tugas pemilik: required reviewers `production`, branch protection `main`).
> **Kondisi terbaru (PHASE 6 Batch 2A):** Finance › **Debts** (utang yang harus dibayar: tambah/ubah/arsip, progres, catat pembayaran, tautkan pengeluaran lama dengan preview + konfirmasi ≤200 id) dan Finance › **Savings** (target tabungan, setoran = transfer ke akun tertaut, tanpa penarikan) dikodekan dan diuji (domain, kontrak adapter memory/Supabase-palsu/HTTP, validasi API, net worth); kartu Net worth kini mengurangi sisa utang. **Tanpa migrasi** (merge cukup). **BELUM diuji di browser/Supabase/Cloudflare nyata atau data produksi.** Rincian: `docs/PHASE6-BATCH2A.md`.
> **Kondisi terbaru (PHASE 6 Batch 1):** Rekonsiliasi akun (Finance › Accounts › Reconcile, penyesuaian lewat konfirmasi eksplisit), kartu Net worth (Finance › Summary + widget Overview, tren ±5 bulan dari snapshot 150 hari; aset terpisah nilai saat ini; utang belum ada) dan Finance › **Clean-up** (aturan "catatan mengandung X" → kategori untuk pengeluaran Uncategorized, preview, konfirmasi, terapkan ≤200/panggilan) dikodekan dan diuji (Vitest + PGlite + klien Supabase palsu); **BELUM diuji di browser/Supabase/Cloudflare nyata atau data produksi.** Clean-up butuh migrasi `20261216000000_recategorize_transactions.sql` (satu fungsi; diterapkan pemilik di SQL Editor SEBELUM deploy); tanpa itu muncul banner jelas dan tulis ditolak. Rincian + rollback: `docs/PHASE6-BATCH1.md`.
>
> **Kondisi terbaru (PHASE 5):** Export manual Excel/CSV tersedia di Settings › Data (kode + tes unit; belum diuji di production/Excel nyata). Tetap bukan backup otomatis. Rincian: `docs/PHASE5-REPORT.md`.
>
> **Kondisi terbaru (PHASE 3B):** Activities (Tugas + subtugas + pengulangan, Inbox, Top 3/Links/Focus di `app_settings`, bayar/batalkan bayar tagihan, pengingat header) dikodekan end-to-end dan diuji (Vitest + PGlite + klien Supabase palsu); **BELUM diuji terhadap Supabase/Cloudflare nyata** dan butuh migrasi `20261215000000_activities_agenda.sql` (diterapkan pemilik di SQL Editor SEBELUM deploy kode). Bila tabel belum ada, aplikasi tetap jalan: Tugas/Inbox kosong + banner "Activities database is not set up yet", tulis ditolak. **Tetap tak-terhubung:** Agenda, Knowledge, Growth. Rincian: `docs/PHASE3B-REPORT.md`.
> **Kondisi terbaru (PHASE 2):** production berjalan dengan `DATA_MODE=supabase`. **Nyata (database, RLS owner-only):** Finance, Habits, Goals, Journal, Health, Assets, Commitments/bills, Settings (preferensi, ambang Financial Health), nama pemilik (`profiles`, perlu migrasi `20261214000000_profiles.sql`; tanpa itu header memakai "Owner"). **Belum tersambung (KOSONG, tulis ditolak dengan `NotConnectedError`; tidak ada data contoh di mode supabase):** Activities/Tugas, Inbox, Agenda, Knowledge, Growth, Top 3, Focus, Links. **Data contoh hanya di mode `memory` (development/tes).** Backup nyata belum ada; Export penuh belum ada (UI jujur). Rincian: `docs/PHASE2-REPORT.md`.
> Riwayat: tahap awal = **UI + data contoh + lapisan data tiruan**; autentikasi Google (Supabase) sudah dikodekan.
> **Slice 1 persistensi (Finance + Settings) — dikodekan dan diuji dengan klien Supabase palsu; BELUM diuji terhadap Supabase nyata.** Aktif hanya bila `DATA_MODE=supabase` (variabel baru, diisi pemilik; lihat `docs/DEPLOYMENT.md` §3.1). Tanpa itu aplikasi berjalan seperti sebelumnya (data contoh + banner peringatan di staging/production). Uji manual: `docs/SMOKE-TEST-FINANCE.md`. 
> **Slice 2 persistensi (Habits, Goals, Journal, Health, Commitments/bills, Assets; Insights dihitung dari data aktif) — dikodekan dan diuji dengan klien Supabase palsu + PGlite; BELUM diuji terhadap Supabase nyata.** Ikut `DATA_MODE=supabase` (tanpa variabel/migrasi baru). Uji manual: `docs/SMOKE-TEST-LIFE.md`. Yang tetap data contoh (banner biru): **Activities/Tugas, Knowledge, Growth** (milik Notion; adapter menyusul). Overview menampilkan banner "sebagian contoh" (widget tugas/inbox/agenda/link).
> Sumber FR: `docs/LIFLOO_Product_Foundation_v1.0.docx` (§4.2). Hanya FR prioritas **Must** yang dirinci di sini.

**Legenda:** ✅ UI sudah ada dan berfungsi terhadap data contoh · 🟡 UI ada tetapi perilakunya simulasi/sebagian · ⏳ belum (butuh backend/keputusan).
"Menunggu backend" = perilaku persisten/nyata yang baru bisa ada setelah adapter Notion/Sheets dan auth dibuat.

| FR | Ringkasan | UI | Catatan / menunggu backend |
|---|---|---|---|
| FR-AUTH-001 | Halaman login privat | 🟡 | `/login` dengan **Continue with Google** (kode siap; **perlu uji di staging**). Mode demo hanya `APP_ENV=development`. Lihat `docs/AUTH-SETUP.md`. |
| FR-AUTH-002 | Validasi kredensial sebelum akses | 🟡 | Google OAuth (PKCE) + allowlist satu email lewat hook DB. Terverifikasi di runtime Workers lokal sampai pengalihan ke Google; penukaran kode/allowlist **perlu uji di staging**. Form demo hanya di development. |
| FR-AUTH-006 | Nama pemilik dari database | ✅ | `profiles.display_name` (RLS owner-only) -> header; dapat diubah di Settings › General (1–80 karakter); fallback "Owner". |
| FR-AUTH-003 | Logout & akhiri sesi | 🟡 | `POST /auth/signout` mengakhiri sesi Supabase dan menghapus cookie; perlu uji di staging. |
| FR-AUTH-005 | Akses data hanya untuk pemilik | 🟡 | `middleware.ts` menyegarkan & memvalidasi sesi (`getClaims`) untuk semua rute; fail closed bila konfigurasi salah. Data masih memory (adapter Supabase belum ada); pemeriksaan ulang di server action: `lib/auth/session.ts`. |
| FR-DASH-001 | Ringkasan aktivitas tanggal terpilih | ✅ | Widget Monthly Grid + Radar Hari Ini. |
| FR-DASH-002 | Tugas prioritas / mendekati deadline | ✅ | Widget Tugas Prioritas. |
| FR-DASH-003 | Ringkasan pemasukan, pengeluaran, saldo | ✅ | Widget Ringkasan Keuangan (dihitung dari transaksi). |
| FR-DASH-004 | Progres kebiasaan periode berjalan | ✅ | Widget Habit Streaks (check-in langsung dari Overview). |
| FR-DASH-005 | Tujuan aktif & progres | ✅ | Widget Tujuan Aktif. |
| FR-FIN-001 | Buat/ubah/arsipkan akun | ✅ | Dengan `DATA_MODE=supabase` tersimpan di tabel `accounts` (tes palsu lulus; **perlu uji nyata**). |
| FR-FIN-002 | Catat pemasukan & pengeluaran | ✅ | Tab Transaksi + Catat cepat. Supabase: `POST /api/v1/transactions` dengan kunci idempotensi `opId`; kegagalan tampil sebagai "Not saved", tidak pernah "saved". |
| FR-FIN-003 | Transfer antar-akun, bukan pemasukan/pengeluaran | ✅ | Dihitung benar (ada tes). Supabase: RPC `record_transfer` (atomik, idempoten), batal lewat `archive_transfer`; transfer tidak dapat diedit. **RPC perlu uji nyata** (smoke test §4). |
| FR-FIN-004 | Tanggal, nominal, akun, jenis, kategori valid | ✅ | Validasi di dialog; pesan galat per isian. |
| FR-FIN-005 | Kelola kategori & subkategori | ✅ | Tambah/hapus; kategori yang dipakai tidak bisa dihapus. |
| FR-FIN-006 | Filter transaksi (periode, akun, jenis, kategori) | ✅ | Plus pencarian teks. |
| FR-FIN-007 | Saldo dari saldo awal + transaksi | ✅ | `accountBalance` (dites). |
| FR-FIN-008 | Anggaran per kategori & periode | ✅ | Periode = bulan berjalan (dari tanggal hari ini; selektor periode belum ada). Supabase: `budgets` (satu baris aktif per bulan+kategori). |
| FR-FIN-009 | Realisasi vs anggaran | ✅ | Aman <80 / Hampir habis 80–100 / Melebihi >100 (dites); teks + ikon. |
| FR-FIN-012 | Ringkasan arus kas per periode | ✅ | Grafik batang per minggu pada bulan berjalan; ringkasan per periode juga di Insights. Tab **Financial Health** di Finance menambah pembacaan arus kas sebagai *savings rate* 30 hari bergulir (transfer tidak dihitung). |
| FR-FIN-013 | Cegah nominal tidak valid/negatif | ✅ | Nominal ≤ 0 atau bukan angka ditolak; Transfer memeriksa saldo akun asal. |
| (fitur baru) Financial Health | Status kesehatan keuangan, 8 indikator, 15 aturan saran, ambang dapat diubah | ✅ | Mockup CPgYwXv4wo4DpzamXWrNmN disetujui pemilik. Fungsi murni di `lib/domain/financial-health/` (≈180 tes Vitest), tab **Financial Health** di Finance, kartu ringkas di Overview (juga di Layout), tautan di Finance › Summary, Settings › Financial health (ambang + validasi + reset). Tanpa AI (slot AI nonaktif). Rincian: `docs/FINANCIAL-HEALTH.md`. Ambang kini tersimpan di `app_settings` (kunci `financeHealth`) bila `DATA_MODE=supabase`; snooze/dismiss tetap per perangkat (localStorage) lewat `DismissalRepository` (belum ke database). |
| FR-TASK-001 | Buat/ubah/selesaikan/hapus tugas | ✅ | PHASE 3B: tersimpan di `tasks` (selesai lewat RPC `complete_task`, penerus berulang dibuat atomik); hapus = arsip. Perlu migrasi 13 + uji nyata. |
| FR-TASK-002 | Judul, deskripsi, status, prioritas, tanggal | ✅ | |
| FR-TASK-004 | Tampilan berdasarkan status & deadline | ✅ | Filter status + area, urut deadline. |
| FR-TASK-007 | Tugas terlambat jelas | ✅ | Banner + badge "Terlambat n hari" + notifikasi. |
| FR-HAB-001 | Buat/ubah/arsipkan/hapus habit | ✅ | Persisten menunggu adapter. |
| FR-HAB-002 | Nama, jadwal, target | ✅ | Target wajib diisi. |
| FR-HAB-003 | Check-in untuk tanggal tertentu | ✅ | Pemilih 7 hari terakhir. |
| FR-HAB-004 | Tanpa check-in duplikat | ✅ | UI memberi tahu; repository menolak duplikat. Penegakan di Sheets menunggu adapter. |
| FR-HAB-005 | Pencapaian menurut jadwal habit | ✅ | Streak & adherence hanya menghitung hari terjadwal (dites). |
| FR-GOAL-001 | Tujuan: nama, deskripsi, kategori, status | ✅ | |
| FR-GOAL-002 | Tanggal target & ukuran keberhasilan | ✅ | Metode milestone atau nilai terukur. |
| FR-GOAL-003 | Buat/ubah/selesaikan milestone | ✅ | |
| FR-GOAL-004 | Progres sesuai metode | ✅ | `goalProgress` (dites); tujuan dana darurat mengikuti saldo akun terhubung. |
| FR-JRN-001 | Buat/ubah/hapus entri jurnal | ✅ | Persisten menunggu adapter Notion. |
| FR-JRN-002 | Tanggal & isi wajib; judul/mood/tag opsional | ✅ | |
| FR-JRN-005 | Jurnal tidak dikirim ke AI tanpa izin | ✅ | Tidak ada integrasi AI sama sekali; kebijakan tampil di UI dan Settings. |
| FR-HEALTH-004 | Hanya tren/catatan, bukan diagnosis | ✅ | Pernyataan tampil di Health (Fase 2). |
| FR-GEN-002 | Zona waktu, format tanggal, mata uang, tampilan | 🟡 | **Format tanggal** berlaku di seluruh UI. Zona waktu & kepadatan tampilan tersimpan tetapi belum memengaruhi tampilan; hanya IDR. |
| FR-ANA-001 | Ringkasan transaksi, tugas, habit, tujuan per periode | ✅ | Menu Insights. Financial Health menambah ringkasan keuangan berbasis aturan (status, indikator, saran) untuk bulan berjalan dan 30 hari terakhir. |
| FR-ANA-002 | Jelaskan rentang tanggal & sumber data | ✅ | Banner informasi pada Insights. Setiap panel Financial Health (status, tiap kartu indikator, kartu Overview) menampilkan periode dan sumber datanya; "How it's calculated" memuat rumus, periode, dan data yang dipakai. |
| FR-AI-003 | AI tidak mengubah data tanpa konfirmasi | ✅ | Asisten AI nonaktif; syarat ini tercantum di UI. Tidak ada kode AI. |
| FR-EXP-001 | Ekspor data inti CSV/Excel | ✅ (kode + tes unit) | PHASE 5: Settings › Data › Export data. Cakupan Semua/Keuangan/Transaksi per rentang tanggal; format .xlsx (satu sheet per dataset + Summary) atau CSV (zip). Dibuat 100% di browser; transaksi diambil berhalaman 500/halaman berurutan (anti Error 1102); guard injeksi rumus; BOM UTF-8. Agenda/Knowledge/Growth tidak diekspor (belum tersambung). **BELUM diuji di browser/production nyata dan berkas belum dibuka di Excel**; tidak ada fitur import. Ini backup MANUAL, bukan otomatis. Rincian: `docs/PHASE5-REPORT.md`. |
| FR-BKP-001 | Mekanisme backup | ⏳ | **Kode siap, belum dijalankan nyata:** backup mingguan terenkripsi age ke repo privat `lifloo-backup` (tujuan `--dest local`, `scripts/new-backup-key.mjs`, `scripts/verify-backup.mjs`; tes unit lulus; belum diuji terhadap Supabase asli/Actions). Langkah pemilik & batasan: `docs/BACKUP.md`. Settings › Data menampilkan "Last export" (localStorage). Sebelumnya: **Tidak ada backup otomatis** (Supabase Free tanpa backup; job `lib/jobs/backup` + `backup.yml` nonaktif via `BACKUP_ENABLED=false`). Settings › Data menyatakan ini terus terang dan menunjuk ke Export manual (PHASE 5); daftar backup, tombol "Back up now", dan jadwal palsu dihapus. |
| FR-BKP-002 | Prosedur restore & validasi | ⏳ | Simulasi "Restore from file" dihapus (tidak menimpa data sungguhan, menyesatkan). Menunggu backup nyata. |

## Yang menunggu backend / keputusan pemilik

1. **Autentikasi nyata** (Google Sign-In satu email, sesi server bertanda tangan, cookie httpOnly) dan penegakan akses di route handler.
2. **Adapter Notion** (tugas, inbox, proyek; jurnal & knowledge bila usulan disetujui) dan **adapter Google Sheets** (keuangan; habit & goals bila disetujui) di `lib/adapters/*`, dipilih di `lib/container.ts`.
3. Persistensi nyata untuk seluruh mutasi (kini hilang saat muat ulang), rekonsiliasi transfer dua baris, idempotensi, penanganan kuota/rate-limit (DATA-ARCHITECTURE §5–6).
4. Backup/restore/ekspor berkas yang nyata (unduh, snapshot terjadwal).
5. Keputusan terbuka di DATA-ARCHITECTURE §11.1 (penyimpanan modul lain, auth final, hosting).
6. PWA (manifest, service worker, ikon) — belum dibuat.
7. Financial Health: ambang sudah ke database (slice 1); tinggal snooze/dismiss saran (adapter `DismissalRepository` baru; antarmuka dan UI tidak berubah). Kolom Supabase baru (`accounts.purpose`, `categories.is_essential/is_fixed/is_debt`) ada di migrasi `20261212020000` (belum dijalankan di proyek nyata).
8. "Hari ini": mode memory tetap dikunci ke 12 Des 2026; mode supabase memakai jam nyata Asia/Jakarta dari server. Sub-judul widget Finance di Overview dan rentang "This month/Last month" Insights kini mengikuti "hari ini".
9. Slice berikutnya: Agenda ke Supabase (tabel sudah ada, bukan bagian slice 2); utang/tabungan butuh repository + UI; adapter Notion untuk Tugas/Inbox/Knowledge/Growth (+ tautan goal↔tugas lewat `goal_task_links`); job backup. Slice 2 sudah selesai (lihat `docs/DATA-ARCHITECTURE.md` §6.2.2).
10. Hibrida saat `DATA_MODE=supabase`: tugas contoh yang menunjuk `goalId` contoh tidak tertaut ke goal nyata (tautan nyata menunggu adapter Notion); chip "Linked" pada goal hanya menampilkan tugas contoh yang kebetulan cocok (tidak ada di production). Menghapus habit di mode database = mengarsipkannya (riwayat check-in dipertahankan; tampil di "Archived habits").
11. Slice 2: riwayat goal dibaca/ditulis 200 entri terbaru; berat 30 / tidur 7 / olahraga 20 entri terbaru dibaca (baris lama tetap di DB). Log tidur dicatat pada tanggal HARI INI (antarmuka `HealthData.sleep` tidak membawa tanggal).

## Perbedaan dengan mockup

Lihat bagian pelaporan akhir pekerjaan; ringkas: kontrol dibesarkan ke ≥ 44 px (mockup 34–40 px di desktop); pindah menu memakai rute Next.js (bukan hash); berkas tidak diunduh (sama dengan mockup); toast "Selamat datang kembali" dan toast keluar tidak tampil karena login/logout memakai navigasi penuh; data tidak tersimpan antar muat ulang (sama dengan mockup, tata letak widget tetap disimpan di `localStorage`).
