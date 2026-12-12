/**
 * Tipe domain LIFLOO. UI dan services hanya mengenal tipe ini, bukan bentuk Notion/Sheets.
 * Nominal rupiah = bilangan bulat; tanggal = ISO `YYYY-MM-DD` (Asia/Jakarta).
 */

/* ---------- Keuangan (Google Sheets) ---------- */
export type AccountType = "Bank" | "Tunai" | "E-wallet" | "Tabungan" | "Investasi";
export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** Saldo awal. Saldo saat ini dihitung dari saldo awal + transaksi (lib/domain/finance.ts). */
  openingBalance: number;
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
}

export interface Category {
  name: string;
  kind: "income" | "expense";
  subcategories: string[];
}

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
  frequency: "Sekali" | "Bulanan" | "3 bulanan" | "Tahunan";
  paid: boolean;
  paidOn?: string;
  subscription?: boolean;
}

/* ---------- Pekerjaan (Notion) ---------- */
export type TaskStatus = "Belum mulai" | "Berjalan" | "Selesai";
export type Priority = "Tinggi" | "Sedang" | "Rendah";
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
  repeat?: string;
}

export interface InboxItem {
  id: string;
  title: string;
  done: boolean;
}

export interface AgendaItem {
  id: string;
  date: string;
  time: string;
  title: string;
  done: boolean;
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
}
export interface HabitCheckin {
  habitId: string;
  date: string;
  note: string;
  time: string;
}

/* ---------- Goals ---------- */
export type GoalStatus = "Direncanakan" | "Aktif" | "Dijeda" | "Selesai" | "Dibatalkan";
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
export interface Workspace {
  prefs: Preferences;
  widgets: WidgetPref[];
  top3: Top3;
  focusRefs: string[];
  links: [name: string, url: string][];
  backups: BackupRecord[];
  devices: Device[];
}

/** Seluruh data yang dimuat UI. */
export interface Snapshot {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  bills: Bill[];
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
