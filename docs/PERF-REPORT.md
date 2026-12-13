# LIFLOO — Laporan performa: Error 1102 pada rute data

Cabang `develop`. Status: kode + tes selesai; **perilaku nyata di Cloudflare belum terbukti** (lihat "Belum teruji").

## Masalah
Setiap halaman di `app/(app)/layout.tsx` memanggil `loadServerSnapshot()` yang memuat SEMUA transaksi (4.406 baris untuk pemilik)
lalu menanamkannya ke payload hidrasi `AppProvider`. Dampak per permintaan: 5 request PostgREST berurutan (1000 baris/halaman),
pemetaan 4.4k baris, serialisasi RSC ±1 MB, SSR komponen klien (Financial Health, Overview, dll.) di Worker → HTML ±1,5 MB.
Permintaan beruntun menghabiskan batas CPU/memori Worker → Error 1102.

## Pengukuran (`lib/perf/snapshot-perf.test.ts`, data sintetis 4.396 transaksi, 3 akun, 3 habit × 60 hari, fake Supabase)
| Metrik | Sebelum | Sesudah | Catatan |
|---|---|---|---|
| Transaksi di snapshot | 4.396 | 380 | jendela 150 hari |
| JSON snapshot | 1.009.041 B | 105.261 B | **−89,6%** |
| Bagian transaksi | 989.338 B (98%) | 85.466 B | penyumbang terbesar = transaksi |
| Check-in (3 habit × 60 hari) | 17.281 B | 17.281 B | jendela 430 hari belum memotong apa pun pada data ini |
| `loadSnapshot` (pemetaan, fake in-memory) | 15 ms | 7 ms | tidak mencakup jaringan |
| `buildFinancialHealth` | 2,09 ms | 0,90 ms | dijalankan juga di SSR |
| `totalBalance` | 0,13 ms | 0,03 ms | |
| Request PostgREST untuk transaksi | 5 berurutan (1000 baris) | 1 (jendela) + 1 (`limit 1` tanggal tertua) + 1 (view saldo), paralel | |
| HTML tiap halaman (produksi) | ±1,5 MB (terukur pemilik) | **belum diukur** (perkiraan ±0,2 MB) | tunggu deploy |

Angka waktu berasal dari fake in-memory (bukan PostgREST/Worker): hanya perbandingan relatif, bukan prediksi latensi nyata.
Penyumbang utama adalah **ukuran/jumlah baris transaksi**, bukan algoritma domain (domain < 3 ms).

## Keputusan jendela
- `SNAPSHOT_WINDOW_DAYS = 150` (`lib/domain/history.ts`). Lookback terpanjang di domain: Financial Health memakai awal bulan ke-3 sebelumnya
  (maks ±123 hari) untuk rata-rata pengeluaran, bulan lalu untuk pembanding, 30 hari bergulir; Overview/Anggaran/Insights memakai bulan ini & bulan lalu.
  Margin ±27 hari.
- `CHECKIN_WINDOW_DAYS = 430`: `streak()` hanya memeriksa 400 hari ke belakang → hasil identik (diuji dengan 450 hari check-in).
- **Saldo tetap benar**: saldo sebenarnya dibaca dari view `v_account_balances` (agregasi di database), lalu `openingBalance` akun
  dikoreksi = saldo sekarang − efek transaksi dalam jendela. `accountBalance(akun, txJendela)` di UI sama persis dengan database.
  Saldo awal asli disimpan di `Account.trueOpeningBalance`; **form Edit Akun memakainya** (kalau tidak, menyimpan akan menulis saldo terkoreksi ke database).
- Transfer = dua baris dengan `tx_date` sama → jendela berbasis tanggal tidak pernah memotong satu sisi (diuji).
- `Snapshot.history = { windowStart, truncated, firstTxDate }`. `firstTxDate` (tanggal tertua sebenarnya) dipakai `buildHealthFacts` agar
  `historyDays` dan cakupan bulan rata-rata tidak berubah. Label akun menampilkan "Balance before <tanggal>" bila terpotong.
