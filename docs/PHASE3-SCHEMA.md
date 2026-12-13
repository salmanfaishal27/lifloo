# PHASE 3A — Skema Activities, Agenda, Utang/Tabungan, Tagihan

Status: **DRAF untuk persetujuan pemilik. Belum diterapkan ke production.**
Berkas migrasi: [`supabase/migrations/20261215000000_activities_agenda.sql`](../supabase/migrations/20261215000000_activities_agenda.sql) (isi SQL tidak diulang di sini).
Tes: `npm run test:db` (PGlite) — 449 lulus (sebelumnya 348; +101), 0 gagal.

## 1. Ringkasan keputusan

| # | Topik | Keputusan | Alasan |
|---|-------|-----------|--------|
| 1 | Tugas | Tabel baru `tasks`, enum snake_case (`not_started/in_progress/done`, `high/medium/low`); adapter memetakan ke label UI ("Not started", …) | Pola sama dengan `habits.kind` (`build` ↔ `bangun`). |
| 2 | Subtugas | Tabel `task_subtasks` (bukan `parent_id`) | Subtugas hanya butuh judul/centang/urutan. `parent_id` membuat subtugas menjadi tugas penuh (tenggat, status, berulang) yang muncul di semua daftar dan butuh penjaga kedalaman. Tabel terpisah = pola `milestones`, tak ada kasus tepi. |
| 3 | Tautan goal | Cukup `tasks.goal_id` (FK komposit ke `goals`). `goal_task_links` **tidak dipakai** untuk tugas Supabase | Tipe domain `Task.goalId` hanya satu goal. `goal_task_links` menyimpan ID halaman **Notion** (kini tidak dipakai); memakainya lagi = dua sumber kebenaran. Tabel itu dibiarkan (tak diubah, dan akan kosong). |
| 4 | Berulang | Kolom sederhana di `tasks`: `recur_freq` (none/daily/weekly/monthly), `recur_interval`, `recur_days`, `recur_until`, `recur_source_id`. Tidak ada tabel aturan terpisah | Cakupan UI saat ini hanya Daily/Weekly/Monthly. Kejadian berikutnya dibuat **hanya saat selesai** (tidak ada penjadwal/cron). |
| 5 | Selesai berulang | RPC `complete_task(op_id, task_id)` | Atomik + idempoten (lihat §5). |
| 6 | Inbox | Tabel `inbox_items` + RPC tambahan `process_inbox_item` | Mengubah inbox → tugas harus atomik; tanpa RPC, percobaan ulang bisa menghasilkan dua tugas. RPC ini **tambahan di luar daftar permintaan**; mudah dibuang bila tak diinginkan. |
| 7 | Agenda | **Tidak ada perubahan.** `agenda_items` sudah memetakan `AgendaItem` (`date`, `time`, `title`, `done`; waktu NULL = seharian) | Tipe domain & UI tak punya waktu selesai/catatan. Kolom tambahan = spekulasi. Bisa ditambah nanti secara aditif. |
| 8 | Utang/tabungan | **Tidak ada perubahan skema.** Dokumentasi alur + dua celah (§6) | Tabel/view/constraint sudah cukup untuk repositori. |
| 9 | Tagihan berulang | RPC `pay_bill(op_id, bill_id, account_id, paid_on)` + view `v_bill_reminders`. **Tanpa kolom baru** di `bills` | Penerus memakai id turunan (`md5('lifloo:bill-next:'||id)::uuid`) + `ON CONFLICT DO NOTHING` = tepat satu penerus. |
| 10 | Top 3 / tautan favorit / fokus | Cukup `app_settings` (JSON) — **tanpa tabel** | Data kecil, satu pengguna, tanpa relasi yang perlu FK. Bentuk JSON di §7. |

Prinsip tabel baru (`tasks`, `task_subtasks`, `inbox_items`): `owner_id uuid not null default auth.uid()`, RLS aktif, tiga policy owner-only (select/insert/update; **tanpa delete**, hak DELETE tidak diberikan → hapus = `archived_at`), trigger `set_updated_at` + `forbid_owner_change`, FK komposit `(kolom, owner_id) → induk (id, owner_id)` sehingga tautan tidak bisa menunjuk milik pemilik lain, `anon` tanpa hak apa pun.

## 2. Tabel, kolom, constraint

