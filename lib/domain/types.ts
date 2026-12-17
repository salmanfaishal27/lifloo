/**
 * Tipe domain LIFLOO. UI dan services hanya mengenal tipe ini, bukan bentuk Notion/Sheets.
 * Nominal rupiah = bilangan bulat; tanggal = ISO `YYYY-MM-DD` (Asia/Jakarta).
 */

import type { FinancialHealthThresholds } from "./financial-health/thresholds";
import type { CategoryRule } from "./category-rules";
import type { DebtWithProgress, SavingsWithProgress } from "./debts";

/* ---------- Keuangan (Google Sheets) ---------- */
export type AccountType = "Bank" | "Cash" | "E-wallet" | "Savings" | "Investment";
/**
 * Tujuan akun untuk Financial Health. `spendable` dihitung sebagai kas untuk tagihan,
 * `emergency` sebagai dana darurat, `other` tidak masuk keduanya.
 */
export type AccountPurpose = "spendable" | "emergency" | "other";
export const ACCOUNT_PURPOSES: readonly AccountPurpose[] = ["spendable", "emergency", "other"];

/** Tujuan bawaan dari jenis akun: Bank, Cash, E-wallet = spendable; lainnya = other. */
export function defaultPurpose(type: AccountType): AccountPurpose {
  return type === "Bank" || type === "Cash" || type === "E-wallet" ? "spendable" : "other";
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  purpose: AccountPurpose;
  /** Saldo awal. Saldo saat ini dihitung dari saldo awal + transaksi (lib/domain/finance.ts). */
  openingBalance: number;
  /**
   * Hanya pada snapshot berjendela: saldo awal SEBENARNYA (tersimpan di database). `openingBalance` di snapshot berjendela
   * = saldo sebelum `history.windowStart`. Form edit akun HARUS memakai nilai ini, bukan `openingBalance`.
   */
  trueOpeningBalance?: number;
  archived?: boolean;
}

export type TxKind = "income" | "expense" | "transfer";
export interface Transaction {
  id: string;
  date: string;
  kind: TxKind;
  amount: number;
  accountId: string;
  /** Hanya untuk transfer. */
  toAccountId?: string;
  category: string;
  subcategory: string;
  note: string;
  /**
   * Kunci idempotensi opsional (UUID) yang dibuat form saat dibuka. Adapter database memakainya agar
   * "coba lagi"/klik ganda tidak menggandakan transaksi. Tidak pernah dikembalikan saat membaca.
   */
  opId?: string;
  /** Pembayaran utang: pengeluaran ini tertaut ke utang tersebut. */
  debtId?: string;
  /** Setoran tabungan: transfer ini (sisi masuk) tertaut ke target tabungan tersebut. */
  savingsGoalId?: string;
}

export interface Category {
  name: string;
  kind: "income" | "expense";
  subcategories: string[];
  /** Kebutuhan pokok (essential) vs diskresioner. */
  essential: boolean;
  /** Pengeluaran tetap (tagihan, sewa, cicilan) vs variabel. */
  fixed: boolean;
  /** Pembayaran utang/cicilan. */
  debt: boolean;
}

export type CategoryFlag = "essential" | "fixed" | "debt";

export interface Budget {
  /** `YYYY-MM` */
  month: string;
  category: string;
  amount: number;
}

export interface Bill {
  id: string;
  name: string;
  amount: number;
  dueDate: string;
  frequency: "One-time" | "Monthly" | "Quarterly" | "Yearly";
  paid: boolean;
  paidOn?: string;
  subscription?: boolean;
  /** Kategori pengeluaran tagihan ini (opsional). Dipakai Financial Health untuk kategori tetap. */
  category?: string;
}

