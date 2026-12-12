# LIFLOO — Arsitektur Data (Notion + Google Sheets)

> Status: **Draft v0.1 — dokumen desain, bukan kode.** Branch `develop`.
> Rujukan: `docs/LIFLOO_Product_Foundation_v1.0.docx` (3.5 UX, 3.6 NFR, 3.7 MVP, 4.2 FRS, 4.3 validasi, 4.6 keputusan terbuka).
> Konteks: aplikasi single-user (satu pemilik), web responsif + PWA, Next.js 15 + Tailwind 4 (starter sudah ada di `app/`, `components/`).

**Keputusan final pemilik:** to-do/pekerjaan → **Notion**; keuangan → **Google Sheets** (file Spreadsheet di Google Drive pemilik).
**Belum diputuskan:** modul lain, autentikasi final, hosting. Semua usulan di dokumen ini yang bertanda 🟡 **PERLU KEPUTUSAN PEMILIK** adalah *default usulan*, bukan keputusan.

> **Catatan penting tentang rahasia:** dokumen ini hanya menyebut *nama* variabel dan *lokasi* penyimpanan rahasia. Nilai token/kunci tidak pernah ditulis di dokumen, kode, commit, atau chat.

---

## 1. Peta modul → penyimpanan

| Modul (menu UI) | Penyimpanan | Status | Alasan singkat |
|---|---|---|---|
| Finance (akun, transaksi, kategori, anggaran, utang/cicilan, tabungan) | **Google Sheets** | ✅ Final | Data tabular, angka, mudah diekspor/diaudit manual. |
| Activities / Tasks (tugas, proyek, inbox) | **Notion** | ✅ Final | Relasi, status, tampilan Notion nyaman untuk to-do. |
| Habits (definisi + check-in) | Google Sheets | 🟡 Usulan | Check-in = baris data berulang (banyak, tipis); agregasi streak dihitung di kode. Notion terlalu lambat/berkuota untuk ratusan baris per bulan. |
| Goals (tujuan + milestone) | Google Sheets | 🟡 Usulan | Relatif sedikit baris, terhubung ke angka progres. *Alternatif:* Notion agar relasi ke Tugas (FR-TASK-006) native. Lihat catatan relasi lintas-sumber di §5.4. |
| Journal | Notion | 🟡 Usulan | Teks panjang, rich text, pencarian; Sheets membatasi 50.000 karakter/sel dan buruk untuk teks panjang. |
| Knowledge (catatan, sumber, tag) | Notion | 🟡 Usulan | Sama dengan jurnal. |
| Health (metrik, log) | Google Sheets | 🟡 Usulan | Deret waktu numerik. |
| Growth (karier/skill) | Notion | 🟡 Usulan | Campuran teks + checklist. |
| Commitments | Notion | 🟡 Usulan | Berelasi ke tugas, teks pendek. |
| Assets | Google Sheets | 🟡 Usulan | Tabular + nilai rupiah (bilangan bulat). |
| Insights | — (turunan) | ✅ | Dihitung dari modul lain; tidak menyimpan data sendiri. |
| Settings / preferensi (tema, widget dashboard, mata uang) | Google Sheets (tab `settings`, key–value) | 🟡 Usulan | Kecil, terpusat, ikut di-backup bersama keuangan. *Alternatif:* cookie/`localStorage` untuk preferensi per-perangkat. |
| Sesi login | Cookie terenkripsi (stateless JWT/sealed cookie) | 🟡 Usulan | Tidak butuh DB. Lihat §7. |

**Prinsip pemetaan:** (1) uang/angka/deret waktu → Sheets; (2) teks panjang/relasi/status kerja → Notion; (3) tidak ada modul yang menulis ke dua sumber sekaligus untuk data yang sama (hindari dual-write); (4) semua akses lewat repository (§4) sehingga pemetaan ini bisa diubah per modul tanpa menyentuh UI.

---

## 2. Skema Notion

Satu **integration** internal Notion dibagikan **hanya** ke halaman induk "LIFLOO" yang memuat database di bawah. Konvensi: setiap database punya properti `ext_id` (teks, UUID dibuat aplikasi) sebagai kunci stabil — jangan mengandalkan `page.id` Notion di kode domain (agar bisa dimigrasi). Properti `Dibuat`/`Diubah` memakai tipe bawaan *Created time* / *Last edited time*.

### 2.1 Database `Tugas` (FR-TASK-001..007)

| Properti | Tipe Notion | Wajib | Catatan |
|---|---|---|---|
| `Judul` | Title | ✔ | FR-TASK-002. |
| `ext_id` | Text | ✔ | UUID v4/ULID dari aplikasi. |
| `Deskripsi` | Text (rich) | – | Atau isi halaman (body). |
| `Status` | Status/Select: `Inbox`, `Todo`, `Doing`, `Done`, `Arsip` | ✔ | `Arsip` = pengganti hapus (§5.5). FR-TASK-004. |
| `Prioritas` | Select: `P1`, `P2`, `P3`, `P4` | – | |
| `Area` | Select (mis. Kerja, Pribadi, Keluarga, Keuangan, Kesehatan) | – | FR-TASK-003. Daftar opsi dikelola di Notion. |
| `Proyek` | Relation → `Proyek` | – | FR-TASK-003. |
| `Deadline` | Date (dengan waktu + zona `Asia/Jakarta` bila ada jam) | – | FR-TASK-004/007. "Terlambat" = `Deadline < sekarang` dan `Status ∉ {Done, Arsip}` → **dihitung di kode**, tidak disimpan. |
| `Selesai pada` | Date | – | Diisi saat Status → Done. |
| `Berulang` | Select: `Tidak`, `Harian`, `Mingguan`, `Bulanan`, `Kustom` | – | FR-TASK-005 (Should). |
| `Aturan ulang` | Text (RRULE sederhana, mis. `FREQ=WEEKLY;BYDAY=MO`) | – | Saat tugas berulang Done, aplikasi membuat instance berikutnya (idempoten via `Sumber ulang`). |
| `Sumber ulang` | Relation (self) | – | Penanda rantai tugas berulang. |
| `Tujuan` | Relation → `Tujuan` **atau** Text `goal_id` | – | FR-TASK-006. Lihat §5.4 (tergantung keputusan lokasi Goals). |
| `Milestone` | Text `milestone_id` (bila Goals di Sheets) | – | |
| `Dibuat` / `Diubah` | Created time / Last edited time | auto | |

