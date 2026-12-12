# LIFLOO — Status Implementasi (UI) terhadap FRS

> Cabang `develop`. Tahap ini = **UI + data contoh + lapisan data tiruan**. Belum ada Notion, Google Sheets, atau data Supabase; autentikasi Google (Supabase) sudah dikodekan tetapi belum teruji di staging.
> Sumber FR: `docs/LIFLOO_Product_Foundation_v1.0.docx` (§4.2). Hanya FR prioritas **Must** yang dirinci di sini.

**Legenda:** ✅ UI sudah ada dan berfungsi terhadap data contoh · 🟡 UI ada tetapi perilakunya simulasi/sebagian · ⏳ belum (butuh backend/keputusan).
"Menunggu backend" = perilaku persisten/nyata yang baru bisa ada setelah adapter Notion/Sheets dan auth dibuat.

| FR | Ringkasan | UI | Catatan / menunggu backend |
|---|---|---|---|
| FR-AUTH-001 | Halaman login privat | 🟡 | `/login` dengan **Continue with Google** (kode siap; **perlu uji di staging**). Mode demo hanya `APP_ENV=development`. Lihat `docs/AUTH-SETUP.md`. |
| FR-AUTH-002 | Validasi kredensial sebelum akses | 🟡 | Google OAuth (PKCE) + allowlist satu email lewat hook DB. Terverifikasi di runtime Workers lokal sampai pengalihan ke Google; penukaran kode/allowlist **perlu uji di staging**. Form demo hanya di development. |
| FR-AUTH-003 | Logout & akhiri sesi | 🟡 | `POST /auth/signout` mengakhiri sesi Supabase dan menghapus cookie; perlu uji di staging. |
| FR-AUTH-005 | Akses data hanya untuk pemilik | 🟡 | `middleware.ts` menyegarkan & memvalidasi sesi (`getClaims`) untuk semua rute; fail closed bila konfigurasi salah. Data masih memory (adapter Supabase belum ada); pemeriksaan ulang di server action: `lib/auth/session.ts`. |
| FR-DASH-001 | Ringkasan aktivitas tanggal terpilih | ✅ | Widget Monthly Grid + Radar Hari Ini. |
| FR-DASH-002 | Tugas prioritas / mendekati deadline | ✅ | Widget Tugas Prioritas. |
| FR-DASH-003 | Ringkasan pemasukan, pengeluaran, saldo | ✅ | Widget Ringkasan Keuangan (dihitung dari transaksi). |
| FR-DASH-004 | Progres kebiasaan periode berjalan | ✅ | Widget Habit Streaks (check-in langsung dari Overview). |
| FR-DASH-005 | Tujuan aktif & progres | ✅ | Widget Tujuan Aktif. |
| FR-FIN-001 | Buat/ubah/arsipkan akun | ✅ | Persisten menunggu adapter Sheets. |
| FR-FIN-002 | Catat pemasukan & pengeluaran | ✅ | Tab Transaksi + Catat cepat. |
| FR-FIN-003 | Transfer antar-akun, bukan pemasukan/pengeluaran | ✅ | Dihitung benar (ada tes). Penulisan dua baris atomik di Sheets (DATA-ARCHITECTURE §5.1) menunggu adapter. |
| FR-FIN-004 | Tanggal, nominal, akun, jenis, kategori valid | ✅ | Validasi di dialog; pesan galat per isian. |
| FR-FIN-005 | Kelola kategori & subkategori | ✅ | Tambah/hapus; kategori yang dipakai tidak bisa dihapus. |
| FR-FIN-006 | Filter transaksi (periode, akun, jenis, kategori) | ✅ | Plus pencarian teks. |
| FR-FIN-007 | Saldo dari saldo awal + transaksi | ✅ | `accountBalance` (dites). |
| FR-FIN-008 | Anggaran per kategori & periode | ✅ | Periode terkunci Des 2026 di UI (selektor periode belum ada). |
| FR-FIN-009 | Realisasi vs anggaran | ✅ | Aman <80 / Hampir habis 80–100 / Melebihi >100 (dites); teks + ikon. |
| FR-FIN-012 | Ringkasan arus kas per periode | ✅ | Grafik batang per minggu pada bulan berjalan; ringkasan per periode juga di Insights. Tab **Financial Health** di Finance menambah pembacaan arus kas sebagai *savings rate* 30 hari bergulir (transfer tidak dihitung). |
| FR-FIN-013 | Cegah nominal tidak valid/negatif | ✅ | Nominal ≤ 0 atau bukan angka ditolak; Transfer memeriksa saldo akun asal. |
| (fitur baru) Financial Health | Status kesehatan keuangan, 8 indikator, 15 aturan saran, ambang dapat diubah | ✅ | Mockup CPgYwXv4wo4DpzamXWrNmN disetujui pemilik. Fungsi murni di `lib/domain/financial-health/` (≈180 tes Vitest), tab **Financial Health** di Finance, kartu ringkas di Overview (juga di Layout), tautan di Finance › Summary, Settings › Financial health (ambang + validasi + reset). Tanpa AI (slot AI nonaktif). Rincian: `docs/FINANCIAL-HEALTH.md`. Menunggu backend: ambang kini ikut data contoh (hilang saat muat ulang, seperti pengaturan lain); snooze/dismiss tersimpan per perangkat (localStorage) lewat `DismissalRepository`. |
| FR-TASK-001 | Buat/ubah/selesaikan/hapus tugas | ✅ | Persisten menunggu adapter Notion. |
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
| FR-EXP-001 | Ekspor data inti CSV/JSON | 🟡 | Pratinjau + "Salin isi file" untuk transaksi, tugas, habit, tujuan, jurnal. **Belum mengunduh berkas.** |
| FR-BKP-001 | Mekanisme backup | 🟡 | Daftar & tombol "Buat backup" bersifat simulasi (hanya menambah catatan). Backup nyata MINGGUAN ke Drive + keep-alive harian (DATA-ARCHITECTURE §8) menunggu backend. Migrasi SQL Supabase sudah ada di `supabase/` (diuji PGlite; belum di proyek nyata). |
| FR-BKP-002 | Prosedur restore & validasi | 🟡 | Alur validasi + konfirmasi ada, termasuk validasi struktur berkas `.json`; **tidak menimpa data** sungguhan. |