- `loadSnapshot(repos, { windowStart, checkinsSince })`: tanpa opsi = perilaku lama (mode memory/tes). Refresh klien memakai jendela yang sama
  (adapter HTTP → `GET /api/v1/finance/snapshot?since=` dan `/life/snapshot?checkinsSince=`).

## Riwayat lama: `GET /api/v1/transactions`
Query: `from`, `to` (YYYY-MM-DD), `limit` (1–500, default 100), `cursor` (offset buram), plus `accountId`, `kind`, `category`.
Query ketat (kunci tak dikenal/ganda → 400), 401 tanpa sesi, `Cache-Control: no-store, private`, owner-scoped lewat sesi + RLS (tanpa service role).
Satu transfer = satu item (baris `in` dikecualikan, atau pasangan dilengkapi saat filter akun). UI: tab Finance › Transactions beralih ke API bila
periode menjangkau sebelum `windowStart` ("All periods" atau bulan lama): loading, Load more, kosong, error + Try again; total/pencarian
diberi label "loaded so far" selama masih ada halaman berikutnya. Pencarian teks pada riwayat lama hanya mencakup data yang sudah dimuat.

## Pengurangan lain
- `prefetch={false}` pada semua `<Link>` (sidebar, bottom nav, tautan di halaman) agar tidak ada permintaan paralel diam-diam ke rute berat.
- Insights: peringatan bila rentang kustom dimulai sebelum `windowStart` (angka Finance tidak lengkap).
- Chip sumber Financial Health: "N transactions since <tanggal>" bila terpotong. Hapus kategori: pesan menyebut pemeriksaan riwayat lama (server tetap menolak bila dipakai).

## Tes
Vitest: kesetaraan saldo jendela vs penuh (properti acak 200 dunia), transfer tidak terpotong, kontrak 3 adapter (memory/Supabase fake/HTTP→API),
route API (401, validasi, paginasi, owner-scoped, `no-store`), kesetaraan Financial Health + ringkasan bulanan + pengeluaran per kategori (anggaran) + saldo
untuk 9 nilai "today", kesetaraan streak, anggaran ukuran (<150 KB, >85% lebih kecil).

## Batasan (jujur)
- Header search (Ctrl+K) dan hitungan "transaksi" di beberapa widget hanya mencakup jendela.
- Insights rentang kustom > 150 hari lalu: angka Finance parsial (ada peringatan, belum ada pemuatan otomatis dari API).
- Paginasi memakai offset: bila data berubah di antara halaman, bisa ada item bergeser (UI membuang duplikat per id).
- Saldo dibaca dari dua kueri (jendela + view) tanpa transaksi database: bila ada tulis di antara keduanya (satu pengguna), selisih sesaat mungkin; refresh berikutnya benar.
- Fake Supabase tidak membuktikan perilaku PostgREST nyata (sintaks `.or(...)`, `max_rows`), RLS, atau performa.

## Belum teruji (wajib setelah deploy)
1. Ukuran HTML nyata (target < ±300 KB) dan waktu respons halaman di Cloudflare.
2. **Target: 10 permintaan beruntun, jarak 2 detik, ke /overview, /finance, /habits, /goals tanpa 1102.** Hanya bisa dibuktikan di Cloudflare.
3. Kueri `.or("transfer_direction.is.null,transfer_direction.eq.out")` dan `v_account_balances` lewat PostgREST asli (staging).
4. Bila 1102 masih muncul: kandidat berikutnya — jangan SSR komponen berat (Financial Health) di server, atau kirim ringkasan saja.

## Usulan indeks
Tidak perlu migrasi baru: `tx_owner_date (owner_id, tx_date desc)`, `tx_account_date`, `tx_category_date`, `habit_checkins_date` sudah menutup kueri jendela/halaman.