**`tasks`** — `id`, `owner_id`, `title` (1–200 setelah trim), `description` (≤4000), `status`, `priority` (default `medium`), `area` (≤60), `start_date`, `due_date`, `goal_id`, `completed_at`, `recur_freq` (default `none`), `recur_interval` (1–365), `recur_days smallint[]` (0=Minggu…6), `recur_until`, `recur_source_id`, `created_at`, `updated_at`, `archived_at`.
- `unique (id, owner_id)` (target FK komposit); FK `tasks_goal_owner_fk` → `goals`; FK `tasks_recur_source_owner_fk` → `tasks` (self).
- CHECK: `tasks_done_consistent` (`status='done'` ⇔ `completed_at` terisi), `tasks_dates_order` (mulai ≤ tenggat), `tasks_recur_needs_due` (berulang wajib punya tenggat), `tasks_recur_days_weekly` (hari hanya untuk weekly dengan interval 1), `tasks_recur_until_ok` (`recur_until` ≥ tenggat dan hanya bila berulang).
- Trigger `tasks_sync_status_trg`: `completed_at` selalu mengikuti `status` (klien cukup mengubah status).
- Indeks: unik parsial `recur_source_id` (jaminan satu penerus), tugas aktif per tenggat (`owner_id, due_date` where tidak arsip & belum done), status+updated_at, `goal_id`.

**`task_subtasks`** — `id`, `owner_id`, `task_id` (FK komposit → `tasks`), `title` (1–200), `done`, `sort_order`, timestamps, `archived_at`. Indeks `(task_id, sort_order)` parsial.

**`inbox_items`** — `id`, `owner_id`, `title` (1–300), `done`, `processed_task_id` (FK komposit → `tasks`; CHECK harus `done`; unik parsial), timestamps, `archived_at`. Indeks inbox terbuka per waktu.

**Fungsi** (semua `security invoker`, `set search_path = ''`, `revoke … from public, anon`, `grant … to authenticated`): `complete_task`, `process_inbox_item`, `pay_bill`, dan dua pembantu murni `task_next_due`, `bill_next_due`. **View**: `v_bill_reminders` (`security_invoker`, hanya `authenticated`). Tidak ada fungsi baru yang bisa dipanggil `anon`; daftar anon tetap `keepalive` + `capture_transaction`.

## 3. Diagram relasi (teks)

```
auth.users ──< tasks >── goals            (tasks.goal_id, komposit owner-aman, opsional)
                │  └── tasks (recur_source_id: penerus → asal, unik)
                ├──< task_subtasks
                └──< inbox_items.processed_task_id (opsional, unik)
bills ──< transactions.bill_id  (sudah ada)         pay_bill: bills ─┬─> transactions (expense, id = op_id)
bills ── (id turunan) ──> bills (periode berikutnya)                 └─> bills penerus
v_bill_reminders  ← bills (belum dibayar, tak diarsipkan)
debts ──< transactions.debt_id      savings_goals ──< transactions.savings_goal_id   (sudah ada)
agenda_items, app_settings (top3/favorit/fokus)   — tidak berubah
```

## 4. Dampak terhadap tabel lama

**Nol.** Migrasi hanya `create … if not exists`, `create or replace` (fungsi/view baru), policy/trigger milik tabel baru. Tidak ada `ALTER` tabel lama, tidak ada kolom baru di `bills`/`agenda_items`/`transactions`. Dibuktikan oleh tes: migrasi dijalankan dua kali → hash data tabel lama dan jumlah constraint/policy/trigger/indeks tidak berubah; kolom `agenda_items` tetap sama. (Satu catatan teknis: hitungan tes FK komposit migrasi 7 dipersempit agar tidak menghitung FK tabel baru.) `service_role` (job backup) diberi hak pada tabel baru.

## 5. Alur RPC

### `complete_task(op_id, task_id)` → `{task_id, completed, next_task_id|null, created}`
1. Kunci advisory per `task_id` (klik ganda paralel antre). RLS membatasi baca ke pemilik; tugas tak ada → `23503`; terarsip → `55000`.
2. Bila belum `done`: set `status='done'` (trigger mengisi `completed_at`).
3. Bila penerus sudah ada (`recur_source_id = task_id`) → kembalikan penerus itu (`created=false`) — berlaku untuk **kunci sama maupun beda**.
4. Bila tidak berulang → selesai, `next_task_id=null`.
5. Berulang: tenggat berikutnya = `task_next_due(...)` — daily: +interval hari; weekly: +7×interval hari, atau bila `recur_days` ada: hari terpilih terdekat setelah max(tenggat, tanggal selesai); monthly: +interval bulan dari tenggat asli (31 Jan → 28 Feb, klem akhir bulan). Hasil selalu **> tenggat lama dan > tanggal selesai (Asia/Jakarta)** → tugas yang telat tidak menumpuk (kejadian terlewat dilompati). Bila melewati `recur_until` → seri berakhir, tanpa penerus.
6. Penerus dibuat dengan `id = op_id`: salinan judul/deskripsi/prioritas/area/goal/aturan, status `not_started`, `start_date` digeser sama dengan tenggat, subtugas disalin dengan `done=false`. `op_id` sudah dipakai baris lain → `23505`.
- Membuka kembali tugas (status keluar dari `done`) **tidak** menghapus penerus; menyelesaikannya lagi tidak membuat penerus baru (unik per asal).
- Aturan untuk adapter 3B: **selesai selalu lewat RPC** (update status biasa pada tugas berulang tidak membuat penerus; RPC kemudian dapat memperbaikinya karena langkah 3 memeriksa penerus, bukan status).