### 2.2 Database `Proyek`

`Nama` (Title), `ext_id`, `Area` (Select), `Status` (`Aktif`/`Selesai`/`Arsip`), `Mulai`/`Target selesai` (Date), `Tugas` (Relation balik dari `Tugas.Proyek`), `Catatan` (Text).

### 2.3 Database `Inbox`

Penangkapan cepat (Quick Capture, 3.5): `Isi` (Title), `ext_id`, `Sumber` (Select: Web, PWA, Share), `Diproses` (Checkbox), `Menjadi` (Relation → `Tugas`, opsional), `Dibuat`. Item diproses → dibuat Tugas, `Diproses` = ✔ (bukan dihapus).

### 2.4 Database lain *(🟡 hanya bila usulan §1 disetujui)*

| Database | Properti inti |
|---|---|
| `Jurnal` | `Judul/tanggal` (Title), `ext_id`, `Tanggal` (Date), `Mood` (Select 1–5), `Tag` (Multi-select), isi = body halaman, `Privat` (Checkbox, default ✔), `Arsip` (Checkbox). |
| `Knowledge` | `Judul`, `ext_id`, `Jenis` (Select: Catatan/Artikel/Buku/Kursus), `Tag` (Multi-select), `URL`, `Ringkasan`, `Arsip`. |
| `Commitments` | `Judul`, `ext_id`, `Pihak`, `Tenggat` (Date), `Status`, `Relasi Tugas` (Relation). |
| `Growth` | `Judul`, `ext_id`, `Bidang`, `Level`, `Status`, `Catatan`. |

### 2.5 Relasi dan kunci

```
Proyek 1──* Tugas      (relation, dua arah)
Tugas  *──1 Inbox?     (Inbox.Menjadi → Tugas)
Tugas  *──1 Tujuan     (relation bila Goals di Notion; kalau Goals di Sheets: kolom teks goal_id)
Tugas  *──1 Tugas      (Sumber ulang, untuk tugas berulang)
```

Kunci domain = `ext_id`. Kunci teknis Notion (`page.id`) disimpan di lapisan repository sebagai `ref` internal (cache), tidak keluar ke UI.

---

## 3. Skema Google Sheets

Satu file Google Spreadsheet "LIFLOO Finance" (+ tab modul 🟡 lain bila disetujui) di Drive pemilik. Dibagikan **hanya** ke email service account (Editor).

### 3.1 Aturan umum semua tab

| Aturan | Detail |
|---|---|
| **Baris 1 = header**, tetap (frozen), nama kolom `snake_case` persis seperti di bawah. Repository memvalidasi header saat start (jika beda → error jelas, tidak menulis). |
| **`id`** | String unik, ULID/UUID dibuat **aplikasi** (bukan nomor baris). Nomor baris tidak stabil (sort/hapus). Pencarian baris lewat index `id → nomor baris` di memori per request. |
| **`created_at`, `updated_at`** | Timestamp ISO 8601 **dengan offset**, mis. `2026-12-12T09:30:00+07:00` (zona `Asia/Jakarta`), disimpan sebagai **teks**. Tanggal murni (tanpa jam) `YYYY-MM-DD`. Set tab → *Format → Plain text* untuk kolom ini agar Sheets tidak mengubahnya jadi serial date. |
| **Nominal** | **Bilangan bulat rupiah** (IDR tanpa sen). Kolom bertipe *Number*, format `0` (tanpa desimal). Kode memakai `number` integer dengan `Number.isSafeInteger` + validasi zod `z.number().int()`; **tanpa float**. Tulis ke Sheets dengan `valueInputOption=RAW` agar tidak diinterpretasi ulang. Batas wajar mis. ≤ 1 × 10¹². *Multi-mata-uang:* di luar MVP 🟡; bila kelak dibutuhkan tambahkan kolom `currency` + simpan satuan terkecil. |
| **Soft-delete** | Kolom `archived_at` (kosong = aktif). Baris tidak pernah dihapus fisik oleh aplikasi. |
| **Immutable** | `id`, `created_at` tidak pernah berubah. |
| **Tanpa rumus untuk data inti** | Sel data berisi nilai, bukan formula (mencegah rusak saat edit manual). Tab ringkasan/dashboard di Sheets (jika pemilik mau) dibuat terpisah dan hanya dibaca. |
| **Proteksi** | Header dan kolom `id`/`created_at` diberi *protected range* (peringatan) agar tidak terhapus tak sengaja. |
| **Enum** | Disimpan sebagai teks huruf kecil tetap (mis. `income`); divalidasi zod. |

### 3.2 Tab `accounts` (FR-FIN-001)

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | string | PK |
| `name` | string | Wajib, unik di antara akun aktif |
| `type` | enum | `cash`, `bank`, `ewallet`, `credit_card`, `investment`, `other` |
| `opening_balance` | int (rupiah) | Saldo awal; boleh negatif (mis. kartu kredit) |
| `opening_date` | date | `YYYY-MM-DD` |
| `sort_order` | int | |
| `created_at`, `updated_at`, `archived_at` | text ISO | |

