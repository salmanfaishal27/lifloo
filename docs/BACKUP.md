# Backup mingguan terenkripsi (repo privat `lifloo-backup`)

Supabase Free tidak punya backup otomatis. Tanpa ini, data keuangan Anda hanya ada di satu tempat.

## Arsitektur

```
GitHub Actions (repo PRIVAT salmanfaishal27/lifloo-backup, tiap Minggu 20:00 UTC)
  1. checkout kode LIFLOO publik (ref tetap) ke subfolder
  2. npm ci ringan (hanya tsx + age-encryption)
  3. lifloo-src/lib/jobs/backup/cli.ts --dest local  (membaca Supabase REST dengan SUPABASE_SECRET_KEY)
  4. bundel gzip-JSON (manifest + 22 tabel) -> DIENKRIPSI age dengan kunci PUBLIK Anda (AGE_RECIPIENT)
  5. hanya berkas  backups/YYYY/lifloo-YYYY-MM-DD.age  yang di-commit ke repo privat (token bawaan GITHUB_TOKEN)
```

Teks polos tidak pernah ditulis ke disk, dicatat di log, atau di-commit. Job summary hanya berisi jumlah baris per tabel.

**Mengapa repo privat, bukan repo LIFLOO publik?** Repo publik tidak boleh memegang data maupun kunci server. Repo privat menyimpan `SUPABASE_SECRET_KEY` dan hanya Anda yang bisa mengubah workflow-nya. Kode backup tetap di repo publik (dapat diaudit), workflow privat memakainya pada ref yang dikunci.

**Mengapa age?** Format standar: berkas dapat dibuka dengan CLI `age` resmi tanpa kode LIFLOO sama sekali (tidak terkunci ke aplikasi).

## Langkah untuk pemilik (berurutan)

1. **Buat kunci** di komputer Anda (di folder repo LIFLOO setelah `npm install`):
   ```powershell
   node scripts/new-backup-key.mjs C:\Users\<anda>\lifloo-backup.agekey
   ```
   Skrip hanya mencetak kunci **publik** (`age1…`). Kunci **privat** ditulis ke berkas itu.
   Segera simpan isinya di **password manager** + satu salinan offline, lalu jauhkan dari folder proyek.
   Jangan pernah commit/kirim/tempel ke GitHub atau ke chat.
2. Di repo privat `lifloo-backup` → **Settings → Secrets and variables → Actions**:
   - tab **Secrets** → New repository secret: `SUPABASE_SECRET_KEY` = secret key Supabase Anda (Project Settings → API Keys).
   - tab **Variables** → New repository variable: `SUPABASE_URL` = `https://<ref>.supabase.co`, dan `AGE_RECIPIENT` = kunci publik `age1…` dari langkah 1.
3. Tab **Actions** → aktifkan (Enable) bila diminta.
4. **Prasyarat:** perubahan ini sudah ada di cabang `main` repo `lifloo` (workflow mengambil `main`).
5. Actions → **Weekly encrypted backup** → **Run workflow** (sekali, manual). Pastikan hijau dan muncul berkas `backups/<tahun>/lifloo-<tanggal>.age`.
6. **Uji pemulihan segera** (jangan tunggu darurat): unduh berkas `.age` dari repo privat, lalu
   ```powershell
   node scripts/verify-backup.mjs lifloo-2026-12-13.age --identity C:\Users\<anda>\lifloo-backup.agekey
   ```
   Skrip mendekripsi lokal dan hanya mencetak jumlah baris per tabel + rentang tanggal transaksi (tidak pernah isi baris).

Setelah itu workflow berjalan sendiri tiap Minggu. Cek sesekali tab Actions (GitHub mengirim email bila run gagal).

## Memulihkan data

1. Dekripsi dengan CLI `age` standar (atau skrip LIFLOO):
   ```
   age -d -i lifloo-backup.agekey -o bundle.json.gz lifloo-2026-12-13.age
   ```
2. `bundle.json.gz` adalah gzip dari JSON `{ manifest, tables }`. Alat pemulihan LIFLOO yang ada (`scripts/restore`, lihat `docs/BACKUP-RESTORE.md`) bekerja dari bundel ini; jalankan dengan `--dry-run` dulu.
3. Pulihkan ke proyek Supabase kosong/terpisah dulu bila ragu.

## Menaikkan versi kode backup

Workflow memakai input `ref` (bawaan `main`). Untuk mengunci ke commit tertentu, ganti nilai bawaan input `ref` di `.github/workflows/backup.yml` repo privat dengan SHA commit lengkap repo `lifloo` (Anda yang meninjau commit itu), lalu commit. Menaikkannya = mengganti SHA. Ref `main` mengikuti perubahan terbaru secara otomatis (lebih praktis, tetapi mempercayai apa pun yang masuk ke `main`).

## PERINGATAN: kehilangan kunci privat

**Kunci privat hilang = semua backup tidak bisa dibaca, selamanya.** Tidak ada cara memulihkan; saya/GitHub/Supabase tidak punya salinannya. Simpan di password manager **dan** satu salinan offline. Bila kunci bocor: buat pasangan baru (langkah 1), ganti variabel `AGE_RECIPIENT`, dan anggap backup lama terbaca oleh pihak yang memegang kunci lama.

## Batasan jujur

- **Snapshot mingguan**: data setelah backup terakhir (hingga 7 hari) tidak terlindungi. Jalankan manual (Run workflow) sebelum perubahan besar.
- **Riwayat git menyimpan setiap berkas terenkripsi** selamanya; repo membesar sedikit demi sedikit (tidak ada retensi/penghapusan otomatis). Keamanan bergantung pada kerahasiaan kunci privat dan keamanan akun GitHub Anda (aktifkan 2FA).
- **Tidak ada salinan di luar GitHub.** Bila akun GitHub hilang/terkunci, backup ikut hilang. Sesekali unduh salinan `backups/` ke tempat lain.
- Hanya tabel yang tercakup `lib/jobs/tables.ts` (bukan `backup_runs`, `owner_allowlist`, skema `auth`). Notion belum dicakup.
- Belum diuji terhadap Supabase asli maupun run Actions nyata saat dokumen ini ditulis; langkah 5–6 adalah pengujiannya.
- Aplikasi tidak bisa mengetahui apakah backup mingguan berjalan. Settings › Data hanya mengingatkan kapan terakhir Anda mengekspor manual (disimpan di perangkat ini).
- Kode lama tujuan Google Drive (`drive.ts`, `.github/workflows/backup.yml`, `BACKUP_ENABLED=false`) dibiarkan: gagal untuk selamanya karena service account tak punya kuota, tetapi tes retensi dan `run.ts` masih memakainya. Dapat dihapus di pekerjaan terpisah.