/* ---------- Pekerjaan (Notion) ---------- */
export type TaskStatus = "Not started" | "In progress" | "Done";
export type Priority = "High" | "Medium" | "Low";
export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  area: string;
  startDate: string;
  dueDate: string;
  goalId?: string;
  doneOn?: string;
  /** @deprecated label lama (data contoh memory); gunakan `recur`. */
  repeat?: string;
  /** Pengulangan terstruktur; kosong = tidak berulang. */
  recur?: Recurrence;
  /** Subtugas (satu tingkat), urut. Hanya diisi adapter yang mendukungnya. */
  subtasks?: Subtask[];
  /** Id tugas asal bila ini kejadian berikutnya dari tugas berulang. */
  recurSourceId?: string;
  /** Kunci idempotensi dari klien (dipakai sebagai id baris di database). Tidak dikembalikan. */
  opId?: string;
}

export type RecurFreq = "daily" | "weekly" | "monthly";
export interface Recurrence {
  freq: RecurFreq;
  /** 1..365. */
  interval: number;
  /** Hanya weekly dengan interval 1: hari terpilih (0 = Minggu … 6 = Sabtu). */
  days?: number[];
  /** Tanggal terakhir kejadian (YYYY-MM-DD). */
  until?: string;
}
export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface InboxItem {
  id: string;
  title: string;
  done: boolean;
  /** Tugas hasil pemrosesan (bila sudah diubah menjadi tugas). */
  processedTaskId?: string;
  opId?: string;
}

export interface AgendaItem {
  id: string;
  date: string;
  /** HH:MM; kosong = tanpa jam. */
  time: string;
  title: string;
  done: boolean;
  /** Kunci idempotensi saat membuat (dipakai sebagai id baris). */
  opId?: string;
}

/* ---------- Habit ---------- */
export interface Habit {
  id: string;
  name: string;
  /** Hari terjadwal: 0 = Minggu … 6 = Sabtu */
  days: number[];
  target: string;
  kind: "bangun" | "kurangi";
  archived?: boolean;
  /** Goal yang ditautkan (opsional). Saat menulis: `null` melepas tautan. Tidak ada bila migrasi 20261219000000 belum diterapkan. */
  goalId?: string | null;
  /** Kunci idempotensi opsional saat membuat (UUID); tidak pernah dikembalikan saat membaca. */
  opId?: string;
}
export interface HabitCheckin {
  habitId: string;
  date: string;
  note: string;
  time: string;
}

/* ---------- Goals ---------- */
export type GoalStatus = "Planned" | "Active" | "Paused" | "Done" | "Cancelled";
export interface Milestone {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
  doneOn?: string;
}
export interface Goal {
  id: string;
  name: string;
  description: string;
  category: string;
  status: GoalStatus;
  dueDate: string;
  method: "milestone" | "nilai";
  target?: number;
  current?: number;
  unit?: string;
  /** Bila diisi, nilai saat ini = saldo akun ini (dihitung, bukan disimpan). */
  linkedAccountId?: string;
  milestones: Milestone[];
  log: [date: string, text: string][];
  /** Kunci idempotensi opsional saat membuat (UUID); tidak pernah dikembalikan saat membaca. */
  opId?: string;
}

/* ---------- Jurnal, pengetahuan, dll ---------- */
export type Mood = 0 | 1 | 2 | 3 | 4 | 5;
export interface JournalEntry {
  id: string;
  date: string;
  title: string;
  text: string;
  /** 0 = tanpa mood */
  mood: Mood;
  tags: string[];
  /** Kunci idempotensi opsional saat membuat (UUID); tidak pernah dikembalikan saat membaca. */
  opId?: string;
}
export interface Note {
  id: string;
  title: string;
  text: string;
  tags: string[];
  date: string;
}

export interface Asset {
  id: string;
  name: string;
  boughtOn: string;
  price: number;
  warrantyUntil: string;
  nextServiceDate: string;
  nextServiceTitle: string;
  estimatedValue: number;
  /** Kunci idempotensi opsional saat membuat (UUID); tidak pernah dikembalikan saat membaca. */
  opId?: string;
}