**Saldo tidak disimpan.** `saldo = opening_balance + Σ(transaksi masuk) − Σ(transaksi keluar)` dihitung di kode (FR-FIN-007).

### 3.3 Tab `categories` (FR-FIN-005)

`id`, `name`, `kind` (`income`/`expense`), `parent_id` (kosong = kategori utama; subkategori = 1 level), `sort_order`, `created_at`, `updated_at`, `archived_at`.
Kategori yang dipakai transaksi **tidak boleh dihapus** → diarsipkan (4.3).

### 3.4 Tab `transactions` (FR-FIN-002/003/004/006/013)

| Kolom | Tipe | Catatan |
|---|---|---|
| `id` | string | PK; juga dipakai sebagai **idempotency key** dari klien (§5.2) |
| `date` | date | `YYYY-MM-DD` (hari transaksi di Asia/Jakarta) |
| `kind` | enum | `income`, `expense`, `transfer_out`, `transfer_in` |
| `account_id` | string | FK → `accounts.id` (wajib, harus aktif) |
| `category_id` | string | FK → `categories.id`; **wajib** untuk income/expense, **kosong** untuk transfer |
| `amount` | int | **Selalu positif** (> 0); arah ditentukan `kind` (FR-FIN-013) |
| `transfer_id` | string | Sama untuk pasangan `transfer_out` + `transfer_in`; kosong untuk lainnya |
| `note` | string | ≤ 500 karakter |
| `debt_id` | string | Opsional: pembayaran utang/cicilan (FR-FIN-010) |
| `savings_id` | string | Opsional: kontribusi tabungan (FR-FIN-011) |
| `bill_id` | string | Opsional: pembayaran tagihan |
| `created_at`, `updated_at`, `archived_at` | text ISO | |

Transfer **tidak** dihitung sebagai pemasukan/pengeluaran di arus kas dan anggaran (FR-FIN-003): agregasi hanya memakai `income`/`expense`.

### 3.5 Tab `budgets` (FR-FIN-008/009)

`id`, `period` (`YYYY-MM`), `category_id`, `amount` (int), `created_at`, `updated_at`, `archived_at`. Kunci unik logis: (`period`, `category_id`) untuk baris aktif — dijaga repository (cek-lalu-tulis, §5). Realisasi dihitung di kode dari `transactions`.

### 3.6 Tab `debts` & `debt_schedule` (FR-FIN-010, Should)

`debts`: `id`, `name`, `kind` (`debt`/`installment`/`receivable`), `counterparty`, `principal` (int), `interest_note`, `installment_amount` (int), `due_day` (1–31), `start_date`, `end_date`, `status` (`active`/`paid`), `created_at`, `updated_at`, `archived_at`.
Pembayaran dicatat sebagai baris `transactions` dengan `debt_id` (satu sumber kebenaran); sisa utang = `principal − Σ pembayaran`, dihitung di kode. (`debt_schedule` opsional: `id`, `debt_id`, `due_date`, `amount` bila jadwal tidak seragam.)

### 3.7 Tab `savings_goals` (FR-FIN-011, Should)

`id`, `name`, `target_amount` (int), `target_date`, `account_id` (opsional), `created_at`, `updated_at`, `archived_at`. Kontribusi = `transactions.savings_id`; progres dihitung di kode.

### 3.8 Tab `bills` (Tagihan & langganan — Phase 2)

`id`, `name`, `amount` (int), `cycle` (`monthly`/`yearly`/`weekly`), `due_day`, `account_id`, `category_id`, `reminder_days` (int), `active` (bool), `created_at`, `updated_at`, `archived_at`. 🟡 Bila pemilik lebih suka tagihan sebagai tugas di Notion, pindahkan ke §2.

### 3.9 Tab pendukung

| Tab | Isi |
|---|---|
| `_meta` | `schema_version`, `last_snapshot_at`, `timezone` (`Asia/Jakarta`) — dibaca saat start; migrasi skema naik versi di sini. |
| `_ops_log` | Log operasi tulis penting: `op_id`, `entity`, `action`, `entity_id`, `at`, `status`. Dasar idempotency & rekonsiliasi (§5). Dipangkas berkala (mis. > 90 hari). |
| `settings` 🟡 | `key`, `value`, `updated_at`. |
| Tab modul 🟡 | `habits` (`id`, `name`, `frequency` json/teks, `target`, `allow_multiple`, `created_at`, `updated_at`, `archived_at`), `habit_checkins` (`id`, `habit_id`, `date`, `count`, `note`, `created_at`; unik logis `habit_id`+`date` kecuali `allow_multiple`), `goals`, `milestones`, `health_log`, `assets` dengan aturan umum §3.1. |

### 3.10 Validasi sebelum tulis (FR-FIN-004/013)

`date` valid & tidak absurd; `amount` integer > 0; `account_id`/`category_id` ada dan tidak diarsipkan; `kind` cocok dengan `kind` kategori; transfer: akun asal ≠ akun tujuan. Pesan kesalahan menjelaskan cara memperbaiki (4.3).

---

## 4. Data access layer (DAL)

### 4.1 Letak kode

```
lib/
  domain/            # tipe & aturan murni (tanpa I/O): Money, TransactionKind, hitung saldo/anggaran
  schemas/           # zod: input form, baris Sheets, properti Notion
  repositories/      # antarmuka (interface) per modul  ← satu-satunya yang dikenal UI/server action
    tasks.ts  finance.ts  habits.ts  goals.ts  journal.ts  ...
  adapters/
    notion/          # client, mapper properti ⇄ domain, rate limiter
    sheets/          # client, mapper baris ⇄ domain, index id→baris, batch
    memory/          # adapter in-memory untuk test
  services/          # use-case (mis. recordTransfer, completeTask) memakai repositories
  auth/  config/  logging/
app/api/…            # route handlers (tipis) memanggil services
```

