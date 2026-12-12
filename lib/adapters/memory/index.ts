/**
 * Adapter in-memory (tiruan) untuk seluruh repository. Data hidup selama tab terbuka;
 * dimuat ulang → kembali ke data contoh. Tidak memanggil Notion/Google.
 * Dipakai juga sebagai adapter uji (DATA-ARCHITECTURE §4.3).
 */
import type {
  BackupRecord, Budget, Category, HealthData, Snapshot, Workspace,
} from "../../domain/types";
import type {
  CrudRepository, Repositories,
} from "../../repositories";
import { createSeed } from "./seed";
import { createMemoryDismissals } from "./dismissals";

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

function memoryCrud<T extends { id: string }>(initial: T[], prefix: string): CrudRepository<T> {
  let items = structuredClone(initial);
  let counter = 1000;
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

export function createMemoryRepositories(seed: Snapshot = createSeed()): Repositories {
  let categories: Category[] = structuredClone(seed.categories);
  let budgets: Budget[] = structuredClone(seed.budgets);
  let checkins = structuredClone(seed.checkins);
  let health: HealthData = structuredClone(seed.health);
  let workspace: Workspace = structuredClone(seed.workspace);
  let backupCounter = 1000;

  return {
    dismissals: createMemoryDismissals(),
    accounts: memoryCrud(seed.accounts, "a"),
    transactions: memoryCrud(seed.transactions, "t"),
    bills: memoryCrud(seed.bills, "c"),
    tasks: memoryCrud(seed.tasks, "k"),
    inbox: memoryCrud(seed.inbox, "i"),
    habits: memoryCrud(seed.habits, "h"),
    goals: memoryCrud(seed.goals, "g"),
    journal: memoryCrud(seed.journal, "j"),
    notes: memoryCrud(seed.notes, "o"),
    assets: memoryCrud(seed.assets, "s"),
    agenda: { list: async () => structuredClone(seed.agenda) },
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
      list: async () => structuredClone(checkins),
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