export interface HealthData {
  weight: [date: string, kg: number][];
  sleep: number[];
  water: number;
  exercise: [date: string, name: string, amount: number, unit: string][];
}

export interface JobApplication {
  company: string;
  role: string;
  status: string;
  updatedOn: string;
}

/* ---------- Pengaturan & ruang kerja ---------- */
export interface Preferences {
  timezone: string;
  dateFormat: "short" | "dmy" | "iso";
  currency: "IDR";
  density: "nyaman" | "padat";
  autosave: boolean;
  backupSchedule: "harian" | "mingguan" | "mati";
  aiEnabled: boolean;
  aiScope: { tx: boolean; task: boolean; jr: boolean; hab: boolean };
  /** Versi teks persetujuan data-AI yang disetujui (lihat lib/ai/consent.ts). Kosong/berbeda = harus setuju ulang. */
  aiConsent?: number;
}
export interface WidgetPref {
  id: string;
  on: boolean;
}
export interface Top3 {
  day: [id: string, text: string][];
  week: [id: string, text: string][];
}
export interface BackupRecord {
  id: string;
  at: string;
  size: string;
  auto: boolean;
  records: Record<string, number>;
}
export interface Device {
  id: string;
  name: string;
  lastActive: string;
  current: boolean;
}
/** Identitas pemilik, dari tabel `profiles` (fallback "Owner" bila belum ada baris). */
export interface Profile {
  displayName: string;
}
export interface Workspace {
  /** Nama tampilan pemilik (database); dipakai header. */
  profile: Profile;
  prefs: Preferences;
  /** Ambang Financial Health (nilai default bila tidak diubah). */
  financeHealth: FinancialHealthThresholds;
  widgets: WidgetPref[];
  top3: Top3;
  focusRefs: string[];
  /** Aturan pembersihan Uncategorized (database: app_settings.categoryRules). */
  categoryRules: CategoryRule[];
  links: [name: string, url: string][];
  backups: BackupRecord[];
  devices: Device[];
}

/**
 * Metadata jendela riwayat transaksi pada snapshot. `transactions` hanya memuat tanggal >= `windowStart`;
 * `accounts[].openingBalance` sudah DIKOREKSI menjadi "saldo sebelum windowStart" supaya
 * `accountBalance(acc, transactions)` tetap sama dengan saldo sebenarnya. Riwayat lama lewat GET /api/v1/transactions.
 */
export interface HistoryMeta {
  windowStart: string;
  /** Ada transaksi tersimpan sebelum windowStart (riwayat lebih lama daripada yang dimuat). */
  truncated: boolean;
  /** Tanggal transaksi tertua yang tersimpan (seluruh riwayat), null bila belum ada. */
  firstTxDate: string | null;
}

/** Seluruh data yang dimuat UI. */
export interface Snapshot {
  /** Hanya ada bila snapshot dimuat dengan jendela (mode supabase). Tanpa ini `transactions` = seluruh riwayat. */
  history?: HistoryMeta;
  /** Ketersediaan modul database. `activities:false` = tabel tugas/inbox belum dibuat (migrasi belum diterapkan): data kosong, tulis ditolak. */
  modules?: { activities: boolean; debts?: boolean; agenda?: boolean };
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  bills: Bill[];
  /** Utang (hanya yang harus dibayar pemilik) + total pembayaran terhubung. */
  debts: DebtWithProgress[];
  /** Target tabungan + total setoran terhubung. */
  savings: SavingsWithProgress[];
  tasks: Task[];
  inbox: InboxItem[];
  agenda: AgendaItem[];
  habits: Habit[];
  checkins: HabitCheckin[];
  goals: Goal[];
  journal: JournalEntry[];
  notes: Note[];
  assets: Asset[];
  health: HealthData;
  skills: [name: string, level: number][];
  applications: JobApplication[];
  workspace: Workspace;
}
