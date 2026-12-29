/**
 * Antarmuka repository per modul. UI dan services HANYA mengenal antarmuka ini
 * (lihat docs/DATA-ARCHITECTURE.md §4). Implementasi:
 *  - `lib/adapters/memory`  → tiruan in-memory berisi data contoh (tahap ini)
 *  - nanti: `lib/adapters/notion` (tugas/jurnal/pengetahuan) dan `lib/adapters/sheets` (keuangan, habit, goals)
 *
 * Semua metode async agar adapter jaringan bisa menggantikan tiruan tanpa mengubah UI.
 */
import type { DebtInput, DebtWithProgress, SavingsInput, SavingsWithProgress } from "../domain/debts";
import type { SuggestionDismissal } from "../domain/financial-health/dismissals";
import type {
  Account, AgendaItem, Asset, BackupRecord, Bill, Budget, Category, Goal, Habit, HabitCheckin,
  HealthData, HistoryMeta, InboxItem, JobApplication, JournalEntry, Note, Snapshot, Subtask, Task, Transaction, TxKind, Workspace,
} from "../domain/types";

type WithoutId<T extends { id: string }> = Omit<T, "id">;

/** CRUD dasar. `remove` pada adapter nyata sebaiknya soft-delete/arsip (DATA-ARCHITECTURE §5.5). */
export interface CrudRepository<T extends { id: string }> {
  list(): Promise<T[]>;
  create(input: WithoutId<T>): Promise<T>;
  update(id: string, patch: Partial<WithoutId<T>>): Promise<T>;
  remove(id: string): Promise<void>;
}

/* Keuangan → Google Sheets */
export type AccountRepository = CrudRepository<Account>;
/** Jendela transaksi untuk snapshot: akun dengan saldo awal dikoreksi (lihat domain/history.ts). */
export interface HistoryWindow { accounts: Account[]; transactions: Transaction[]; history: HistoryMeta }
export interface TxPageQuery {
  /** Tanggal YYYY-MM-DD, inklusif. */
  from?: string;
  to?: string;
  /** Transaksi yang melibatkan akun ini (termasuk sebagai tujuan transfer). */
  accountId?: string;
  kind?: TxKind;
  /** Nama kategori induk (termasuk subkategorinya). */
  category?: string;
  /** Catatan memuat teks ini (huruf besar/kecil diabaikan). */
  text?: string;
  /** Satu transaksi atau transfer. */
  id?: string;
  /** 1..TX_PAGE_MAX. */
  limit: number;
  /** Dari `nextCursor` halaman sebelumnya. */
  cursor?: string;
}
export interface TxPage { items: Transaction[]; nextCursor: string | null }
export const TX_PAGE_MAX = 500;
export interface TransactionRepository extends CrudRepository<Transaction> {
  /** Transaksi bertanggal >= `from` + akun dengan saldo awal dikoreksi + metadata riwayat. Saldo tidak berubah dibanding riwayat penuh. */
  window(from: string): Promise<HistoryWindow>;
  /** Riwayat berhalaman, terbaru dulu (tanggal turun). Satu transfer = satu item. */
  page(q: TxPageQuery): Promise<TxPage>;
  /**
   * Pindahkan pengeluaran (atau pemasukan bila `kind: "income"`) yang SAAT INI berkategori "Uncategorized" ke kategori (+ subkategori) lain: maks. 200 id per panggilan,
   * atomik (RPC `recategorize_transactions`), idempoten (id yang sudah dipindah dilewati). Mengembalikan jumlah yang benar-benar dipindah.
   * NotConnectedError bila fungsi database belum diterapkan.
   */
  recategorize(o: { category: string; subcategory?: string; ids: string[]; kind?: "income" | "expense" }): Promise<{ moved: number }>;
}
export const RECATEGORIZE_MAX = 200;
/** Hasil pay_bill (atomik di database): transaksi pembayaran terhubung + tagihan periode berikutnya (bila berulang). */
export interface BillPayResult { billId: string; transactionId: string; nextBillId: string | null; created: boolean }
/** Hasil unpay_bill. `undone:false` = tagihan memang belum dibayar (tanpa efek). */
export interface BillUnpayResult { billId: string; transactionId: string | null; undone: boolean; nextBillArchived: boolean }
export interface BillReminder { billId: string; name: string; amount: number; dueDate: string; frequency: Bill["frequency"]; subscription: boolean; daysUntil: number; state: "overdue" | "today" | "soon" | "upcoming" }
export interface BillRepository extends CrudRepository<Bill> {
  /** Bayar: satu transaksi expense terhubung + tandai lunas (+ periode berikutnya). `opId` = kunci idempotensi; pemanggilan ulang tidak menggandakan. */
  pay(id: string, o: { accountId: string; paidOn?: string; opId?: string }): Promise<BillPayResult>;
  /** Batalkan pembayaran: arsipkan transaksi terhubung, `paid=false`; periode berikutnya yang belum dipakai diarsipkan, yang sudah dipakai = ConflictError. */
  unpay(id: string, opId?: string): Promise<BillUnpayResult>;
  /** Tagihan belum dibayar menurut view `v_bill_reminders`. */
  reminders(): Promise<BillReminder[]>;
}
/** Kriteria kandidat pembayaran utang (pengeluaran yang belum tertaut ke utang mana pun). */
export interface DebtCandidateQuery { category?: string; from?: string; to?: string; /** 1..TX_PAGE_MAX */ limit: number }
export interface DebtLinkResult { linked: number; skipped: number }
export interface DebtUnlinkResult { unlinked: number; skipped: number }
/**
 * Utang yang HARUS dibayar pemilik. `list()` hanya utang aktif (tidak terarsip) beserta total pembayaran terhubung
 * (view `v_debt_progress` di database). Pembayaran = transaksi expense ber-debtId (dibuat lewat `transactions.create({ debtId })`
 * atau ditautkan dengan `link`). `remove` = arsip (data & pembayaran tetap).
 */