Aturan ketergantungan: `app/` → `services` → `repositories (interface)` ← `adapters`. UI dan services **tidak mengimpor** `@notionhq/client` / `googleapis`. Ganti sumber data = ganti adapter di satu *composition root* (`lib/container.ts`) berdasar konfigurasi per modul.

### 4.2 Antarmuka (contoh ringkas)

```ts
// lib/domain/money.ts — rupiah bilangan bulat, tipe "brand" agar tak tertukar dengan number biasa
export type Rupiah = number & { readonly __brand: "Rupiah" };

// lib/repositories/finance.ts
export interface TransactionRepository {
  list(q: { from: string; to: string; accountId?: string; kind?: TxKind; categoryId?: string }): Promise<Transaction[]>;
  get(id: string): Promise<Transaction | null>;
  create(input: NewTransaction, opId: string): Promise<Transaction>;      // idempoten per opId/id
  createTransfer(input: NewTransfer, opId: string): Promise<[Transaction, Transaction]>;
  update(id: string, patch: TransactionPatch): Promise<Transaction>;
  archive(id: string): Promise<void>;                                     // soft-delete
}

// lib/repositories/tasks.ts
export interface TaskRepository {
  list(q: { status?: TaskStatus[]; projectId?: string; dueBefore?: string }): Promise<Task[]>;
  create(input: NewTask, opId: string): Promise<Task>;
  update(id: string, patch: TaskPatch): Promise<Task>;
  complete(id: string): Promise<Task>;
  archive(id: string): Promise<void>;
}
```

Semua metode: async, melempar error bertipe (`ValidationError`, `NotFoundError`, `ConflictError`, `UpstreamError`, `RateLimitedError`) — UI memetakan ke pesan manusiawi.

### 4.3 Validasi dan pemetaan tipe

- **zod** sebagai satu-satunya sumber tipe: `type Transaction = z.infer<typeof TransactionSchema>`.
- Tiga lapis skema: (a) *input form* (dari klien, diverifikasi ulang di server), (b) *domain*, (c) *baris/properti eksternal* (parser defensif: nilai kosong/rusak dari edit manual → error terstruktur per baris, tidak menjatuhkan seluruh halaman).
- Mapper per adapter: `rowToDomain` / `domainToRow` (Sheets, urutan kolom dari header, bukan indeks hardcode) dan `pageToDomain` / `domainToProps` (Notion).
- `amount`: `z.number().int().positive().max(...)`; tanggal: `z.string().regex(ISO_DATE)`; timestamp: `z.string().datetime({ offset: true })`.
- Perhitungan waktu "hari ini/bulan ini" selalu lewat util satu pintu `lib/domain/time.ts` dengan zona `Asia/Jakarta` (hindari `new Date()` mentah di server yang berzona UTC).
- Tes: adapter *memory* + tes kontrak yang sama dijalankan melawan setiap adapter (di lingkungan uji dengan file Sheets/workspace Notion khusus uji).

---

## 5. Konsistensi tanpa transaksi database

Sheets dan Notion **tidak punya transaksi multi-baris/multi-sumber**. Strateginya: operasi sedapat mungkin **atomik dalam satu request**, sisanya idempoten + dapat direkonsiliasi.

### 5.1 Transfer antar-akun (dua baris)

1. Klien membuat `op_id` (UUID) saat form dibuka; dikirim bersama submit.
2. Server membuat `transfer_id` dari `op_id` (deterministik), lalu **menulis dua baris sekaligus dalam satu panggilan** `values.append` (satu request API = atomik per-append): `transfer_out` (akun asal) + `transfer_in` (akun tujuan), jumlah sama, `transfer_id` sama.
3. **Idempotensi:** sebelum menulis, cek `transfer_id`/`op_id` di `_ops_log` dan tab `transactions`; jika sudah ada → kembalikan hasil lama (aman terhadap klik ganda / retry jaringan).
4. **Rekonsiliasi** (job harian + tombol "Periksa data" di Settings): temukan `transfer_id` yang hanya punya satu sisi, atau jumlahnya tidak sama → laporkan; perbaikan = lengkapi sisi yang hilang (atas konfirmasi pemilik), tidak diam-diam.

### 5.2 Create/update lain

- `id` dibuat klien/aplikasi → retry aman (cek `id` sudah ada sebelum append).
- **Update**: baca baris, bandingkan `updated_at` (optimistic concurrency); bila berubah sejak dibaca → `ConflictError` ("data berubah, muat ulang"). Single-user membuat konflik jarang, tetapi pemilik bisa mengedit Sheets/Notion langsung.
- Tulis memakai rentang eksplisit hasil pencarian `id` (bukan nomor baris dari cache lama).
- Anggaran: unik (`period`,`category_id`) dicek sebelum insert.

### 5.3 Aturan "jangan tampilkan tersimpan bila gagal" (3.5)

- UI **tidak optimistis** untuk data uang: status `Menyimpan…` → `Tersimpan` hanya setelah server mengonfirmasi respons sukses dari Sheets/Notion **dan** (opsional) baca-ulang baris ber-`id` tersebut.
- Gagal/timeout → pesan jelas + data form dipertahankan + tombol "Coba lagi" (memakai `op_id` yang sama → idempoten). Tidak ada antrean offline diam-diam pada MVP 🟡 (PWA offline-write ditunda; bila dibuat, status "Menunggu sinkron" harus tampak jelas).
- Server action mengembalikan hasil bertipe `{ ok: true, id } | { ok: false, error }`; tidak pernah `ok` bila upstream gagal.
- Error dicatat (log terstruktur tanpa isi data pribadi: hanya `op_id`, entitas, kode error).

