# Financial Health — rumus, ambang, aturan saran, dan batasan

Fitur: tab **Financial Health** di Finance, kartu ringkas **Financial health** di Overview, tautan satu baris di Finance › Summary, dan **Settings › Financial health** (ambang). Dirancang dari mockup yang disetujui pemilik (artifact `CPgYwXv4wo4DpzamXWrNmN`); tabel spesifikasi aturan di mockup adalah sumber kebenaran, dan kode di `lib/domain/financial-health/` mengikutinya.

## Batasan penting

- **Panduan umum, bukan nasihat keuangan, pajak, atau investasi.** LIFLOO tidak pernah menyarankan membeli produk investasi. Teks ini juga tampil di UI di bawah judul *Suggestions*.
- **Tanpa AI.** Status, indikator, dan saran dihasilkan aturan deterministik dari data pemilik sendiri. Slot "AI insights" hanya kerangka nonaktif dan baca-saja: tombolnya dimatikan, tidak membaca data apa pun, dan tidak bisa mengubah data.
- **Tanpa skor.** Label hanya kata: *Healthy*, *Needs attention*, *At risk*, atau *Not enough data yet*.
- Ambang adalah **aturan praktis**, bukan standar mutlak; pemilik dapat mengubahnya.
- Tren pengeluaran hanya informasi dan tidak pernah mengubah label.

## Cara kerja (kode)

Semua fungsi murni: tanpa I/O, tanpa `Date.now`; "hari ini" selalu parameter (`getToday()` di UI). Nominal bilangan bulat rupiah; persen dihitung `pembilang × 100 ÷ penyebut` (tanpa derau floating-point), proyeksi dibulatkan eksplisit (`Math.round`).

| Berkas | Isi |
|---|---|
| `thresholds.ts` | `FinancialHealthThresholds`, default, `validateThresholds`, `resolveThresholds`, definisi formulir Settings |
| `facts.ts` | `buildHealthFacts(data, today)`: agregasi transaksi/akun/anggaran/tagihan menjadi fakta per kategori |
| `indicators.ts` | `computeIndicators(facts, thresholds)`: 9 indikator (8 terskor + tren) |
| `overall.ts` | `computeOverall`: label keseluruhan |
| `suggestions.ts` | `SUGGESTION_RULES` (17 baris) dan `computeSuggestions` |
| `dismissals.ts` | `isHidden`, `snoozeOptions`, `splitByDismissals` |
| `index.ts` | `evaluateFinancialHealth(facts, thresholds)` dan `buildFinancialHealth(snapshot, today, thresholds)` |

### Data yang dibaca

- **Transaksi** (income/expense; transfer dan pinjaman tidak pernah dihitung, lihat *Pinjaman dan patungan*), **akun** (`purpose`: `spendable | emergency | other`; bawaan dari jenis: Bank/Cash/E-wallet = spendable), **kategori** (penanda `essential`, `fixed`, `debt`), **anggaran** bulan berjalan, **tagihan belum dibayar** (opsional berkategori), **sisa utang** (`totalOutstandingDebt`; `null` bila modul utang tidak tersedia, bukan nol).
- `historyDays` = hari sejak transaksi pertama (inklusif). Rata-rata pengeluaran bulanan = rata-rata sampai 3 bulan kalender penuh sebelum bulan ini yang seluruhnya tercakup riwayat. Bila hasilnya ≤ 0 (patungan yang diganti melebihi belanja), rata-rata dianggap belum ada.

### Pinjaman dan patungan

Berlaku untuk **semua** total di LIFLOO, bukan hanya di sini. Aturannya ada di satu tempat: `moneyRole` dan `sumByKind` di `lib/domain/finance.ts`.

| Catatan | Saldo akun | Total |
|---|---|---|
| Pengeluaran berkategori **Loans given** | berkurang | tidak dihitung di mana pun |
| Pemasukan berkategori **Loans repaid** | bertambah | tidak dihitung di mana pun |
| Pemasukan berkategori **Shared costs repaid** | bertambah | bukan pemasukan; mengurangi total pengeluaran pada tanggal diterima |