## Yang menunggu backend / keputusan pemilik

1. **Autentikasi nyata** (Google Sign-In satu email, sesi server bertanda tangan, cookie httpOnly) dan penegakan akses di route handler.
2. **Adapter Notion** (tugas, inbox, proyek; jurnal & knowledge bila usulan disetujui) dan **adapter Google Sheets** (keuangan; habit & goals bila disetujui) di `lib/adapters/*`, dipilih di `lib/container.ts`.
3. Persistensi nyata untuk seluruh mutasi (kini hilang saat muat ulang), rekonsiliasi transfer dua baris, idempotensi, penanganan kuota/rate-limit (DATA-ARCHITECTURE §5–6).
4. Backup/restore/ekspor berkas yang nyata (unduh, snapshot terjadwal).
5. Keputusan terbuka di DATA-ARCHITECTURE §11.1 (penyimpanan modul lain, auth final, hosting).
6. PWA (manifest, service worker, ikon) — belum dibuat.
7. Financial Health: pindahkan snooze/dismiss saran dan ambang ke database (tabel/`app_settings` kunci `financeHealth`) dengan adapter baru; antarmuka `DismissalRepository` dan UI tidak berubah. Kolom Supabase baru (`accounts.purpose`, `categories.is_essential/is_fixed/is_debt`) ada di migrasi `20261212020000` (belum dijalankan di proyek nyata).
8. "Hari ini" pada data contoh dikunci ke 12 Des 2026; beralih ke jam nyata Asia/Jakarta (`todayInJakarta`) saat data nyata dipakai.

## Perbedaan dengan mockup

Lihat bagian pelaporan akhir pekerjaan; ringkas: kontrol dibesarkan ke ≥ 44 px (mockup 34–40 px di desktop); pindah menu memakai rute Next.js (bukan hash); berkas tidak diunduh (sama dengan mockup); toast "Selamat datang kembali" dan toast keluar tidak tampil karena login/logout memakai navigasi penuh; data tidak tersimpan antar muat ulang (sama dengan mockup, tata letak widget tetap disimpan di `localStorage`).