### 5.4 Relasi lintas sumber

Tugas (Notion) ↔ Tujuan/Milestone (Sheets): relasi hanya berupa **kolom teks `goal_id`/`milestone_id`** di Notion; integritas dijaga di lapisan service (validasi `goal_id` ada saat menyimpan; tujuan yang diarsipkan tetap bisa dirujuk, ditampilkan sebagai "(diarsipkan)"). Kelemahan ini alasan mempertimbangkan Goals di Notion (🟡) — relasi native lebih kuat tetapi progres numerik lebih rapi di Sheets.

### 5.5 Penghapusan berelasi = arsip (4.3)

Tidak ada hapus fisik untuk entitas yang bisa direferensikan (akun, kategori, proyek, tujuan, utang). Aksi "hapus" di UI = arsip (`archived_at` / `Status=Arsip`) + konfirmasi (3.5). Transaksi yang salah catat juga diarsipkan (dan dikecualikan dari perhitungan), bukan dihapus. Hapus permanen hanya lewat aksi eksplisit "Kosongkan arsip" (pemilik, dengan konfirmasi dan pengingat untuk backup lebih dulu).

---

## 6. Performa dan kuota

### 6.1 Batas yang harus dihormati *(verifikasi angka terbaru di dokumentasi resmi sebelum implementasi)*

| API | Batas kira-kira | Dampak |
|---|---|---|
| Notion | rata-rata ~**3 request/detik**; HTTP 429 dengan header `Retry-After`; query mengembalikan maks 100 hasil/halaman (pagination) | Hindari N+1 (jangan query per tugas); paginasi + filter di sisi Notion. |
| Google Sheets API | kuota per menit per proyek dan per pengguna (urutan ratusan read/menit; cek konsol Google Cloud) ; 429 → *exponential backoff* | Baca per tab dengan satu `values.get`/`batchGet`; tulis dengan `batchUpdate`/`append`. |

### 6.2 Strategi

- **Rate limiter + retry** di adapter: antrean dengan token-bucket (Notion ~3 rps), backoff eksponensial + jitter, hormati `Retry-After`.
- **Batch**: Sheets `values.batchGet` (beberapa tab dalam 1 request); transfer = 1 `append` dua baris; update banyak baris = `batchUpdate`.
- **Cache & revalidate Next.js**: baca data lewat fungsi server yang dibungkus `unstable_cache`/`fetch` dengan **tag** per modul (`tag: "finance"`, `"tasks"`); setelah tulis sukses → `revalidateTag`. TTL pendek (mis. 30–60 dtk) sebagai jaring pengaman untuk edit manual di Sheets/Notion. Untuk halaman Finance: baca seluruh `transactions` sekali per bulan-aktif, hitung saldo/agregasi di memori server (data pribadi kecil: ribuan baris sudah cukup cepat).
- **Dashboard (target < 3 detik, 3.6)**: satu *server component* mengambil data paralel (`Promise.all`) dari cache; widget berat di-*stream* dengan `Suspense` + skeleton; tidak memanggil API eksternal dari klien. Ringkasan bulan berjalan di-cache; bulan lampau tetap (immutable) di-cache lama.
- **Cold start**: bila hosting serverless, hindari inisialisasi klien berat per request (reuse instance modul).
- **Pagination tampilan** untuk daftar panjang (transaksi, jurnal) dan filter/sort di kode (FR-FIN-006) pada data yang sudah di-cache.
- **Pemantauan**: log durasi + jumlah panggilan upstream per halaman; anggaran: ≤ ~5 panggilan upstream per muat dashboard.
- Batas praktis Sheets: 10 juta sel/file; untuk satu pengguna ratusan ribu transaksi tidak realistis — aman bertahun-tahun, tetapi batas dipantau (§10).

---

## 7. Autentikasi dan keamanan

> Autentikasi final **belum diputuskan** pemilik. Usulan di bawah mengikuti arahan tugas: Google Sign-In + allowlist satu email. FRS 4.2 menyebut kredensial/password (FR-AUTH-002, -004); dengan Google Sign-In, hal itu dipenuhi oleh Google (kata sandi & MFA dikelola Google) — dokumentasikan sebagai penyesuaian FRS. 🟡 **PERLU KEPUTUSAN PEMILIK.**

### 7.1 Alur

- **Google Sign-In (OIDC)** — mis. via Auth.js (NextAuth v5) provider Google. Setelah callback: verifikasi `email_verified = true` dan `email === OWNER_EMAIL` (allowlist **satu** email). Selain itu → tolak, tanpa membuat akun/sesi (FR-AUTH-005).
- **Sesi**: cookie `HttpOnly`, `Secure`, `SameSite=Lax`, JWT/sealed cookie terenkripsi (tanpa DB), masa berlaku terbatas (mis. 7–30 hari, sliding) dan bisa diperpendek untuk aksi sensitif (ekspor/restore). Logout menghapus cookie (FR-AUTH-003).
- **Penegakan**: `middleware.ts` memblokir semua rute kecuali `/login` & aset publik; **selain itu setiap route handler/server action memeriksa sesi lagi** (defense in depth — middleware saja tidak cukup).
- Proteksi CSRF (server action Next.js + cek `Origin`), header keamanan (HSTS, CSP ketat, `X-Frame-Options`, `Referrer-Policy`), HTTPS wajib (3.6), rate limit login sederhana.
- Mode PWA: tidak menyimpan data keuangan di cache service worker (hanya shell statis), agar logout/perangkat hilang tidak membocorkan data.