- Nama dicocokkan bersama jenisnya, tanpa membedakan huruf besar/kecil dan spasi di awal/akhir. **Mengganti nama kategori mematikan aturan ini.**
- Patungan yang diganti tidak bisa dibagi ke satu kategori, karena catatannya tidak menyebut kategori asal. Rincian kategori menampilkannya sebagai baris negatif sendiri, dan persentase kategori dihitung dari belanja sebelum penggantian.
- Anggaran, proyeksi akhir bulan, tren, porsi *essential*, dan hari belanja pada *Cash vs bills* dihitung per kategori, jadi memakai belanja **sebelum** penggantian. Savings rate dan rata-rata bulanan memakai total **sesudah** penggantian.
- Total pengeluaran bisa negatif bila penggantian melebihi belanja pada periode itu; savings rate kemudian bisa di atas 100%.
- View SQL `v_monthly_cashflow` dan `v_budget_realization` tetap mentah. Aplikasi tidak memakainya untuk total; `v_monthly_cashflow` hanya dipakai verifikasi backup/restore.

## Label keseluruhan (dievaluasi dari atas, yang pertama cocok menang)

0. **Not enough data yet**: hari catatan < `minDays` (14) **atau** tanpa pemasukan 30 hari terakhir. Tidak ada label; indikator yang tidak butuh riwayat (anggaran, kas vs tagihan) tetap tampil dan masih bisa memicu saran kritis.
1. **At risk**: kas vs tagihan *At risk*, **atau** savings rate *At risk* (< 5%, termasuk negatif), **atau** pengeluaran bulan berjalan > total anggaran.
2. **Needs attention**: bukan At risk, dan ada indikator terskor yang *Needs attention* atau *At risk*.
3. **Healthy**: semua indikator terskor *On track*.

Dana darurat rendah, total saldo rendah (bahkan minus), utang tinggi, atau porsi kebutuhan pokok tinggi **saja** hanya menghasilkan *Needs attention*, tidak pernah *At risk*.

## Sembilan indikator dan ambang default

| Indikator | Rumus | Jendela | On track | Needs attention | At risk |
|---|---|---|---|---|---|
| Savings rate | (pemasukan − pengeluaran) ÷ pemasukan × 100 | 30 hari bergulir | ≥ 20% | 5% s/d < 20% | < 5% |
| Emergency fund | saldo akun *emergency* ÷ rata-rata pengeluaran bulanan | saldo hari ini; rata-rata 3 bulan penuh | ≥ 6 bln | 1 s/d < 6 bln | < 1 bln |
| Budget adherence | belanja ÷ anggaran per kategori; kategori variabel punya penanda laju (belanja ÷ hari berjalan × hari dalam bulan); kategori tetap = belanja + tagihan jatuh tempo bulan ini | bulan kalender | tak ada ≥ 80% dan tak ada laju > 110% | ada 80–100% atau laju > 110% | ada yang > 100% |
| Cash vs bills | saldo *spendable* ÷ tagihan belum dibayar jatuh tempo ≤ 14 hari (yang lewat jatuh tempo ikut) | hari ini → +14 hari | ≥ 1,5× atau tanpa tagihan | 1× s/d < 1,5× | < 1× |
| Total balance | (saldo **semua** akun aktif − sisa utang − tagihan belum dibayar jatuh tempo ≤ 14 hari, yang lewat jatuh tempo ikut) ÷ rata-rata pengeluaran bulanan | saldo hari ini; rata-rata 3 bulan penuh | ≥ 3 bln | 1 s/d < 3 bln | < 1 bln, atau hasilnya ≤ 0 |
| Debt payments | pembayaran kategori *debt* ÷ pemasukan × 100 | 30 hari bergulir | ≤ 15% | > 15% s/d 35% | > 35% |
| Essential vs discretionary | belanja kategori *essential* ÷ pemasukan × 100 | 30 hari bergulir | ≤ 60% | > 60% s/d 75% | > 75% |
| Projected month-end | Σ variabel: belanja ÷ hari berjalan × hari dalam bulan; Σ tetap: belanja + tagihan bulan ini; dibanding Σ anggaran | bulan kalender (proyeksi) | ≤ 100% | > 100% s/d 125% | > 125% |
| Spending trend | (belanja sejak awal bulan − belanja pada hari yang sama bulan lalu) ÷ bulan lalu × 100, kategori variabel | bulan berjalan vs hari sama bulan lalu | hanya informasi: *Up* bila ≥ +25% **dan** ≥ Rp 100.000; *Down* bila ≤ −10%; *New* bila bulan lalu 0 dan ≥ Rp 100.000 | | |

