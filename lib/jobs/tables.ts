/**
 * Tabel data pemilik dalam URUTAN FK (induk dulu). Dipakai backup (dibaca terbalik) dan restore (urut ini).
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
  "habits",
  "habit_checkins",
  "goals",
  "milestones",
  "goal_logs",
  "goal_task_links",
  "journal_entries",
  "assets",
  "health_logs",
  "agenda_items",
  "app_settings",
] as const;
export type TableName = (typeof TABLES)[number];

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
  ["habit_checkins", "habit_id", "habits"],
  ["goals", "linked_account_id", "accounts"],
  ["milestones", "goal_id", "goals"],
  ["goal_logs", "goal_id", "goals"],
  ["goal_task_links", "goal_id", "goals"],
];

export const BACKUP_FORMAT = "lifloo-backup/1";