### 7.2 Akses ke Notion/Sheets

- **Semua panggilan hanya dari server** (route handlers/server actions/server components). Tidak ada token di bundel klien; **jangan** memakai prefiks `NEXT_PUBLIC_` untuk rahasia. Impor adapter ditandai `server-only`.
- **Google**: *service account* khusus LIFLOO, scope minimal `spreadsheets` (dan `drive.file` bila perlu backup), file Spreadsheet **dibagikan hanya ke email service account** (Editor). Tanpa domain-wide delegation. Pemilik tidak membagikan seluruh Drive.
- **Notion**: *internal integration* dengan kapabilitas minimal (read/update/insert content; tanpa user info); hanya halaman induk LIFLOO yang di-*connect* ke integration.
- Prinsip hak minimum: kunci terpisah untuk lingkungan dev/prod (file Sheets & workspace Notion uji terpisah).

### 7.3 Penyimpanan rahasia

- Lokal: `.env.local` (di-`.gitignore` — repo sudah mengabaikan `.env*`). **Tidak** dicommit, **tidak** ditulis di dokumen/chat/issue/log.
- Produksi: *environment variables* di dashboard hosting (secret store), bukan di repo. Backup rahasia: password manager pemilik.
- Rotasi: bila kunci dicurigai bocor → cabut di Notion/Google Cloud, buat baru, perbarui env, redeploy. Pre-commit/secret-scanning (mis. `gitleaks`) disarankan.
- Log tidak boleh memuat token, isi transaksi, atau isi jurnal.

### 7.4 Variabel lingkungan (hanya nama)

| Nama | Kegunaan |
|---|---|
| `AUTH_SECRET` | Kunci enkripsi/penandatanganan sesi |
| `AUTH_GOOGLE_ID` | OAuth client ID (login Google) |
| `AUTH_GOOGLE_SECRET` | OAuth client secret (login Google) |
| `OWNER_EMAIL` | Satu email yang diizinkan (allowlist) |
| `APP_URL` | URL dasar aplikasi (callback & cek origin) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Identitas service account |
| `GOOGLE_PRIVATE_KEY` | Kunci privat service account (multi-baris; simpan sebagai secret) |
| `SHEETS_FINANCE_ID` | ID file Spreadsheet keuangan (bukan rahasia tinggi, tetap di env) |
| `NOTION_TOKEN` | Integration token Notion |
| `NOTION_DB_TASKS`, `NOTION_DB_PROJECTS`, `NOTION_DB_INBOX` | ID database Notion |
| `NOTION_DB_JOURNAL`, `NOTION_DB_KNOWLEDGE`, … | 🟡 bila modul disetujui di Notion |
| `BACKUP_FOLDER_ID` | Folder Drive tujuan snapshot (bila dipakai) |
| `CRON_SECRET` | Pengaman endpoint cron backup/rekonsiliasi |
| `TZ` / `APP_TIMEZONE` | `Asia/Jakarta` |

Sediakan file `.env.example` (hanya nama, nilai kosong) pada implementasi — **itu** boleh dicommit; `.env.local` tidak.

---

## 8. Backup, ekspor, restore (FR-EXP-001, FR-BKP-001..003)

### 8.1 Ekspor manual (FR-EXP-001, FR-BKP-003)

- Halaman Settings → **Ekspor**: pilih modul + rentang → unduh **CSV** (per tab/database) dan/atau **JSON** (seluruh data + `schema_version` + checksum). Dibuat di server dari repository (jadi format sama apa pun sumbernya), diunduh via route handler terautentikasi.
- Sheets: ekspor dari API (`values.get`) → CSV; pemilik juga bisa *File → Download* langsung dari Google Sheets.
- Notion: ekspor via API (query semua halaman + properti → JSON/CSV; isi halaman jurnal/knowledge sebagai Markdown). Pemilik juga bisa memakai *Export* bawaan Notion (Markdown & CSV).

### 8.2 Snapshot terjadwal (FR-BKP-001)

- Job terjadwal (cron hosting / GitHub Actions / scheduled task) → memanggil endpoint terproteksi `CRON_SECRET` → menghasilkan paket JSON/CSV bertanggal `lifloo-backup-YYYYMMDD.zip`.
- Tujuan: (a) **salinan file Spreadsheet** di folder Drive `LIFLOO-Backups` (`files.copy`) — harian/mingguan, retensi mis. 30 harian + 12 bulanan; (b) paket ekspor (a + Notion JSON/Markdown) disimpan di folder Drive yang sama atau penyimpanan lain pilihan pemilik. 🟡 PERLU KEPUTUSAN PEMILIK (lokasi & frekuensi).
- Tambahan pasif: **Version history** Google Sheets dan **Page history/Trash** Notion (ada tetapi bergantung paket/retensi; bukan pengganti backup).
- `_meta.last_snapshot_at` + peringatan di UI bila snapshot terakhir > N hari.

### 8.3 Prosedur restore dan validasi (FR-BKP-002)