export interface DebtRepository {
  list(): Promise<DebtWithProgress[]>;
  create(input: DebtInput): Promise<DebtWithProgress>;
  update(id: string, patch: Partial<DebtInput>): Promise<DebtWithProgress>;
  remove(id: string): Promise<void>;
  /** Pembayaran terhubung (terbaru dulu). */
  payments(id: string): Promise<Transaction[]>;
  /** Pengeluaran yang belum tertaut (untuk dipratinjau sebelum ditautkan). Terbaru dulu. */
  candidates(q: DebtCandidateQuery): Promise<Transaction[]>;
  /** Tautkan MAKS. 200 pengeluaran milik sendiri yang belum tertaut ke utang mana pun. Id lain (income/transfer, sudah tertaut, bukan milik sendiri, terarsip) dilewati. */
  link(id: string, ids: string[]): Promise<DebtLinkResult>;
  /** Lepas tautan (hanya yang tertaut ke utang ini). Transaksinya tidak dihapus. */
  unlink(id: string, ids: string[]): Promise<DebtUnlinkResult>;
}
/**
 * Target tabungan. Setoran = TRANSFER ke akun yang ditautkan ke target (`accountId`); hanya sisi masuk yang membawa savingsGoalId
 * (dibuat lewat `transactions.create({ kind:"transfer", savingsGoalId })`). Belum ada penarikan.
 */
export interface SavingsRepository {
  list(): Promise<SavingsWithProgress[]>;
  create(input: SavingsInput): Promise<SavingsWithProgress>;
  update(id: string, patch: Partial<SavingsInput>): Promise<SavingsWithProgress>;
  remove(id: string): Promise<void>;
  /** Setoran terhubung (transfer), terbaru dulu. */
  contributions(id: string): Promise<Transaction[]>;
}
export const DEBT_CANDIDATE_MAX = TX_PAGE_MAX;

export interface CategoryRepository {
  list(): Promise<Category[]>;
  create(input: Category): Promise<Category>;
  addSubcategory(category: string, name: string): Promise<void>;
  /** Mengubah penanda (essential/fixed/debt) satu kategori. */
  update(name: string, patch: Partial<Pick<Category, "essential" | "fixed" | "debt">>): Promise<Category>;
  remove(name: string): Promise<void>;
}
export interface BudgetRepository {
  list(): Promise<Budget[]>;
  upsert(b: Budget): Promise<Budget>;
}

