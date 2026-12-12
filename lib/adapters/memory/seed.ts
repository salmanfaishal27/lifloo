/**
 * Data contoh — dipindahkan dari mockup LIFLOO v0.4 (hari ini = 2026-12-12).
 * Semua nominal rupiah bilangan bulat.
 */
import { addDays, dayOfWeek, DEMO_TODAY } from "../../domain/time";
import type {
  Account, AgendaItem, Asset, Bill, Budget, Category, Goal, Habit, HabitCheckin, JournalEntry, Note,
  Snapshot, Task, Transaction,
} from "../../domain/types";

const TODAY = DEMO_TODAY;

const accounts: Account[] = [
  { id: "a1", name: "BCA Utama", type: "Bank", openingBalance: 12_500_000 },
  { id: "a2", name: "Dompet Tunai", type: "Tunai", openingBalance: 850_000 },
  { id: "a3", name: "GoPay", type: "E-wallet", openingBalance: 325_000 },
  { id: "a4", name: "Dana Darurat (Jago)", type: "Tabungan", openingBalance: 20_000_000 },
  { id: "a5", name: "Rekening Lama Mandiri", type: "Bank", openingBalance: 0, archived: true },
];

const categories: Category[] = [
  { name: "Makan & Minum", kind: "expense", subcategories: ["Restoran", "Belanja dapur"] },
  { name: "Transportasi", kind: "expense", subcategories: ["BBM", "Ojek online", "Parkir"] },
  { name: "Tagihan", kind: "expense", subcategories: ["Listrik", "Internet", "Pulsa"] },
  { name: "Hiburan", kind: "expense", subcategories: ["Streaming", "Wisata"] },
  { name: "Belanja", kind: "expense", subcategories: ["Pakaian", "Rumah tangga"] },
  { name: "Kesehatan", kind: "expense", subcategories: ["Obat", "Dokter"] },
  { name: "Gaji", kind: "income", subcategories: [] },
  { name: "Freelance", kind: "income", subcategories: [] },
  { name: "Lainnya", kind: "income", subcategories: [] },
];

const budgets: Budget[] = Object.entries({
  "Makan & Minum": 2_500_000, Transportasi: 800_000, Tagihan: 1_800_000, Hiburan: 250_000, Belanja: 250_000, Kesehatan: 400_000,
}).map(([category, amount]) => ({ month: "2026-12", category, amount }));

type TxRow = [id: string, date: string, kind: Transaction["kind"], amount: number, acc: string, to: string, cat: string, sub: string, note: string];
const txRows: TxRow[] = [
  ["t1", "2026-12-01", "income", 18500000, "a1", "", "Gaji", "", "Gaji Desember"],
  ["t2", "2026-12-02", "expense", 85000, "a3", "", "Makan & Minum", "Restoran", "Makan siang tim"],
  ["t3", "2026-12-02", "expense", 412000, "a1", "", "Makan & Minum", "Belanja dapur", "Belanja mingguan"],
  ["t4", "2026-12-03", "expense", 350000, "a1", "", "Tagihan", "Listrik", "Token listrik"],
  ["t5", "2026-12-03", "expense", 385000, "a1", "", "Tagihan", "Internet", "Internet bulanan"],
  ["t6", "2026-12-04", "expense", 120000, "a3", "", "Transportasi", "Ojek online", "Ojek ke kantor klien"],
  ["t7", "2026-12-05", "transfer", 3000000, "a1", "a4", "", "", "Setor dana darurat"],
  ["t8", "2026-12-05", "expense", 186000, "a2", "", "Makan & Minum", "Restoran", "Makan malam keluarga"],
  ["t9", "2026-12-06", "expense", 55000, "a3", "", "Hiburan", "Streaming", "Langganan musik"],
  ["t10", "2026-12-07", "expense", 298000, "a1", "", "Belanja", "Pakaian", "Kemeja kerja"],
  ["t11", "2026-12-08", "expense", 240000, "a1", "", "Kesehatan", "Dokter", "Konsultasi dokter umum"],
  ["t12", "2026-12-08", "income", 2750000, "a1", "", "Freelance", "", "Proyek landing page"],
  ["t13", "2026-12-09", "expense", 175000, "a1", "", "Transportasi", "BBM", "BBM motor"],
  ["t14", "2026-12-10", "expense", 460000, "a1", "", "Makan & Minum", "Belanja dapur", "Belanja mingguan"],
  ["t15", "2026-12-11", "expense", 98000, "a3", "", "Makan & Minum", "Restoran", "Kopi & makan siang"],
  ["t16", "2026-12-11", "expense", 150000, "a1", "", "Hiburan", "Wisata", "Tiket pameran"],
  ["t17", "2026-11-01", "income", 18500000, "a1", "", "Gaji", "", "Gaji November"],
  ["t18", "2026-11-04", "expense", 1050000, "a1", "", "Belanja", "Rumah tangga", "Perlengkapan rumah"],
  ["t19", "2026-11-12", "expense", 2100000, "a1", "", "Makan & Minum", "Belanja dapur", "Belanja bulanan"],
  ["t20", "2026-11-20", "expense", 1250000, "a1", "", "Tagihan", "Listrik", "Listrik & internet"],
  ["t21", "2026-11-24", "expense", 640000, "a1", "", "Transportasi", "BBM", "BBM & parkir"],
];
const transactions: Transaction[] = txRows.map(([id, date, kind, amount, accountId, to, category, subcategory, note]) => ({
  id, date, kind, amount, accountId, toAccountId: to || undefined, category, subcategory, note,
}));

