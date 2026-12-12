# LIFLOO — Uji manual Finance + Settings terhadap Supabase nyata

> Untuk **pemilik**. Dikerjakan SETELAH `DATA_MODE=supabase` diisi dan deploy selesai (lihat `docs/DEPLOYMENT.md` §3.1).
> Tujuan: membuktikan hal-hal yang **tidak bisa dibuktikan tes otomatis** karena memakai klien Supabase palsu:
> RLS dengan JWT nyata, RPC `record_transfer`/`archive_transfer`, perilaku PostgREST, dan data benar-benar tersimpan.
> Aman dilakukan di production: tidak ada langkah destruktif; semua yang dibuat bisa diarsipkan dari UI.
> Catatan: halaman selain **Finance** dan **Settings** tetap menampilkan DATA CONTOH (banner biru menyebutkannya) — itu normal.

## 0. Sebelum mulai
- Anda sudah bisa login dengan Google. Buka `/finance`.
- Pada database kosong tampil panel **Set up Finance** dan tidak ada galat. Bila tampil halaman galat, catat teksnya dan berhenti (lihat §9).

## 1. Isi awal (sekali)
1. Klik **Create default categories**. Harapan: toast "Created 10 categories and a Cash account"; panel hilang.
2. Tab **Categories**: ada 10 kategori (7 pengeluaran, 3 pemasukan) dengan subkategori. Tab **Accounts**: satu akun **Cash**, saldo Rp 0.
3. Muat ulang halaman (F5): kategori dan akun tetap ada. Klik tombol itu lagi bila muncul lagi — tidak boleh menggandakan (hanya bila panel masih tampil).

## 2. Akun
1. **Accounts → Add account**: nama `Test Bank`, jenis Bank, saldo awal `1000000`. Simpan.
2. Harapan: kartu **Test Bank**, saldo Rp 1,000,000. Muat ulang → tetap ada.
3. Tambah akun bernama `test bank` (huruf kecil). Harapan: ditolak ("already in use"/bentrok), tidak ada akun ganda.

## 3. Catat pengeluaran & pemasukan
1. **Transaction** → Expense `150000`, akun Test Bank, kategori Food & Drink › Groceries, catatan `Smoke test`. Simpan.
2. Harapan: toast menyebut saldo baru **Rp 850,000**; transaksi muncul di tab **Transactions**.
3. **Transaction** → Income `500000`, akun Test Bank, kategori Salary. Saldo menjadi **Rp 1,350,000**.
4. Muat ulang: kedua transaksi dan saldo **sama**.
5. Edit transaksi pengeluaran (ubah nominal ke `100000`): saldo menjadi Rp 1,400,000 setelah muat ulang.

## 4. Transfer
1. **Transfer**: dari Test Bank ke Cash, `300000`. Simpan.
2. Harapan: SATU baris transfer di Transactions (ikon ⇄, "not income/expense"). Saldo Test Bank turun Rp 300,000, Cash naik Rp 300,000, **total saldo tidak berubah**. Income/Expense bulan ini **tidak** berubah.
3. Muat ulang: tetap sama.
4. Klik dua kali cepat **Save transfer** pada transfer baru `10000` (uji klik ganda): hanya **satu** transfer Rp 10,000 yang tercatat.
5. Hapus (ikon tempat sampah) transfer Rp 300,000 → konfirmasi. Harapan: saldo kedua akun kembali; transfer hilang dari daftar; muat ulang → tetap hilang.
6. Tambah transfer dengan nominal melebihi saldo asal: ditolak di formulir ("Insufficient balance").

## 5. Anggaran & kategori
1. **Budgets → Set budget**: Food & Drink `2000000` untuk bulan berjalan. Harapan: realisasi menghitung pengeluaran Food & Drink; status On track.
2. Ubah anggaran yang sama menjadi `100000`: tetap **satu** baris (bukan dua); status berubah sesuai pengeluaran.
3. **Categories**: tambah kategori `Gifts`, tambah subkategori, centang/tak-centang flag Essential/Fixed/Debt, muat ulang: flag tersimpan.
4. Hapus kategori yang **dipakai** transaksi: ditolak dengan pesan. Hapus kategori `Gifts` (tak dipakai): berhasil.

## 6. Settings & Financial Health
1. **Settings › Financial health**: ubah satu ambang (mis. savings rate on-track dari 20 ke 25) → Save. Muat ulang: nilai **tetap 25**.
2. **Settings › Preferences**: ubah format tanggal ke ISO; muat ulang: tetap ISO di seluruh tampilan.
3. Ambang tidak valid (mis. angka negatif): ditolak di formulir; tidak ada yang berubah.

## 7. Keamanan & sesi (RLS/auth)
1. Buka tab pribadi (tanpa login), buka `https://<domain>/api/v1/finance/snapshot`: harus **401** (JSON, bukan data) atau dialihkan ke login. Tidak boleh ada data.
2. Logout lalu kembali ke `/finance`: dialihkan ke login.
3. (Opsional, butuh akun Google kedua) login dengan akun yang **tidak** ada di allowlist: ditolak oleh hook, tidak ada sesi.
4. Setelah sesi berakhir (tunggu/hapus cookie) lalu klik Save di dialog: tampil pesan "session has expired… nothing was saved" dan diarahkan ke login — bukan "saved".

## 8. Kegagalan harus terlihat
1. Matikan koneksi internet (mode pesawat), klik Save pada transaksi: dialog **tetap terbuka** dengan "Not saved. Could not reach the server…". Nyalakan lagi dan Save: berhasil, **satu** transaksi.

## 9. Bila ada yang gagal
Catat: langkah, teks galat yang tampil, waktu (WIB). Lihat log Worker: Cloudflare → Workers → `lifloo` → Logs (`[db] … failed (code …)` hanya berisi kode, tanpa data). Cek di Supabase → Table editor bahwa `transactions` memiliki dua baris untuk satu transfer (`transfer_group_id` sama) dan `owner_id` = id Anda.
Untuk kembali ke data contoh: hapus variabel `DATA_MODE` dari GitHub Environment dan deploy ulang (data di database tidak dihapus).

## Matriks: apa yang diuji di mana
| Hal | Tes otomatis (CI) | Perlu uji manual ini |
|---|---|---|
| Pemetaan baris↔domain, saldo, transfer satu transaksi, validasi, kode error, idempotensi di sisi aplikasi | ya (klien Supabase palsu) | — |
| 401 tanpa sesi, 403 origin asing, 400 input salah, 413/415 | ya (route handler) | §7 |
| Constraint/trigger/RPC SQL, RLS di PGlite | ya (`npm run test:db`, PGlite) | — |
| RLS dengan JWT nyata & hook allowlist | tidak | §7 |
| RPC `record_transfer`/`archive_transfer` lewat PostgREST | tidak | §4 |
| Paginasi > 1000 baris pada PostgREST asli, kecepatan < 3 detik | sebagian (palsu) | muat ulang terasa cepat |
| Cookie sesi Supabase di Workers untuk `/api/v1` | tidak | §3, §7 |