/* Pekerjaan → Notion */
/** Hasil menyelesaikan tugas: tugas itu + penerusnya bila tugas berulang (tepat satu penerus per tugas asal). */
export interface TaskCompletion { task: Task; next: Task | null }
/** Batas baris yang dimuat di snapshot (payload kecil; lihat docs/PERF-REPORT.md). */
export const TASK_ACTIVE_LIMIT = 500;
export const TASK_DONE_LIMIT = 200;
/** Tugas selesai ditampilkan di snapshot hanya sejak N hari terakhir. */
export const TASK_DONE_WINDOW_DAYS = 60;
export const SUBTASK_MAX = 50;
export interface TaskRepository extends CrudRepository<Task> {
  /** Selesai LEWAT RPC `complete_task` (membuat penerus bila berulang; idempoten). `opId` = id penerus. Membuka kembali tugas = `update(id,{status})`. */
  complete(id: string, opId?: string): Promise<TaskCompletion>;
  addSubtask(taskId: string, title: string, opId?: string): Promise<Subtask>;
  updateSubtask(id: string, patch: { title?: string; done?: boolean }): Promise<Subtask>;
  /** Geser satu posisi dalam tugasnya (-1 naik, 1 turun). */
  moveSubtask(id: string, dir: -1 | 1): Promise<void>;
  /** Arsip (tidak dihapus). */
  removeSubtask(id: string): Promise<void>;
  /** false = tabel Activities belum ada di database (modul "belum tersedia"); diketahui setelah `list()` pertama. */
  available?(): boolean;
}
export interface InboxRepository extends CrudRepository<InboxItem> {
  /** Ubah catatan inbox menjadi tugas (atomik, RPC `process_inbox_item`); ulangan mengembalikan tugas yang sama. */
  process(id: string, o?: { priority?: Task["priority"]; dueDate?: string; area?: string; opId?: string }): Promise<Task>;
}
export interface AgendaRepository extends CrudRepository<AgendaItem> {
  /** Jendela default (hari ini −31 s/d +92 hari), maks. AGENDA_MAX_ROWS baris, urut tanggal+jam. */
  list(): Promise<AgendaItem[]>;
  /** Agenda bertanggal `from`..`to` (inklusif, maks. AGENDA_MAX_SPAN_DAYS hari, maks. AGENDA_MAX_ROWS baris). */
  range(from: string, to: string): Promise<AgendaItem[]>;
  /** false = tabel agenda belum ada di database; diketahui setelah `list()`/`range()` pertama. */
  available?(): boolean;
}

/* Habit, Goals → Google Sheets (usulan) */
export type HabitRepository = CrudRepository<Habit>;
export interface CheckinRepository {
  /** `since` (YYYY-MM-DD) = hanya check-in pada/ setelah tanggal itu; kosong = semua. */
  list(since?: string): Promise<HabitCheckin[]>;
  add(c: HabitCheckin): Promise<HabitCheckin>;
  remove(habitId: string, date: string): Promise<void>;
  removeAllForHabit(habitId: string): Promise<void>;
}
export type GoalRepository = CrudRepository<Goal>;

/* Jurnal, Knowledge → Notion (usulan) */
export type JournalRepository = CrudRepository<JournalEntry>;
export type NoteRepository = CrudRepository<Note>;

/* Fase 2 */
export type AssetRepository = CrudRepository<Asset>;
export interface HealthRepository {
  get(): Promise<HealthData>;
  update(fn: (h: HealthData) => HealthData): Promise<HealthData>;
}
export interface GrowthRepository {
  skills(): Promise<[string, number][]>;
  applications(): Promise<JobApplication[]>;
}

/* Pengaturan & ruang kerja */
export interface WorkspaceRepository {
  get(): Promise<Workspace>;
  update(patch: Partial<Workspace>): Promise<Workspace>;
  addBackup(b: Omit<BackupRecord, "id">): Promise<BackupRecord>;
}

/**
 * Snooze/dismiss saran Financial Health. Disimpan per perangkat (localStorage) lebih dulu;
 * implementasi database nanti cukup mengganti adapter, antarmuka dan UI tidak berubah.
 */