const bills: Bill[] = [
  { id: "c1", name: "Listrik PLN (pascabayar)", amount: 350000, dueDate: "2026-12-20", frequency: "Bulanan", paid: false },
  { id: "c2", name: "Internet rumah", amount: 385000, dueDate: "2026-12-03", frequency: "Bulanan", paid: true, paidOn: "2026-12-03" },
  { id: "c3", name: "Netflix", amount: 186000, dueDate: "2026-12-15", frequency: "Bulanan", paid: false, subscription: true },
  { id: "c4", name: "Spotify", amount: 55000, dueDate: "2026-12-06", frequency: "Bulanan", paid: true, paidOn: "2026-12-06", subscription: true },
  { id: "c5", name: "Cicilan ponsel (7/12)", amount: 725000, dueDate: "2026-12-10", frequency: "Bulanan", paid: false },
  { id: "c6", name: "Premi asuransi kesehatan", amount: 1450000, dueDate: "2026-12-28", frequency: "3 bulanan", paid: false },
  { id: "c7", name: "Domain & hosting", amount: 480000, dueDate: "2027-01-05", frequency: "Tahunan", paid: false, subscription: true },
];

const tasks: Task[] = [
  { id: "k1", title: "Kirim laporan pajak tahunan (SPT)", description: "Lampirkan bukti potong dan rekap penghasilan freelance.", status: "Berjalan", priority: "Tinggi", area: "Keuangan", startDate: "2026-12-05", dueDate: "2026-12-10" },
  { id: "k2", title: "Perpanjang STNK motor", description: "", status: "Belum mulai", priority: "Tinggi", area: "Rumah", startDate: "", dueDate: "2026-12-09" },
  { id: "k3", title: "Susun proposal proyek klien Q1", description: "Cakupan, jadwal, dan estimasi biaya.", status: "Berjalan", priority: "Tinggi", area: "Pekerjaan", startDate: "2026-12-10", dueDate: "2026-12-14", goalId: "g2" },
  { id: "k4", title: "Review anggaran Desember", description: "", status: "Belum mulai", priority: "Sedang", area: "Keuangan", startDate: "", dueDate: "2026-12-12" },
  { id: "k5", title: "Servis AC kamar", description: "", status: "Belum mulai", priority: "Sedang", area: "Rumah", startDate: "", dueDate: "2026-12-15" },
  { id: "k6", title: "Beli kado ulang tahun Ibu", description: "", status: "Belum mulai", priority: "Sedang", area: "Keluarga", startDate: "", dueDate: "2026-12-18" },
  { id: "k7", title: "Baca bab 5 Atomic Habits", description: "", status: "Belum mulai", priority: "Rendah", area: "Belajar", startDate: "", dueDate: "2026-12-20" },
  { id: "k8", title: "Backup foto liburan ke drive", description: "", status: "Selesai", priority: "Rendah", area: "Rumah", startDate: "", dueDate: "2026-12-11", doneOn: "2026-12-11" },
  { id: "k9", title: "Booking dokter gigi", description: "", status: "Selesai", priority: "Sedang", area: "Kesehatan", startDate: "", dueDate: "2026-12-13", doneOn: "2026-12-10" },
];