1. **Pilih snapshot**; jangan menimpa data hidup langsung — restore ke *file/workspace baru* (atau tab `restore_*`).
2. **Sheets**: salinan file snapshot → atur `SHEETS_FINANCE_ID` ke file baru (atau salin tab kembali setelah verifikasi). **Notion**: impor CSV/JSON ke database baru melalui skrip restore (membuat halaman dengan `ext_id` yang sama) lalu ganti `NOTION_DB_*`.
3. **Validasi otomatis** (tombol "Verifikasi data" / skrip): header sesuai `schema_version`; semua `id` unik; FK valid (`account_id`, `category_id`, `transfer_id` berpasangan); `amount` integer > 0; tanggal valid; jumlah baris = manifest; **saldo per akun dan total arus kas per bulan cocok** dengan laporan yang tercatat di manifest saat snapshot (checksum angka).
4. Hasil validasi ditampilkan (lulus/gagal per aturan). Hanya setelah lulus pemilik mengalihkan produksi. **Uji restore dijalankan berkala (mis. per kuartal)** — memenuhi acceptance 3.9 ("backup dapat dipulihkan dalam pengujian").

### 8.4 Yang tidak bisa dipulihkan otomatis (Notion)

- Riwayat versi halaman, komentar, dan mention; urutan manual/tampilan (views, filter, group) database; properti *Created time/Last edited time/Created by* (akan menjadi waktu impor — mitigasi: simpan `created_at` asli di properti teks `orig_created_at` saat ekspor/restore); relasi lintas database harus dibangun ulang lewat `ext_id` (skrip restore melakukannya dua tahap: buat halaman, lalu set relasi); file/lampiran yang di-host Notion (URL kedaluwarsa — unduh saat ekspor bila dipakai); izin berbagi/integrasi; item di Trash > retensi Notion.
- Sheets: pemformatan/validasi sel dan *protected range* ikut tersalin bila memakai `files.copy`, tetapi tidak bila restore dari CSV (karena itu salinan file = jalur utama).

---

## 9. Privasi

- Data keuangan dan jurnal **tidak dikirim ke AI/layanan eksternal tanpa izin** (3.6, FR-AI-003): setiap fitur AI wajib *opt-in* per jenis data, menampilkan apa yang akan dikirim, dan dapat dimatikan; default **mati**. Fitur inti berjalan tanpa AI (3.9).
- Risiko dan mitigasi:

| Risiko | Mitigasi |
|---|---|
| Data pribadi berada di pihak ketiga (Notion, Google) | Terima sebagai trade-off yang disengaja; aktifkan 2FA di akun Google/Notion pemilik; jangan memakai fitur AI bawaan Notion/Google pada halaman LIFLOO (periksa pengaturan workspace); tinjau kebijakan privasi masing-masing. |
| Token bocor → seluruh data terbaca | Hak minimum (§7.2), env saja, rotasi, secret-scanning, tidak ada token di klien. |
| File Sheets/halaman Notion dibagikan tak sengaja | Tidak ada tautan publik; audit berbagi berkala; service account sebagai satu-satunya pihak tambahan. |
| Jurnal sensitif ter-*index*/tampil di pratinjau | Flag `Privat`; tidak menyalin isi jurnal ke log, analitik, atau URL; opsional enkripsi sisi-aplikasi untuk isi jurnal (AES-GCM, kunci di env) 🟡 — mengorbankan pencarian di Notion. |
| Data di cache server/CDN | Halaman terautentikasi `Cache-Control: private, no-store` pada tingkat HTTP; cache Next.js hanya di server, bukan CDN publik. |
| Analitik/telemetri pihak ketiga | Tidak dipakai di MVP. |

---

## 10. Risiko, batasan, dan rencana migrasi

### 10.1 Risiko & batasan

| # | Risiko / batasan | Dampak | Mitigasi |
|---|---|---|---|
| 1 | Tanpa transaksi ACID | Transfer/dual-write bisa setengah jadi | §5: append atomik, idempotency, rekonsiliasi |
| 2 | Kuota & latensi API (Notion ~3 rps, Sheets per-menit) | Halaman lambat/429 | §6: cache, batch, limiter |
| 3 | Edit manual oleh pemilik merusak struktur (kolom digeser, tipe berubah) | Data salah dibaca | Validasi header & per-baris, protected range, tab `_meta`, rekonsiliasi |
| 4 | Float/format sel Sheets (lokal Indonesia: koma/titik desimal) | Nominal salah | Integer + RAW write + parser defensif + tes |
| 5 | Zona waktu server (UTC) | Transaksi masuk bulan salah | Util waktu satu pintu `Asia/Jakarta`, tes batas tengah malam |
| 6 | Notion schema berubah (nama properti diganti) | Mapper gagal | Pemetaan via nama properti terkonfigurasi + cek skema saat start |
| 7 | Vendor lock-in/perubahan API/harga | Gangguan | Repository interface, ekspor rutin |
| 8 | Sheets tidak punya integritas referensial/unik | Duplikat/FK yatim | Validasi di service + rekonsiliasi |
| 9 | Skala: puluhan ribu baris `transactions` | Baca penuh makin lambat | Partisi tab per tahun (`transactions_2026`), cache bulan lampau, atau migrasi |
| 10 | Offline PWA | Tulis gagal tanpa jaringan | MVP online-only 🟡; offline-write ditunda |
| 11 | Tidak ada audit/undo bawaan | Salah edit | `_ops_log`, arsip alih-alih hapus, version history Sheets |

### 10.2 Rencana migrasi ke database nyata (bila perlu)

**Pemicu:** > ~50 ribu baris transaksi atau muat dashboard > 3 dtk meski sudah dicache; kebutuhan relasi/transaksi ketat; kuota sering kena; multi-user.
**Usulan target:** PostgreSQL (mis. Neon/Supabase) + ORM (Drizzle/Prisma), uang `bigint` rupiah, tanggal `timestamptz`.
**Langkah:**
1. Karena semua akses lewat repository, tulis adapter `postgres/` yang memenuhi tes kontrak yang sama.
2. Skrip migrasi: ekspor JSON (§8) → validasi zod → `INSERT` mempertahankan `id` (ULID/UUID) dan `created_at` asli; `transfer_id` jadi FK + constraint.
3. **Dual-run** singkat: baca dari DB baru, bandingkan saldo/ringkasan dengan sumber lama (checksum §8.3), lalu **cutover** per modul (container memilih adapter per modul).
4. Sumber lama dijadikan arsip read-only (jangan dihapus sampai tervalidasi).
5. Modul bisa dimigrasi bertahap (mis. Finance dulu, Notion tetap untuk tugas).

