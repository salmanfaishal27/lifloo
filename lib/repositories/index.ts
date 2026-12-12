/**
 * Antarmuka repository per modul. UI dan services HANYA mengenal antarmuka ini
 * (lihat docs/DATA-ARCHITECTURE.md §4). Implementasi:
 *  - `lib/adapters/memory`  → tiruan in-memory berisi data contoh (tahap ini)
 *  - nanti: `lib/adapters/notion` (tugas/jurnal/pengetahuan) dan `lib/adapters/sheets` (keuangan, habit, goals)
 *
 * Semua metode async agar adapter jaringan bisa menggantikan tiruan tanpa mengubah UI.
 */
import type { SuggestionDismissal } from "../domain/financial-health/dismissals";
import type {
  Account, AgendaItem, Asset, BackupRecord, Bill, Budget, Category, Goal, Habit, HabitCheckin,
  HealthData, InboxItem, JobApplication, JournalEntry, Note, Snapshot, Task, Transaction, Workspace,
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
export type TransactionRepository = CrudRepository<Transaction>;
export type BillRepository = CrudRepository<Bill>;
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
export type TaskRepository = CrudRepository<Task>;
export type InboxRepository = CrudRepository<InboxItem>;
export interface AgendaRepository {
  list(): Promise<AgendaItem[]>;
}

/* Habit, Goals → Google Sheets (usulan) */
export type HabitRepository = CrudRepository<Habit>;
export interface CheckinRepository {
  list(): Promise<HabitCheckin[]>;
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

/** Memuat seluruh data untuk satu render UI. */
export async function loadSnapshot(r: Repositories): Promise<Snapshot> {
  const [accounts, transactions, categories, budgets, bills, tasks, inbox, agenda, habits, checkins, goals, journal, notes, assets, health, skills, applications, workspace] =
    await Promise.all([
      r.accounts.list(), r.transactions.list(), r.categories.list(), r.budgets.list(), r.bills.list(),
      r.tasks.list(), r.inbox.list(), r.agenda.list(), r.habits.list(), r.checkins.list(), r.goals.list(),
      r.journal.list(), r.notes.list(), r.assets.list(), r.health.get(), r.growth.skills(),
      r.growth.applications(), r.workspace.get(),
    ]);
  return { accounts, transactions, categories, budgets, bills, tasks, inbox, agenda, habits, checkins, goals, journal, notes, assets, health, skills, applications, workspace };
}

/**
 * Slice 1 yang didukung database (DATA_MODE=supabase): Finance + Settings (workspace.prefs/financeHealth).
 * Modul lain tetap memory. Tugas TIDAK pernah di Supabase (Notion saja).
 */
export type FinanceRepositories = Pick<Repositories, "accounts" | "transactions" | "categories" | "budgets" | "bills">;