const agendaRaw: Record<string, [string, string, boolean][]> = {
  "2026-12-12": [["08:00", "Rutinitas pagi", true], ["10:00", "Sesi kerja fokus: proposal klien", false], ["13:00", "Administrasi pribadi", false], ["19:00", "Review harian", false]],
  "2026-12-13": [["07:00", "Lari pagi 5 km", false], ["12:00", "Makan siang keluarga", false]],
  "2026-12-14": [["10:00", "Rapat klien (daring)", false], ["16:00", "Kirim proposal Q1", false]],
  "2026-12-15": [["14:00", "Teknisi servis AC datang", false]],
  "2026-12-18": [["19:00", "Makan malam ulang tahun Ibu", false]],
  "2026-12-20": [["09:00", "Review mingguan", false]],
  "2026-12-24": [["18:00", "Misa/kumpul keluarga", false]],
};
let ag = 0;
const agenda: AgendaItem[] = Object.entries(agendaRaw).flatMap(([date, items]) =>
  items.map(([time, title, done]) => ({ id: `ag${++ag}`, date, time, title, done })),
);

const habits: Habit[] = [
  { id: "h1", name: "Olahraga 30 menit", days: [0, 1, 3, 5], target: "30 menit", kind: "bangun" },
  { id: "h2", name: "Baca buku 20 menit", days: [0, 1, 2, 3, 4, 5, 6], target: "20 menit", kind: "bangun" },
  { id: "h3", name: "Meditasi pagi", days: [0, 1, 2, 3, 4, 5, 6], target: "10 menit", kind: "bangun" },
  { id: "h4", name: "Jurnal malam", days: [0, 1, 2, 3, 4, 5, 6], target: "1 entri", kind: "bangun" },
  { id: "h5", name: "Minum 2 liter air", days: [0, 1, 2, 3, 4, 5, 6], target: "2 liter", kind: "bangun" },
  { id: "h6", name: "Kurangi scroll medsos", days: [0, 1, 2, 3, 4, 5, 6], target: "Maks. 60 menit", kind: "kurangi" },
];

/** Parameter pembangkit riwayat check-in contoh: [seed, run (hari berurutan terakhir), today (sudah check-in hari ini)]. */
const habitSeeds: Record<string, [number, number, boolean]> = {
  h1: [2, 3, false], h2: [1, 12, false], h3: [3, 5, true], h4: [4, 2, false], h5: [0, 8, true], h6: [2, 4, false],
};
function genCheckins(): HabitCheckin[] {
  const out: HabitCheckin[] = [];
  for (const h of habits) {
    const [seed, run, todayDone] = habitSeeds[h.id];
    for (let i = 0; i < 30; i++) {
      const d = addDays(TODAY, -i);
      if (!h.days.includes(dayOfWeek(d))) continue;
      const on = i === 0 ? todayDone : i <= run ? true : (i * 3 + seed) % 5 !== 0;
      if (on) out.push({ habitId: h.id, date: d, note: "", time: "07:" + String(10 + ((i * 7) % 50)).padStart(2, "0") });
    }
  }
  const k = out.find((c) => c.habitId === "h2" && c.date === "2026-12-11");
  if (k) k.note = "Selesai bab 4, catatan di Knowledge";
  return out;
}

const goals: Goal[] = [
  { id: "g1", name: "Dana darurat 6× pengeluaran bulanan", description: "Menyiapkan bantalan keuangan untuk 6 bulan pengeluaran rutin.", category: "Keuangan", status: "Aktif", dueDate: "2027-06-30", method: "nilai", target: 60_000_000, unit: "Rp", linkedAccountId: "a4", milestones: [], log: [["2026-12-05", "Saldo bertambah Rp 3.000.000 (transfer)"]] },
  { id: "g2", name: "Luncurkan produk sampingan (MVP)", description: "Dari riset sampai pengguna berbayar pertama.", category: "Karier", status: "Aktif", dueDate: "2027-03-31", method: "milestone", milestones: [
    { id: "m1", title: "Riset pasar", dueDate: "2026-11-05", done: true, doneOn: "2026-11-05" },
    { id: "m2", title: "Prototipe klik", dueDate: "2026-12-01", done: true, doneOn: "2026-12-01" },
    { id: "m3", title: "Uji dengan 10 pengguna", dueDate: "2026-12-28", done: false },
    { id: "m4", title: "Rilis publik", dueDate: "2027-02-15", done: false },
    { id: "m5", title: "Pelanggan berbayar pertama", dueDate: "2027-03-31", done: false },
  ], log: [["2026-12-01", 'Milestone "Prototipe klik" selesai']] },
  { id: "g3", name: "Lari 10 km tanpa berhenti", description: "Meningkatkan jarak lari bertahap setiap pekan.", category: "Kesehatan", status: "Aktif", dueDate: "2027-03-31", method: "nilai", current: 7, target: 10, unit: "km", milestones: [], log: [["2026-12-07", "Jarak terjauh diperbarui ke 7 km"]] },
  { id: "g4", name: "Belajar bahasa Jepang (setara N5)", description: "", category: "Belajar", status: "Dijeda", dueDate: "2027-09-30", method: "milestone", milestones: [
    { id: "m6", title: "Hiragana & katakana", dueDate: "2026-10-15", done: true, doneOn: "2026-10-20" },
    { id: "m7", title: "500 kosakata dasar", dueDate: "2027-03-01", done: false },
    { id: "m8", title: "Ikut tes percobaan", dueDate: "2027-08-01", done: false },
  ], log: [["2026-11-20", "Status diubah ke Dijeda"]] },
  { id: "g5", name: "Liburan keluarga ke Jepang", description: "", category: "Keluarga", status: "Direncanakan", dueDate: "2027-10-30", method: "milestone", milestones: [], log: [] },
];