Syarat data: savings/debt/essential butuh pemasukan > 0 dan ≥ `minDays`; dana darurat butuh akun *emergency* dan satu bulan penuh pengeluaran; proyeksi butuh anggaran dan ≥ 7 hari dalam bulan; tren butuh bulan sebelumnya. Kas vs tagihan selalu dihitung.

**Total balance**, rincian:
- Akun arsip dan nilai aset perkiraan tidak ikut.
- Bila ada sisa utang yang dikurangkan, tagihan berkategori *debt* dilewati agar cicilan tidak dihitung dua kali; kartu menyebut nominal yang dilewati.
- Bila utang tidak dapat dimuat (`modules.debts` = false), utang **tidak** dianggap nol: kartu dan saran menulis bahwa utang tidak ikut dihitung.
- Butuh minimal satu akun aktif. Hasil positif juga butuh satu bulan penuh pengeluaran; hasil ≤ 0 langsung *At risk* tanpa rata-rata.
- Bukan aturan kritis: sendirian hanya menghasilkan *Needs attention*.

## Aturan saran (prioritas, lalu urutan tabel, lalu nominal terbesar)

| ID | Prioritas | Pemicu | Tautan |
|---|---|---|---|
| `BILL_OVERDUE` | 1 Critical | tagihan belum dibayar lewat jatuh tempo (satu saran per tagihan) | Commitments |
| `CASH_SHORT` | 1 Critical | kas *spendable* < tagihan 14 hari | Accounts |
| `NO_INCOME` | 1 Critical | ≥ 14 hari catatan tetapi tak ada pemasukan 30 hari | Transactions |
| `FEW_DAYS` | 1 Critical | hari catatan < 14 | Transactions |
| `OVERSPEND` | 1 Critical | pengeluaran > pemasukan 30 hari (savings rate < 0%) | Budgets |
| `BUDGET_OVER` | 2 High | kategori melebihi anggaran | Budgets |
| `BUDGET_NEAR` | 3 Medium | kategori variabel ≥ 80% anggaran, belum lewat | Budgets |
| `BUDGET_FIXED` | 3 Medium | kategori tetap: belanja + tagihan bulan ini > anggaran | Budgets |
| `BUDGET_PACE` | 3 Medium | variabel, di bawah near-limit, laju > 110% (≥ 7 hari berjalan) | Budgets |
| `PROJECTION` | 3 (2 bila At risk) | proyeksi akhir bulan > 100% total anggaran | Budgets |
| `SAVINGS_LOW` | 3 (2 bila At risk) | 0% ≤ savings rate < 20% | Budgets |
| `DEBT_HIGH` | 3 (2 bila At risk) | utang > 15% pemasukan | Commitments |
| `BALANCE_LOW` | 3 (2 bila At risk) | total saldo setelah utang dan tagihan < 3 bulan pengeluaran | Budgets |
| `EMERGENCY` | 3 (2 bila At risk) | cakupan dana darurat < target | Goals |
| `ESSENTIAL` | 3 (2 bila At risk) | kebutuhan pokok > 60% pemasukan | Categories |
| `TREND` | 4 Low | kategori teratas naik ≥ 25% dan ≥ Rp 100.000, tanpa saran anggaran sendiri (maks. 1) | Transactions |
| `ALL_GOOD` | 4 Low | status siap dan tak ada saran lain | Settings |