### `process_inbox_item(op_id, inbox_id, priority='medium', due_date=null, area='')` → `{inbox_id, task_id, created}`
Kunci per inbox; bila sudah diproses → kembalikan tugas yang ada (`created=false`). Else buat tugas `id=op_id` dari judul inbox, set `done=true`, `processed_task_id`. Prioritas tak sah → `23514` dan seluruhnya batal.

### `pay_bill(op_id, bill_id, account_id, paid_on)` → `{bill_id, transaction_id, next_bill_id|null, created}`
1. Kunci advisory per `bill_id`. Transaksi dengan `id = op_id` sudah ada → replay: cocok (bill & akun sama) → kembalikan hasil sama (`created=false`); tak cocok → `23505`; terarsip → `55000`.
2. Tagihan terarsip/sudah `paid` (kunci berbeda) → `55000` (mencegah pengeluaran ganda). Tanpa `category_id` → `23514` (transaksi expense wajib berkategori).
3. Insert transaksi **expense** (`id=op_id`, nominal & kategori tagihan, `bill_id`, catatan `Bill: <nama>`), `bills.paid=true, paid_on`. `paid_on` kosong → hari ini (Jakarta). Validasi akun (milik sendiri, tidak diarsipkan) oleh trigger `tx_validate`.
4. `frequency <> 'once'`: penerus dengan `id = md5('lifloo:bill-next:'||bill_id)::uuid`, tenggat = tenggat lama + 1 bulan / 3 bulan / 1 tahun (**tanpa lompat**: tagihan yang telat bayar tetap menyisakan periode berikutnya yang tampak telat), `paid=false`; `ON CONFLICT (id) DO NOTHING` ⇒ tepat satu penerus.
- Rantai: membayar penerus menghasilkan penerus berikutnya (id turunan dari id penerus).
- **Membatalkan pembayaran** tidak punya RPC: adapter harus mengarsipkan transaksi lalu menyetel `paid=false, paid_on=null` pada tagihan (penerus dibiarkan). Lihat pertanyaan terbuka.

### Pengingat jatuh tempo
`v_bill_reminders`: `bill_id, owner_id, name, amount, due_date, frequency, is_subscription, days_until, state` dengan `state` ∈ `overdue` (<0), `today` (0), `soon` (1–7), `upcoming`. Hanya tagihan tak diarsipkan & belum dibayar; hari menurut Asia/Jakarta. Notifikasi nyata ditunda; UI/cron cukup membaca view ini.

## 6. Utang dan tabungan (tanpa perubahan)

- **Bayar utang** = insert `transactions` bertipe `expense` dengan `debt_id` (constraint `tx_debt_only_expense`) dan kategori expense. Idempotensi: klien mengirim `id` transaksi sendiri (PK). Progres: `v_debt_progress` (`paid`, `remaining`).
- **Setor tabungan** = `record_transfer(..., p_savings_goal_id)` ke akun yang tertaut di `savings_goals.account_id`; hanya sisi masuk membawa `savings_goal_id`. Progres: `v_savings_progress` (`saved`).
- Yang **tidak** tersedia di view (dihitung di repositori, bukan celah skema): sisa cicilan (`remaining / installment_amount`), jatuh tempo berikutnya (dari `due_day`), persentase, `status='paid_off'` (adapter menyetelnya saat `remaining ≤ 0`).
- **Celah nyata (tidak diubah, perlu keputusan pemilik):**
  1. Utang `owed_to_me` (orang berutang ke pemilik): penerimaan cicilan adalah pemasukan, tetapi constraint hanya mengizinkan `debt_id` pada expense — pelunasan tak bisa dicatat dan view menghitung expense. Saran: 3B hanya mendukung `owed_by_me`; atau migrasi lanjutan melonggarkan constraint.
  2. Penarikan dari tabungan (transfer keluar dari akun tabungan) tidak mengurangi `saved` karena view hanya menghitung sisi masuk.

