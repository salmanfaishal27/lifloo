/**
 * Adapter in-memory (tiruan) untuk seluruh repository. Data hidup selama tab terbuka;
 * dimuat ulang → kembali ke data contoh. Tidak memanggil Notion/Google.
 * Dipakai juga sebagai adapter uji (DATA-ARCHITECTURE §4.3).
 */
import type {
  BackupRecord, Budget, Category, Goal, Habit, HealthData, Snapshot, Transaction, Workspace,
} from "../../domain/types";
import { historyMeta, matchesTxFilter, rebaseAccounts, sortNewestFirst, netEffect } from "../../domain/history";
import type {
  CrudRepository, Repositories, TransactionRepository,
} from "../../repositories";
import { RECATEGORIZE_MAX } from "../../repositories";
import { createSeed } from "./seed";
import { lastId } from "./ids";
import { createMemoryAgenda } from "./agenda";
import { createMemoryDismissals } from "./dismissals";
import { createMemoryDebts, createMemorySavings } from "./debts";
import { createMemoryBillPayments, createMemoryInbox, createMemoryTasks } from "./activities";

import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { isUncategorizedExpense, UNCATEGORIZED } from "../../domain/category-rules";
export { NotFoundError };

function memoryCrud<T extends { id: string }>(initial: T[], prefix: string): CrudRepository<T> {
  let items = structuredClone(initial);
  let counter = lastId(items);
  return {
    async list() {
      return structuredClone(items);
    },
    async create(input) {
      const rec = { ...structuredClone(input), id: `${prefix}${++counter}` } as T;
      items = [...items, rec];
      return structuredClone(rec);
    },
    async update(id, patch) {
      const cur = items.find((x) => x.id === id);
      if (!cur) throw new NotFoundError(`Data ${id}`);
      const next = { ...cur, ...structuredClone(patch) } as T;
      items = items.map((x) => (x.id === id ? next : x));
      return structuredClone(next);
    },
    async remove(id) {
      items = items.filter((x) => x.id !== id);
    },
  };
}

/** Habit memory: tautan goal harus menunjuk goal yang ada (null melepas), sama seperti FK + adapter Supabase. */
function createMemoryHabits(crud: CrudRepository<Habit>, goals: CrudRepository<Goal>): CrudRepository<Habit> {
  async function check(id: string | null | undefined): Promise<void> {
    if (id === undefined || id === null) return;
    if (!(await goals.list()).some((g) => g.id === id)) throw new InvalidInputError("The selected goal was not found or is archived.");
  }
  return {
    ...crud,
    async create(input) { await check(input.goalId); return crud.create(input); },
    async update(id, patch) {
      await check(patch.goalId);
      return crud.update(id, patch);
    },
  };
}

