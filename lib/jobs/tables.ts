/**
 * Tabel data pemilik dalam URUTAN FK (induk dulu). Dipakai backup (dibaca terbalik) dan restore (urut ini).
 * `goals` SEBELUM `habits`: `habits.goal_id` (migrasi 20261219000000) merujuk goals.
 * Tidak termasuk: `backup_runs` (log, dibuat ulang), `owner_allowlist` (konfigurasi akses, berisi email; diisi
 * pemilik lewat SQL saat menyiapkan proyek baru) dan tabel skema `auth`.
 */
export const TABLES = [
  "accounts",
  "categories",
  "bills",
  "debts",
  "savings_goals",
  "transactions",
  "budgets",
  "goals",
  "milestones",
  "goal_logs",
  "goal_task_links",
  "habits",
  "habit_checkins",
  "tasks",
  "task_subtasks",
  "inbox_items",
  "journal_entries",
  "assets",
  "health_logs",
  "agenda_items",
  "app_settings",
  "profiles",
] as const;
export type TableName = (typeof TABLES)[number];

/** Kolom kunci untuk paging keyset. Semua tabel memakai `id`, kecuali `profiles` (PK = owner_id, satu baris per pemilik). */
export const pkOf = (t: TableName): string => (t === "profiles" ? "owner_id" : "id");

/** Kolom turunan (generated) yang tidak boleh ditulis ulang saat restore; dibuang dari ekspor. */
export const SKIP_COLUMNS: Partial<Record<TableName, string[]>> = {
  journal_entries: ["search"],
};

/** FK yang diperiksa untuk integritas backup: [tabel anak, kolom, tabel induk]. */
export const FOREIGN_KEYS: [TableName, string, TableName][] = [
  ["categories", "parent_id", "categories"],
  ["bills", "category_id", "categories"],
  ["savings_goals", "account_id", "accounts"],
  ["transactions", "account_id", "accounts"],
  ["transactions", "category_id", "categories"],
  ["transactions", "bill_id", "bills"],
  ["transactions", "debt_id", "debts"],
  ["transactions", "savings_goal_id", "savings_goals"],
  ["budgets", "category_id", "categories"],
  ["habits", "goal_id", "goals"],
  ["habit_checkins", "habit_id", "habits"],
  ["goals", "linked_account_id", "accounts"],
  ["milestones", "goal_id", "goals"],
  ["goal_logs", "goal_id", "goals"],
  ["goal_task_links", "goal_id", "goals"],
  ["tasks", "goal_id", "goals"],
  ["tasks", "recur_source_id", "tasks"],
  ["task_subtasks", "task_id", "tasks"],
  ["inbox_items", "processed_task_id", "tasks"],
];

export const BACKUP_FORMAT = "lifloo-backup/1";