## 7. Top 3 / tautan favorit / fokus (`app_settings`)
Kunci (satu baris per kunci, `unique(owner_id,key)` sudah ada), nilai JSON — validasi di API (zod), bukan di DB:
- `top3`: `{ "date": "YYYY-MM-DD", "taskIds": [uuid, ≤3] }` — id tugas yang sudah diarsipkan/selesai disaring saat baca.
- `favorite_links`: `[{ "title": string≤80, "url": https-url≤500 }]`, maks ±20.
- `focus`: `{ "text": string≤200, "since": "YYYY-MM-DD" }` atau `null`.
Alasan tidak membuat tabel: tak ada kueri lintas-baris, tak ada relasi yang perlu dijaga FK, mengikuti pola pengaturan yang ada. Risiko: tidak ada constraint DB (lihat risiko).

## 8. Skrip rollback (hanya objek migrasi ini; hanya aman bila tabelnya masih KOSONG)
Jangan simpan di `migrations/`. Jalankan manual di SQL Editor bila perlu membatalkan sebelum ada data. Urutan memperhatikan ketergantungan.
```sql
-- Periksa dulu: ketiganya harus 0. Bila > 0, JANGAN lanjut (hapus = kehilangan data; arsipkan saja).
select (select count(*) from public.tasks) t, (select count(*) from public.task_subtasks) s, (select count(*) from public.inbox_items) i;

drop view if exists public.v_bill_reminders;
drop function if exists public.pay_bill(uuid, uuid, uuid, date);
drop function if exists public.process_inbox_item(uuid, uuid, text, date, text);
drop function if exists public.complete_task(uuid, uuid);
drop function if exists public.task_next_due(text, int, smallint[], date, date);
drop function if exists public.bill_next_due(text, date);
drop table if exists public.inbox_items;
drop table if exists public.task_subtasks;
drop table if exists public.tasks;
drop function if exists public.tasks_sync_status();
```
Catatan: tagihan penerus/transaksi yang dibuat `pay_bill` adalah baris di tabel lama dan **tidak** ikut dihapus rollback (sengaja). Perbarui `lib/jobs/tables.ts` bila rollback dilakukan setelah backup memuat tabel baru.

## 9. Risiko
1. **Backup job** (`lib/jobs/tables.ts`) belum memuat tiga tabel baru → harus ditambah di 3B sebelum data dianggap aman (tes backup/restore juga).
2. **Enum snake_case vs label UI**: adapter wajib memetakan dua arah; salah petakan = ditolak CHECK (aman, bukan korup).
3. **Selesai tanpa RPC**: update status langsung pada tugas berulang tidak membuat penerus. Mitigasi: adapter hanya lewat RPC; RPC memulihkan.
4. **Jam selesai** memakai tanggal Jakarta; 3B harus menjaga `due_date` sebagai `date` (bukan timestamp) agar tak bergeser zona.
5. **Rantai id turunan penerus tagihan**: bila pemilik sudah membuat tagihan dengan id yang sama (praktis mustahil), `DO NOTHING` akan diam-diam tidak membuat penerus.
6. **`app_settings` tanpa skema DB**: JSON salah bentuk bisa tersimpan; API harus validasi dan membaca defensif.
7. **Pembatalan pembayaran tagihan** tak atomik (dua langkah di adapter) — kegagalan di tengah menyisakan transaksi terarsip + tagihan masih `paid` (aman, dapat diulang).
8. **Tidak ada batas jumlah subtugas** per tugas (batas di API disarankan, mis. 50).
9. Tidak teruji di PGlite: konkurensi dua koneksi pada kunci advisory baru, dan default ACL Supabase asli → ikuti checklist staging di `supabase/README.md`; setelah diterapkan di production, verifikasi `anon` tak punya EXECUTE pada fungsi baru.

## 10. Pertanyaan terbuka untuk pemilik
1. Setuju subtugas = tabel terpisah (bukan `parent_id`)?
2. Bila tugas berulang telat diselesaikan: **lompat** ke tanggal setelah hari ini (usulan) atau tetap +1 langkah dari tenggat lama (menumpuk)?
3. Penerus tugas berulang dibuat saat **selesai** (usulan). Setuju tidak ada pembuatan otomatis terjadwal?
4. Tagihan telat dibayar: tagihan berikutnya tetap +1 periode dari tenggat lama (usulan, tampak telat) — atau lompat ke periode mendatang?
5. Perlu `unpay_bill` atomik (RPC) di 3B? Dan apakah `process_inbox_item` dipertahankan?
6. Utang `owed_to_me` perlu didukung (butuh migrasi pelonggar constraint) atau cukup `owed_by_me`?
7. Penarikan dari tabungan perlu mengurangi progres (butuh perubahan view)?
8. Agenda perlu waktu selesai / seharian eksplisit / catatan? (Saat ini tidak; aditif bila perlu.)
9. Boleh `goal_task_links` dianggap warisan (tidak dipakai, dibiarkan kosong)?
10. Arsip tugas = hapus di UI; apakah perlu tampilan "Archived" untuk memulihkan?
