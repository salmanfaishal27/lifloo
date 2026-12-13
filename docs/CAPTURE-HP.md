# LIFLOO — Catat cepat dari HP (tanpa membuka website)

Satu ketukan di HP: pilih jenis, nominal, akun, kategori, catatan → transaksi langsung masuk database dan HP
menampilkan saldo akun terbaru. Tidak perlu login, tidak perlu membuka LIFLOO.

## Cara kerja

```
iPhone Shortcut ──HTTPS POST──▶ Supabase /rest/v1/rpc/capture_transaction ──▶ tabel transactions
   (token + data)                  (fungsi database, hak paling minimum)
```

Tidak ada server/Worker LIFLOO di tengah dan **kunci service-role tidak dipakai**. HP memanggil satu fungsi database
bernama `capture_transaction` memakai kunci publishable (publik) ditambah **token** milik Anda.

## Keamanan

- Token (40 karakter acak) hanya ada di Shortcut HP Anda. Database hanya menyimpan **hash SHA-256**-nya.
- Fungsi hanya bisa **menambah** satu pengeluaran atau pemasukan untuk pemilik token. Ia tidak bisa membaca, mengubah,
  menghapus, membuat transfer, atau menyentuh tabel lain.
- Batas: nominal ≤ Rp 100.000.000; tanggal 45 hari terakhir sampai besok; 60 catatan per 10 menit per token.
- Setiap catatan dari HP berakhiran **"· HP"** sehingga mudah dikenali dan dirapikan di tab Transactions.
- Pesan galat berbahasa Inggris. `p_kind` toleran: spasi dan huruf besar/kecil diabaikan, `pengeluaran`/`pemasukan` juga diterima.
- Token salah ditolak dengan jeda 1 detik. Kategori tak dikenal jatuh ke **Uncategorized** (pengeluaran) atau
  **Other** (pemasukan); akun harus ada (nama persis atau awalan yang unik).
- Bila token bocor atau HP hilang: cabut dengan satu perintah SQL (di bawah). Paling buruk yang bisa dilakukan
  penyerang sebelum dicabut adalah menambah transaksi palsu yang terlihat jelas dan bisa diarsipkan.
- Jangan membagikan Shortcut-nya (token tertanam di dalamnya).

## Pemasangan (sekali)

1. **Terapkan migrasi.** Supabase → SQL Editor → tempel seluruh isi
   `supabase/migrations/20261213000000_phone_capture.sql` → Run. (Aman diulang; tidak mengubah data yang ada.)
2. **Buat token di komputer Anda:**
   ```powershell
   node scripts/new-capture-token.mjs iphone
   ```
   Skrip mencetak **token** dan sebuah **SQL**. Jalankan SQL itu di SQL Editor (hanya hash yang masuk database).
   Salin token ke Shortcut pada langkah berikut; jangan tempel ke chat atau repo.
3. **Buat Shortcut di iPhone** (aplikasi Pintasan/Shortcuts) dengan aksi berikut, berurutan:
   1. **Ask for Input** (Number): "Nominal" → variabel `Nominal`.
   2. **Choose from Menu** "Jenis": `expense` / `income` → variabel `Jenis`.
   3. **Choose from List** "Akun": `BRI`, `BCA`, `Jago - Main Pocket` → variabel `Akun`.
   4. **Choose from List** "Kategori" (pengeluaran): `Food & Drink`, `Transport`, `Bills`, `Entertainment`,
      `Shopping`, `Health`, `Debt & Installments`, `Uncategorized` (untuk pemasukan: `Salary`, `Freelance`, `Other`;
      bisa dibuat dua cabang menu) → variabel `Kategori`.
   5. **Ask for Input** (Text): "Catatan" → variabel `Catatan`.
   6. **Get Contents of URL**:
      - URL: `https://tgwjtcjfthlzlssntaki.supabase.co/rest/v1/rpc/capture_transaction`
      - Method: **POST**
      - Headers: `apikey` = kunci publishable proyek (nilai `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, yang `sb_publishable_…`),
        `Content-Type` = `application/json`
      - Request Body: **JSON** dengan kunci `p_token` (token Anda), `p_kind` (`Jenis`), `p_amount` (`Nominal`, tipe
        Number), `p_account` (`Akun`), `p_category` (`Kategori`), `p_note` (`Catatan`).
        Opsional: `p_date` (format `YYYY-MM-DD`) bila ingin selain hari ini.
   7. **Get Dictionary from Input** → **Show Notification**. Sukses: tampilkan "Tercatat Rp `amount` di `account`,
      saldo Rp `balance_after`". Gagal: respons berisi `message` (mis. "Invalid token.") — tampilkan itu.
   8. Beri nama (mis. "Catat uang") → **Add to Home Screen**; atau pasang di **Action Button / Back Tap** (Settings →
      Accessibility → Touch → Back Tap) untuk satu ketukan.

   Pengguna Android: aplikasi **HTTP Shortcuts** dengan permintaan yang sama.

## Uji cepat

Dari komputer (PowerShell), ganti `TOKEN` dan kunci publishable; harus mengembalikan JSON dengan `"ok": true`:

```powershell
$h = @{ apikey = "sb_publishable_…"; "Content-Type" = "application/json" }
$b = @{ p_token = "TOKEN"; p_kind = "expense"; p_amount = 1000; p_account = "BCA"; p_category = "Uncategorized"; p_note = "uji" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://tgwjtcjfthlzlssntaki.supabase.co/rest/v1/rpc/capture_transaction" -Headers $h -Body $b
```

Hapus transaksi uji itu di LIFLOO (tab Transactions) setelahnya.

## Mencabut token

```sql
update public.capture_tokens set revoked_at = now() where label = 'iphone' and revoked_at is null;
```

Buat token baru dengan `node scripts/new-capture-token.mjs iphone2` dan perbarui Shortcut.

## Batasan

- Hanya pemasukan dan pengeluaran. **Transfer antar akun** tetap dari aplikasi (memakai fungsi atomik terpisah).
- Daftar akun dan kategori di Shortcut ditulis manual; kalau Anda menambah akun/kategori baru, tambahkan juga di Shortcut.
- Teruji di PGlite (38 tes untuk fitur ini); **belum diuji terhadap Supabase nyata** sampai migrasi diterapkan dan uji cepat di atas dijalankan.
