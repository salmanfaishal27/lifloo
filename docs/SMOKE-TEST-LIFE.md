# LIFLOO — Uji manual slice 2 (Habits, Goals, Journal, Health, Commitments, Assets, Insights) terhadap Supabase nyata

> Untuk **pemilik**. Dikerjakan SETELAH deploy slice 2 selesai dan `DATA_MODE=supabase` aktif (sama dengan slice 1; **tidak ada variabel baru dan tidak ada migrasi baru** — 10 migrasi yang sudah diterapkan cukup).
> Tujuan: membuktikan hal yang **tidak bisa dibuktikan tes otomatis** (klien Supabase palsu + PGlite): RLS dengan JWT nyata, perilaku PostgREST untuk tipe `smallint[]`/`text[]`/`numeric`/`timestamptz`, dan data benar-benar tersimpan.
> Aman di production: tidak ada langkah destruktif; semua yang dibuat bisa diarsipkan. Modul yang MASIH data contoh (banner biru "Sample data"): **Activities, Knowledge, Growth** — itu normal. Overview menampilkan banner "Partly sample data" (widget tugas/inbox/agenda/link adalah contoh).
> Untuk Finance/Settings lihat `docs/SMOKE-TEST-FINANCE.md`.

## 0. Sebelum mulai
- Login dengan Google. Buka `/habits`, `/goals`, `/journal`, `/health`, `/assets`, `/commitments`, `/insights` satu per satu.
- Pada database kosong **setiap halaman** menampilkan keadaan kosong yang jelas dengan tombol buat pertama (mis. "Create your first habit"), **tanpa data contoh** dan tanpa halaman galat. Bila tampil halaman galat, catat teksnya dan berhenti (§9).

## 1. Habits (`/habits`)
1. **Create your first habit**: nama `Test Run`, Type Build, Schedule Every day, Target `30 min`. Simpan → kartu muncul, streak 0.
2. **Check-in** untuk **Today** (isi catatan `ok`) → toast menyebut jam Jakarta saat ini dan "streak: 1 days". Kartu menampilkan check-in hari ini.
3. Pilih tanggal kemarin di pemilih tanggal, check-in lagi → streak 2.
4. **Muat ulang (F5)**: habit, kedua check-in, streak 2, adherence 7 hari **sama**. Catatan "ok" tetap ada.
5. Klik **Check-in** hari ini sekali lagi (tombol kini "Checked in · Undo"): tidak ada check-in ganda. Klik **Undo** → check-in hari ini hilang, streak 1; muat ulang → tetap hilang.
6. Edit habit (ubah jadwal ke Specific days): tersimpan setelah muat ulang.
7. **Archive** habit → pindah ke "Archived habits"; **Reactivate** → kembali. Muat ulang: status sama.
8. Overview: widget **Habit Streaks** mencantumkan habit; klik untuk check-in dan undo (hasil sama dengan halaman Habits).
9. (Opsional) Tombol **Delete** pada habit: pada mode database ini hanya **mengarsipkan** (riwayat check-in dipertahankan) — habit muncul di "Archived habits". Itu disengaja.

## 2. Goals (`/goals`)
1. **Create your first goal**: nama `Test Goal`, Success measure **Milestones completed**, tanggal target apa saja di masa depan. Simpan. Panel kanan menampilkan "No milestones yet" dan riwayat "Goal created".
2. **+ Milestone** `Langkah 1` dan `Langkah 2` → progres 0%.
3. Centang `Langkah 1` → progres **50%**, riwayat bertambah ("Milestone … done"), tanggal selesai = hari ini.
4. **Muat ulang**: goal, dua milestone, `Langkah 1` selesai, progres 50%, riwayat **sama** dan urut terbaru dulu.
5. Edit nama milestone; buka-ulang (uncheck) `Langkah 1` → progres 0%; hapus (ikon tempat sampah) `Langkah 2` → hilang setelah muat ulang (diarsipkan di database; riwayat goal tidak berkurang).
6. Goal kedua dengan **Measured value** (target `100`, unit `km`, current `10`) → progres 10%. **Update current value** ke `55.5` → 56%; muat ulang tetap.
7. Ubah **Status** goal menjadi Paused: riwayat mencatat "Status changed to Paused"; muat ulang tetap.
8. Overview: widget **Active goals** hanya memuat goal berstatus Active. Hapus goal uji → hilang dari daftar (diarsipkan).

## 3. Journal (`/journal`)
1. **Write your first entry**: tanggal hari ini, judul `Tes`, isi `Hari ini mencoba proposal baru`, mood 4, tag `work, win`. Simpan.
2. **Muat ulang**: entri sama (mood 4, tag `work` dan `win`).
3. Klik dua kali cepat **Save** saat membuat entri baru: hanya **satu** entri.
4. Tulis entri kedua tanpa mood dan tanpa judul → tampil "(untitled)".
5. Cari `PROPOSAL` (huruf besar) → entri pertama saja. Filter tag `win` → entri pertama. Filter mood 4 → entri pertama.
6. Edit entri (ubah isi), muat ulang: tersimpan. Hapus entri kedua → hilang setelah muat ulang (diarsipkan).