const journal: JournalEntry[] = [
  { id: "j1", date: "2026-12-11", title: "Hari yang produktif", text: "Draf proposal klien hampir selesai dan olahraga sore terasa ringan. Perlu lebih disiplin menutup laptop sebelum jam 9 malam.", mood: 4, tags: ["kerja", "syukur"] },
  { id: "j2", date: "2026-12-10", title: "Capek tapi lega", text: "Laporan pajak sudah setengah jalan. Tidur kurang, jadi besok mulai lebih pagi dan skip kopi sore.", mood: 3, tags: ["keuangan", "kesehatan"] },
  { id: "j3", date: "2026-12-08", title: "Proyek landing page selesai", text: "Klien puas dan pembayaran masuk. Rayakan dengan makan malam sederhana bersama keluarga.", mood: 5, tags: ["kerja", "syukur"] },
  { id: "j4", date: "2026-12-05", title: "Kurang tidur", text: "Begadang karena menonton terlalu lama. Mood turun sepanjang hari. Rencana: layar mati jam 22.30.", mood: 2, tags: ["kesehatan"] },
  { id: "j5", date: "2026-12-01", title: "Awal bulan baru", text: "Menyusun anggaran Desember dan menetapkan tiga prioritas bulan ini: SPT, proposal klien, dana darurat.", mood: 4, tags: ["review", "keuangan"] },
  { id: "j6", date: "2026-11-29", title: "Review mingguan", text: "Habit baca konsisten, olahraga baru 2 dari 4 sesi. Pekan depan jadwalkan lari pagi hari Minggu.", mood: 3, tags: ["review"] },
];

const notes: Note[] = [
  { id: "o1", title: "Ide produk sampingan", text: "Aplikasi pengingat kontrol rutin untuk lansia — validasi dengan 10 wawancara.", tags: ["ide", "produk"], date: "2026-12-09" },
  { id: "o2", title: "Ringkasan Atomic Habits bab 1–4", text: "Perubahan kecil 1% per hari; fokus pada identitas, bukan hasil. Susun isyarat, hasrat, respons, imbalan.", tags: ["buku", "habit"], date: "2026-12-03" },
  { id: "o3", title: "Pajak penghasilan freelance", text: "Catat semua bukti potong; NPPN 50% untuk peredaran bruto tertentu. Tautan DJP tersimpan di referensi.", tags: ["pajak", "keuangan"], date: "2026-11-27" },
  { id: "o4", title: "Daftar belanja dapur mingguan", text: "Telur, sayur hijau, ikan, tempe, buah, beras 5 kg.", tags: ["rumah"], date: "2026-11-22" },
];