---

## 11. Langkah implementasi bertahap

Tiap langkah = satu PR/commit kecil di `develop` (merge ke `main` oleh pemilik setelah approve). Tidak ada langkah yang mensyaratkan rahasia di repo.

| # | Langkah | Hasil / "selesai bila" |
|---|---|---|
| 0 | Persiapan pemilik (§11.2) | Akun & kredensial siap di luar repo |
| 1 | Fondasi: `lib/` struktur, zod, util `time`/`money`, config env + `.env.example`, `server-only`, error types, logger | Lint/tsc lolos; tes unit money/time |
| 2 | Autentikasi: Google Sign-In + allowlist + middleware + guard di server | Hanya `OWNER_EMAIL` bisa masuk; FR-AUTH-001/003/005 |
| 3 | Adapter Sheets (client, limiter, header check, index id→baris) + adapter memory + tes kontrak | Baca/tulis tab uji |
| 4 | Finance — akun & kategori | FR-FIN-001/005 |
| 5 | Finance — transaksi (income/expense) + saldo & filter | FR-FIN-002/004/006/007/013 |
| 6 | Finance — transfer (idempoten) + rekonsiliasi | FR-FIN-003; §5.1 |
| 7 | Finance — anggaran + arus kas | FR-FIN-008/009/012 |
| 8 | Adapter Notion + Tugas/Proyek/Inbox | FR-TASK-001..004, 007 |
| 9 | Tugas lanjutan: berulang, relasi tujuan | FR-TASK-005/006 |
| 10 | Dashboard terhubung data nyata + cache/revalidate + target < 3 dtk | NFR performa terukur |
| 11 | Habits (check-in, anti-duplikat, streak) | FR-HAB-001..005 |
| 12 | Goals + milestone + progres | MVP Goals |
| 13 | Journal (Notion) + pencarian | MVP Journal |
| 14 | Ekspor CSV/JSON | FR-EXP-001 |
| 15 | Backup terjadwal + restore + verifikasi | FR-BKP-001..003; uji restore sukses |
| 16 | Utang/cicilan, tabungan (Should) | FR-FIN-010/011 |
| 17 | Phase 2: Health, Knowledge, Assets, Bills, Commitments, Growth | Sesuai keputusan §11.1 |
| 18 | Hardening: header keamanan, tes e2e alur utama, audit akses | Acceptance 3.9 |

### 11.1 Keputusan yang masih perlu dari pemilik

1. 🟡 Penyimpanan Habits/Goals/Settings/Health/Assets (usulan: Sheets) dan Journal/Knowledge/Growth/Commitments (usulan: Notion) — setuju atau ubah? Khususnya **Goals**: Sheets (progres numerik) vs Notion (relasi native ke tugas).
2. 🟡 Autentikasi: Google Sign-In + 1 email (usulan) vs passkey/password; masa sesi.
3. 🟡 Hosting (mis. Vercel/lainnya) dan apakah diakses dari luar jaringan rumah — memengaruhi cron backup & domain/HTTPS.
4. 🟡 Lokasi dan frekuensi backup, retensi, serta tempat salinan ekspor.
5. 🟡 Offline PWA: online-only dulu (usulan) atau butuh tulis offline?
6. 🟡 Mata uang: hanya IDR dulu (usulan) atau multi-mata-uang sejak MVP (4.6)?
7. 🟡 Enkripsi isi jurnal sisi-aplikasi (mengorbankan pencarian Notion)?
8. 🟡 Tagihan/langganan: di Sheets (usulan) atau Notion?
9. 🟡 Kebijakan AI (Phase 3): data apa yang boleh dikirim, layanan mana.

### 11.2 Yang perlu disiapkan pemilik (tanpa mengirim rahasia lewat chat)

1. **Notion**: buat *internal integration* (nama mis. "LIFLOO"), kapabilitas minimal; buat halaman induk "LIFLOO" + database sesuai §2 (atau minta skrip setup nanti); *Connect* integration ke halaman tersebut; salin token **langsung ke `.env.local`** (bukan ke chat).
2. **Google Cloud**: buat proyek, aktifkan *Google Sheets API* (+ Drive API bila backup ke Drive), buat **service account**, unduh kunci JSON, ambil `client_email` dan `private_key` ke `.env.local` (jangan menempel isi file di chat/commit; hapus file JSON setelah dipindah ke secret store).
3. **Google Sheets**: buat file Spreadsheet "LIFLOO Finance" di Drive; **Share** hanya ke email service account (Editor); salin ID file dari URL ke `.env.local`.
4. **Google OAuth** (login): buat OAuth client (Web), isi redirect URI sesuai `APP_URL`; simpan client ID/secret di `.env.local`.
5. Aktifkan 2FA pada akun Google dan Notion; siapkan password manager untuk menyimpan cadangan rahasia.
6. Siapkan workspace/file **uji** terpisah dari data nyata untuk pengembangan dan tes.
7. Putuskan butir §11.1, terutama nomor 1–4, sebelum langkah 2 dimulai.

---

*Dokumen ini merancang; belum ada kode, akun, atau panggilan API yang dibuat. Angka kuota dan nama API harus diverifikasi ulang terhadap dokumentasi resmi saat implementasi.*