export function createMemoryRepositories(seed: Snapshot = createSeed(), deps: { today?: () => string } = {}): Repositories {
  let categories: Category[] = structuredClone(seed.categories);
  let budgets: Budget[] = structuredClone(seed.budgets);
  let checkins = structuredClone(seed.checkins);
  let health: HealthData = structuredClone(seed.health);
  let workspace: Workspace = structuredClone(seed.workspace);
  let backupCounter = lastId(workspace.backups);
  const accounts = memoryCrud(seed.accounts, "a");
  const txCrud = memoryCrud(seed.transactions, "t");
  const debtsRaw = seed.debts, savingsRaw = seed.savings;
  /** Aturan constraint database: debtId hanya pada expense; savingsGoalId hanya pada transfer ke akun tertaut. */
  async function checkLinks(t: Partial<Transaction>, kind: Transaction["kind"]): Promise<void> {
    if (t.debtId !== undefined) {
      if (kind !== "expense") throw new InvalidInputError("Only an expense can be a debt payment.");
      if (!(await debts.list()).some((d) => d.id === t.debtId)) throw new InvalidInputError("The debt was not found.");
    }
    if (t.savingsGoalId !== undefined) {
      if (kind !== "transfer") throw new InvalidInputError("Only a transfer can be a savings contribution.");
      const g = (await savings.list()).find((x) => x.id === t.savingsGoalId);
      if (!g) throw new InvalidInputError("The savings goal was not found.");
      if (!g.accountId || g.accountId !== t.toAccountId) throw new InvalidInputError("A contribution must go into the account linked to the savings goal.");
    }
  }
  const transactions: TransactionRepository = {
    ...txCrud,
    async create(input) {
      await checkLinks(input, input.kind);
      return txCrud.create(input.kind === "transfer" || input.category ? input : { ...input, category: UNCATEGORIZED });
    },
    async window(from) {
      const [accs, all] = await Promise.all([accounts.list(), txCrud.list()]);
      const inWin = all.filter((t) => t.date >= from);
      const balances = new Map(accs.map((a) => [a.id, a.openingBalance + netEffect(a.id, all)]));
      const first = all.reduce<string | null>((m, t) => (m === null || t.date < m ? t.date : m), null);
      return { accounts: rebaseAccounts(accs, balances, inWin), transactions: inWin, history: historyMeta(from, first) };
    },
    async recategorize(o) {
      if (!Array.isArray(o.ids) || o.ids.length > RECATEGORIZE_MAX) throw new InvalidInputError(`Send at most ${RECATEGORIZE_MAX} transactions at once.`);
      if (o.category.trim().toLowerCase() === UNCATEGORIZED.toLowerCase()) throw new InvalidInputError("Choose a different category than Uncategorized.");
      const cat = categories.find((c) => c.kind === "expense" && c.name === o.category);
      if (!cat) throw new InvalidInputError(`Category "${o.category}" was not found for expense.`);
      if (o.subcategory && !cat.subcategories.includes(o.subcategory)) throw new InvalidInputError(`Subcategory "${o.subcategory}" was not found under "${o.category}".`);
      const want = new Set(o.ids);
      let moved = 0;
      for (const t of await txCrud.list()) {
        if (!want.has(t.id) || !isUncategorizedExpense(t)) continue;
        await txCrud.update(t.id, { category: o.category, subcategory: o.subcategory ?? "" });
        moved++;
      }
      return { moved };
    },
    async page(q) {
      const rows = sortNewestFirst((await txCrud.list()).filter((t) => matchesTxFilter(t, q)));
      const off = q.cursor ? Number(q.cursor) : 0;
      const items = rows.slice(off, off + q.limit);
      return { items, nextCursor: off + q.limit < rows.length ? String(off + q.limit) : null };
    },
  };

  const billCrud = memoryCrud(seed.bills, "c");
  const debts = createMemoryDebts(debtsRaw, txCrud);
  const savings = createMemorySavings(savingsRaw, txCrud, accounts);
  const tasks = createMemoryTasks(seed.tasks, deps);
  const habitCrud = memoryCrud(seed.habits, "h");
  const goalCrud = memoryCrud(seed.goals, "g");
  return {
    dismissals: createMemoryDismissals(),
    accounts,
    transactions,
    debts,
    savings,
    bills: { ...billCrud, ...createMemoryBillPayments(billCrud, txCrud, deps) },
    tasks,
    inbox: createMemoryInbox(seed.inbox, tasks),
    habits: createMemoryHabits(habitCrud, goalCrud),
    goals: goalCrud,
    journal: memoryCrud(seed.journal, "j"),
    notes: memoryCrud(seed.notes, "o"),
    assets: memoryCrud(seed.assets, "s"),
    agenda: createMemoryAgenda(seed.agenda),
    categories: {
      list: async () => structuredClone(categories),
      async create(input) {
        categories = [...categories, structuredClone(input)];
        return structuredClone(input);
      },
      async addSubcategory(category, name) {
        categories = categories.map((c) => (c.name === category ? { ...c, subcategories: [...c.subcategories, name] } : c));
      },
      async update(name, patch) {
        const cur = categories.find((c) => c.name === name);
        if (!cur) throw new NotFoundError(`Category ${name}`);
        const next = { ...cur, ...patch };
        categories = categories.map((c) => (c.name === name ? next : c));
        return structuredClone(next);
      },
      async remove(name) {
        categories = categories.filter((c) => c.name !== name);
      },
    },
    budgets: {
      list: async () => structuredClone(budgets),
      async upsert(b) {
        budgets = budgets.some((x) => x.month === b.month && x.category === b.category)
          ? budgets.map((x) => (x.month === b.month && x.category === b.category ? { ...b } : x))
          : [...budgets, { ...b }];
        return { ...b };
      },
    },
    checkins: {
      list: async (since) => structuredClone(since ? checkins.filter((c) => c.date >= since) : checkins),
      async add(c) {
        if (!checkins.some((x) => x.habitId === c.habitId && x.date === c.date)) checkins = [...checkins, { ...c }];
        return { ...c };
      },
      async remove(habitId, date) {
        checkins = checkins.filter((x) => !(x.habitId === habitId && x.date === date));
      },
      async removeAllForHabit(habitId) {
        checkins = checkins.filter((x) => x.habitId !== habitId);
      },
    },
    health: {
      get: async () => structuredClone(health),
      async update(fn) {
        health = structuredClone(fn(structuredClone(health)));
        return structuredClone(health);
      },
    },
    growth: {
      skills: async () => structuredClone(seed.skills),
      applications: async () => structuredClone(seed.applications),
    },
    workspace: {
      get: async () => structuredClone(workspace),
      async update(patch) {
        workspace = { ...workspace, ...structuredClone(patch) };
        return structuredClone(workspace);
      },
      async addBackup(b) {
        const rec: BackupRecord = { ...structuredClone(b), id: `b${++backupCounter}` };
        workspace = { ...workspace, backups: [rec, ...workspace.backups] };
        return structuredClone(rec);
      },
    },
  };
}