Satu saran anggaran per kategori (Over > Near/Fixed > Pace). Teks judul, alasan, dan dampak memakai angka pemilik sendiri (template di `SUGGESTION_RULES`). Saran emergency memakai contoh 10% pemasukan per bulan dan tonggak 3 bulan lebih dulu bila cakupan < 3 bulan. Default tampilan 4 saran; sisanya di "Show N more".

### Snooze / dismiss

Dismiss menyembunyikan sampai dipulihkan; snooze menyembunyikan sampai besok / 7 hari / tanggal 1 bulan depan, lalu saran muncul lagi (dihitung ulang dari data). Disimpan **per perangkat** (localStorage, kunci `lifloo_fh_dismissals`) lewat `DismissalRepository` (`lib/repositories`), adapter `lib/adapters/browser/local-dismissals.ts`. Memindahkannya ke database cukup dengan adapter baru di `lib/container.ts`; UI tidak berubah. Kunci saran stabil, mis. `BUDGET_OVER:Shopping`.

## Pengaturan ambang

Settings › Financial health: semua nilai di tabel di atas (plus `billDays`, `minDays`, `trendPct`, `trendMin`). Validasi: angka ≥ 0; ambang risiko harus di sisi yang benar dari ambang baik; `budNear` 1–100, `minDays` 1–90, `billDays` 1–60; ambang risiko kas ≤ 1×. Galat per kolom, fokus pindah ke kolom pertama yang salah. Data tersimpan yang belum punya `balGood`/`balRisk` dimuat dengan default (tanpa migrasi). *Reset to defaults* mengisi formulir dengan default; tekan *Save thresholds* untuk menerapkan. Disimpan di `workspace.financeHealth` (data contoh; di Supabase nanti `app_settings` kunci `financeHealth`).

## Data baru dan migrasi

- Akun: `purpose` (`spendable | emergency | other`) di form Accounts. Kategori pengeluaran: `essential`, `fixed`, `debt` di form kategori dan kotak centang di Categories. Tagihan: `category` opsional.
- `supabase/migrations/20261212020000_financial_health_columns.sql`: `accounts.purpose` (default aman `other`; *backfill* dari jenis akun hanya saat kolom pertama dibuat) dan `categories.is_essential/is_fixed/is_debt` (default false). Aman dijalankan ulang. Belum dijalankan di proyek Supabase nyata.

## Perbedaan dari mockup

- Label tab di Finance: **Financial Health** (bukan "Health", agar tidak bentrok dengan menu sidebar Health). Tab pertama tetap bernama "Summary" (di mockup "Overview").
- Snooze/dismiss: per perangkat lewat `DismissalRepository` (di mockup hanya memori). Tidak ada tombol *Undo* di toast; pemulihan lewat daftar "Dismissed or snoozed" (+ *Restore all*).
- Validasi tambahan: ambang risiko kas tidak boleh > 1× (agar kritis "kas di bawah tagihan" tetap bermakna).
- Indikator tren menjadi "no data" bila tak ada riwayat bulan lalu sama sekali (di mockup hanya saat riwayat pendek).
- Kategori sampel baru "Debt & Installments" (essential + fixed + debt) dan tagihan sampel diberi kategori; rentang tanggal memakai gaya UI yang ada ("1–12 Dec 2026").
- Tautan saran ke tab Finance memakai `?tab=` (mis. `/finance?tab=budgets`); tautan dari saran di dalam Finance langsung berpindah tab.

## Pengujian

`npm test`: indikator (tiap rumus: kasus normal, tepat di ambang, ±Rp 1, data kosong, tanpa pemasukan, kas tak cukup untuk tagihan, anggaran jebol), label (At risk vs Needs attention), tiap aturan saran, validasi ambang, fakta dari data mentah, snooze/dismiss, dan adapter localStorage. Skenario fixture dari mockup: needs-attention, healthy, at-risk, not enough data, no income (`fixtures.ts`). Uji PGlite untuk migrasi: lihat `supabase/README.md`.
