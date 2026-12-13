import type { Account, Asset, Bill, Budget, Category, Goal, Habit, HabitCheckin, HealthData, InboxItem, JournalEntry, Task } from "../domain/types";
import type { TxPage } from "../repositories";
import { TX_PAGE_MAX } from "../repositories";
import type { ExportData } from "./datasets";
import type { ExportScope } from "./build";
import { fetchAllTransactions, type PaginateOptions } from "./paginate";

/** Pembaca GET JSON (menerima jalur setelah /api/v1, mengembalikan `data`). Dipasang pada `createCaller().call` di browser. */
export type ApiGet = <T>(path: string) => Promise<T>;

export interface ExportProgress { step: string; pages?: number; rows?: number }
export interface CollectOptions extends Omit<PaginateOptions, "onPage" | "signal"> {
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}

interface FinanceSnap { accounts: Account[]; categories: Category[]; budgets: Budget[]; bills: Bill[] }
interface LifeSnap { habits: Habit[]; checkins: HabitCheckin[]; goals: Goal[]; journal: JournalEntry[]; assets: Asset[]; health: HealthData }
interface ActSnap { tasks: Task[]; inbox: InboxItem[]; available?: boolean }

/**
 * Kumpulkan data sesuai cakupan lewat API yang sudah ada. Transaksi diambil BERHALAMAN (500/halaman, berurutan, berjeda);
 * snapshot keuangan di sini hanya dipakai untuk akun/kategori/anggaran/tagihan (transaksinya diabaikan; riwayat penuh dari halaman).
 */
export async function collectExport(scope: ExportScope, get: ApiGet, o: CollectOptions = {}): Promise<ExportData> {
  const progress = o.onProgress ?? (() => {});
  progress({ step: "Loading accounts, categories, budgets and bills" });
  const fin = await get<FinanceSnap>("/finance/snapshot");
  const qs = new URLSearchParams({ limit: String(TX_PAGE_MAX) });
  if (scope.kind === "range") { if (scope.from) qs.set("from", scope.from); if (scope.to) qs.set("to", scope.to); }
  const transactions = await fetchAllTransactions(
    (cursor) => { const q = new URLSearchParams(qs); if (cursor) q.set("cursor", cursor); return get<TxPage>(`/transactions?${q}`); },
    { ...o, onPage: ({ pages, rows }) => progress({ step: "Loading transactions", pages, rows }) },
  );
  const data: ExportData = { accounts: fin.accounts, transactions, categories: fin.categories, budgets: fin.budgets, bills: fin.bills };
  if (scope.kind !== "all") return data;
  progress({ step: "Loading tasks and inbox" });
  const act = await get<ActSnap>("/activities/snapshot");
  data.activitiesAvailable = act.available !== false;
  data.tasks = act.tasks; data.inbox = act.inbox;
  progress({ step: "Loading habits, goals, journal, assets and health" });
  const life = await get<LifeSnap>("/life/snapshot");
  Object.assign(data, { habits: life.habits, checkins: life.checkins, goals: life.goals, journal: life.journal, assets: life.assets, health: life.health });
  return data;
}