export interface DismissalRepository {
  list(): Promise<SuggestionDismissal[]>;
  /** Sembunyikan sampai dipulihkan. */
  dismiss(key: string): Promise<SuggestionDismissal[]>;
  /** Sembunyikan sampai tanggal `until` (ISO). */
  snooze(key: string, until: string): Promise<SuggestionDismissal[]>;
  restore(key: string): Promise<SuggestionDismissal[]>;
  restoreAll(): Promise<SuggestionDismissal[]>;
}

export interface Repositories {
  dismissals: DismissalRepository;
  accounts: AccountRepository;
  transactions: TransactionRepository;
  categories: CategoryRepository;
  budgets: BudgetRepository;
  bills: BillRepository;
  debts: DebtRepository;
  savings: SavingsRepository;
  tasks: TaskRepository;
  inbox: InboxRepository;
  agenda: AgendaRepository;
  habits: HabitRepository;
  checkins: CheckinRepository;
  goals: GoalRepository;
  journal: JournalRepository;
  notes: NoteRepository;
  assets: AssetRepository;
  health: HealthRepository;
  growth: GrowthRepository;
  workspace: WorkspaceRepository;
}

export interface SnapshotOptions {
  /** Muat transaksi hanya sejak tanggal ini; akun dikembalikan dengan saldo awal terkoreksi dan `history` terisi. */
  windowStart?: string;
  /** Muat check-in hanya sejak tanggal ini. */
  checkinsSince?: string;
}

type Settled<T> = { ok: true; value: T } | { ok: false };
/** Utang/tabungan tidak boleh menjatuhkan seluruh aplikasi: kegagalan dicatat sebagai modul "tidak tersedia" (data kosong, UI memberi tahu). */
const settle = <T,>(p: Promise<T>): Promise<Settled<T>> => p.then((value) => ({ ok: true as const, value }), () => ({ ok: false as const }));

/** Memuat seluruh data untuk satu render UI. Tanpa `opts` = riwayat penuh (mode memory, tes). */
export async function loadSnapshot(r: Repositories, opts: SnapshotOptions = {}): Promise<Snapshot> {
  // `window()` dipanggil PERTAMA (sinkron) agar adapter yang berbagi satu permintaan tahu jendelanya sebelum list() lain berjalan.
  const win = opts.windowStart ? r.transactions.window(opts.windowStart) : null;
  const [w, accountsAll, transactionsAll, categories, budgets, bills, debtsRes, savingsRes, tasks, inbox, agenda, habits, checkins, goals, journal, notes, assets, health, skills, applications, workspace] =
    await Promise.all([
      win, win ? null : r.accounts.list(), win ? null : r.transactions.list(), r.categories.list(), r.budgets.list(), r.bills.list(),
      settle(r.debts.list()), settle(r.savings.list()), r.tasks.list(), r.inbox.list(), r.agenda.list(), r.habits.list(), r.checkins.list(opts.checkinsSince), r.goals.list(),
      r.journal.list(), r.notes.list(), r.assets.list(), r.health.get(), r.growth.skills(),
      r.growth.applications(), r.workspace.get(),
    ]);
  const accounts = w ? w.accounts : accountsAll!;
  const transactions = w ? w.transactions : transactionsAll!;
  const activities = r.tasks.available ? r.tasks.available() : true;
  const agendaOk = r.agenda.available ? r.agenda.available() : true;
  const debtsOk = debtsRes.ok && savingsRes.ok;
  return {
    accounts, transactions, categories, budgets, bills, debts: debtsRes.ok ? debtsRes.value : [], savings: savingsRes.ok ? savingsRes.value : [], tasks, inbox, agenda, habits, checkins, goals, journal, notes, assets, health, skills, applications, workspace,
    ...(activities && debtsOk && agendaOk ? {} : { modules: { activities, ...(debtsOk ? {} : { debts: false }), ...(agendaOk ? {} : { agenda: false }) } }),
    ...(w ? { history: w.history } : {}),
  };
}

/**
 * Slice 1 yang didukung database (DATA_MODE=supabase): Finance + Settings (workspace.prefs/financeHealth).
 * (Tugas/Inbox kini juga di Supabase: lihat adapters/supabase/activities.ts.)
 */
export type FinanceRepositories = Pick<Repositories, "accounts" | "transactions" | "categories" | "budgets" | "bills" | "debts" | "savings">;