const assets: Asset[] = [
  { id: "s1", name: 'Laptop kerja 14"', boughtOn: "2024-03-12", price: 17_500_000, warrantyUntil: "2026-03-12", nextServiceDate: "2027-01-10", nextServiceTitle: "Bersihkan kipas & pasta termal", estimatedValue: 11_000_000 },
  { id: "s2", name: "Sepeda motor Vario 150", boughtOn: "2022-08-20", price: 24_500_000, warrantyUntil: "2024-08-20", nextServiceDate: "2026-12-09", nextServiceTitle: "Pajak/STNK tahunan", estimatedValue: 17_500_000 },
  { id: "s3", name: "Kulkas 2 pintu", boughtOn: "2023-05-02", price: 5_200_000, warrantyUntil: "2028-05-02", nextServiceDate: "2027-05-02", nextServiceTitle: "Cek freon & seal pintu", estimatedValue: 4_000_000 },
  { id: "s4", name: "Kamera mirrorless", boughtOn: "2025-01-18", price: 14_800_000, warrantyUntil: "2027-01-18", nextServiceDate: "2027-02-01", nextServiceTitle: "Bersihkan sensor", estimatedValue: 12_500_000 },
];

/** Snapshot awal. Selalu mengembalikan salinan baru (aman dimutasi oleh adapter). */
export function createSeed(): Snapshot {
  return structuredClone({
    accounts, transactions, categories, budgets, bills, tasks,
    inbox: [
      { id: "i1", title: "Review anggaran bulanan", done: false },
      { id: "i2", title: "Rencanakan latihan pekan depan", done: false },
      { id: "i3", title: "Rapikan catatan pribadi", done: false },
    ],
    agenda,
    habits,
    checkins: genCheckins(),
    goals,
    journal,
    notes,
    assets,
    health: {
      weight: [["2026-11-14", 69.2], ["2026-11-21", 69.0], ["2026-11-28", 68.8], ["2026-12-02", 68.9], ["2026-12-07", 68.6], ["2026-12-11", 68.4]],
      sleep: [7.0, 6.5, 7.5, 5.5, 7.2, 7.8, 7.3],
      water: 1.6,
      exercise: [["2026-12-11", "Lari ringan", 35, "menit"], ["2026-12-09", "Latihan beban", 45, "menit"], ["2026-12-07", "Lari", 40, "menit"]],
    },
    skills: [["SQL", 70], ["Analitik produk", 55], ["Presentasi", 45], ["Bahasa Jepang", 15]],
    applications: [
      { company: "PT Teknologi Nusantara", role: "Product Analyst", status: "Wawancara HR", updatedOn: "2026-12-15" },
      { company: "Startup Lentera", role: "Data Analyst", status: "Terkirim", updatedOn: "2026-12-04" },
      { company: "Konsultan Arunika", role: "Business Analyst", status: "Ditolak", updatedOn: "2026-11-20" },
    ],
    workspace: {
      prefs: { timezone: "Asia/Jakarta", dateFormat: "short", currency: "IDR", density: "nyaman", autosave: true, backupSchedule: "harian", aiEnabled: false, aiScope: { tx: false, task: false, jr: false, hab: false } },
      widgets: ["activity", "priority", "finance", "habits", "goals", "upcoming", "cal", "focus", "focusmode", "briefing", "inbox", "quote", "vision", "links", "values"].map((id) => ({ id, on: true })),
      top3: {
        day: [["d1", "Kirim proposal klien Q1"], ["d2", "Selesaikan SPT"], ["d3", "Lari 5 km"]],
        week: [["w1", "Uji prototipe dengan 5 pengguna"], ["w2", "Setor dana darurat tambahan"], ["w3", "Review mingguan & rencana pekan depan"]],
      },
      focusRefs: ["d1"],
      links: [["ChatGPT", "https://chatgpt.com"], ["Google Agenda", "https://calendar.google.com"], ["Supabase", "https://supabase.com"], ["Google Gemini", "https://gemini.google.com"], ["n8n", "https://n8n.io"], ["YouTube", "https://youtube.com"]],
      backups: [
        { id: "b1", at: "2026-12-12 02:00", size: "412 KB", auto: true, records: { akun: 5, transaksi: 21, tugas: 9, habit: 6, tujuan: 5, jurnal: 6 } },
        { id: "b2", at: "2026-12-05 02:00", size: "396 KB", auto: true, records: { akun: 5, transaksi: 14, tugas: 8, habit: 6, tujuan: 5, jurnal: 4 } },
        { id: "b3", at: "2026-11-28 21:14", size: "371 KB", auto: false, records: { akun: 4, transaksi: 9, tugas: 7, habit: 5, tujuan: 4, jurnal: 3 } },
      ],
      devices: [
        { id: "v1", name: "Chrome · Windows (perangkat ini)", lastActive: "Aktif sekarang", current: true },
        { id: "v2", name: "Safari · iPhone", lastActive: "Terakhir aktif 11 Des 2026, 21:40", current: false },
      ],
    },
  });
}