## 4. Health (`/health`)
1. Database kosong: kartu statistik menampilkan "–" dan ada tombol **Log your first entry**; tidak ada galat/NaN.
2. **Log**: Weight `70.5`, tanggal kemarin → "Latest weight 70.5 kg". Log Weight `70.1` hari ini → grafik 2 titik, "70.1 kg".
3. **Log**: Sleep `7`, lalu sekali lagi Sleep `7` (nilai sama berturut-turut) → grafik tidur 2 batang (tidak ada yang hilang).
4. **Log**: Exercise `30` → "Recent exercise" mencantumkan Workout 30 min; "Exercise this week" = 1 session.
5. **+250 ml** tiga kali → Water today **0.75 / 2.5 L**.
6. **Muat ulang**: semua angka **sama**. (Catatan: tidur dicatat pada tanggal hari ini.)
7. Kembali besok: "Water today" mulai dari 0 (air dihitung per hari).

## 5. Commitments (`/commitments`)
1. Kosong: ada tombol **Add your first bill**. Tambah `Internet`, `385000`, jatuh tempo 7 hari lagi, Monthly.
2. **Mark as paid** → status Paid dan tanggal bayar hari ini; muat ulang tetap. **Undo payment** → kembali.
3. Overview: tagihan belum bayar muncul di widget Upcoming. (Bills ada di tabel yang sama dengan Finance; tidak ada data ganda.)

## 6. Assets (`/assets`)
1. Kosong: ada tombol **Add your first asset**. Tambah `Laptop`, tanggal beli, harga `15000000`, garansi sampai tanggal di masa depan, estimated value `9000000`, next service date + deskripsi.
2. Kartu: "Under warranty", nilai Rp 9,000,000, "Next service: <deskripsi>". Total estimated value benar.
3. **Edit**: ubah tanggal service ke kemarin → badge "Overdue since …". Kosongkan tanggal service → "Not scheduled". Muat ulang: tersimpan.
4. **Archive** → hilang dari daftar (rekaman tetap di database).

## 7. Insights (`/insights`)
1. Dengan data di atas, **This month** memakai bulan berjalan (bukan Desember 2026 tetap): Habits menampilkan adherence; Goals menampilkan goal Active dan milestone selesai bulan ini; Journal menampilkan jumlah entri dan rata-rata mood (mis. `4.0 / 5` bila hanya mood 4).
2. Hapus centang sumber data satu per satu: bagian terkait hilang; semua tercentang kembali → muncul lagi. Rentang kustom yang terbalik (mulai > selesai) menampilkan peringatan.
3. Bagian **Tasks** memakai data contoh (tugas milik Notion; belum tersambung) — normal. Bagian Finance memakai transaksi nyata.
4. Database kosong (sebelum §1–6): setiap bagian menampilkan "–"/0 tanpa galat.

## 8. Keamanan, sesi, kegagalan
1. Tab pribadi (tanpa login): buka `https://<domain>/api/v1/life/snapshot` → **401** JSON (bukan data) atau dialihkan ke login.
2. Setelah sesi berakhir (hapus cookie) lalu klik Save di dialog Habit/Journal: pesan "session has expired… nothing was saved" lalu diarahkan ke login.
3. Mode pesawat → Save entri jurnal: dialog **tetap terbuka** "Not saved. Could not reach the server…". Nyalakan lagi lalu Save: **satu** entri (kunci idempotensi).
4. Cek di Supabase → Table editor: `habit_checkins` satu baris per habit+tanggal, `owner_id` = id Anda; `journal_entries.tags` berupa array; habit/entri yang "dihapus" berisi `archived_at` (tidak hilang).

## 9. Bila ada yang gagal
Catat: langkah, teks galat, waktu (WIB). Log Worker: Cloudflare → Workers → `lifloo` → Logs (`[db] … failed (code …)` hanya kode, tanpa data). Untuk kembali ke data contoh: hapus `DATA_MODE` dari GitHub Environment dan deploy ulang (data di database tidak dihapus).

## Matriks: apa yang diuji di mana
| Hal | Tes otomatis (CI) | Perlu uji manual ini |
|---|---|---|
| Pemetaan baris↔domain, streak/adherence/progres/mood (domain murni), idempotensi check-in & jurnal, arsip (tidak ada hapus keras riwayat), validasi, kode error | ya (kontrak memory/Supabase-palsu/HTTP→API) | — |
| 401 tanpa sesi, 403 origin asing, 400 input salah, 404/405/413/415/422 | ya (`lib/api/life.test.ts`) | §8 |
| Constraint/hak akses SQL untuk pola tulis adapter (array, numeric, timestamptz, DELETE keras ditolak) | ya (`npm run test:db`, PGlite) | — |
| RLS dengan JWT nyata, perilaku PostgREST untuk tipe array/numeric/timestamptz | tidak | §1–§6, §8 |
| Cookie sesi di Workers untuk `/api/v1/*` | tidak | §8 |
| Tampilan keadaan kosong (database kosong) | sebagian (kode; diperiksa di mode memory) | §0 |
