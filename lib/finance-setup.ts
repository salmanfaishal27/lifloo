/**
 * Pengisian awal yang aman dan eksplisit (dipicu pemilik lewat tombol "Create default categories").
 * Hanya membuat apa yang BELUM ada; tidak menimpa, tidak menghapus, bukan seed.sql dan bukan data contoh.
 * Bekerja di atas antarmuka repository sehingga sama untuk adapter mana pun.
 */
import type { Category } from "./domain/types";
import type { FinanceRepositories } from "./repositories";
import { ConflictError } from "./repositories/errors";

type DefaultCategory = Pick<Category, "name" | "kind" | "subcategories" | "essential" | "fixed" | "debt">;

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { name: "Food & Drink", kind: "expense", subcategories: ["Restaurants", "Groceries"], essential: true, fixed: false, debt: false },
  { name: "Transport", kind: "expense", subcategories: ["Fuel", "Ride-hailing", "Parking"], essential: true, fixed: false, debt: false },
  { name: "Bills", kind: "expense", subcategories: ["Electricity", "Internet", "Phone credit"], essential: true, fixed: true, debt: false },
  { name: "Entertainment", kind: "expense", subcategories: ["Streaming", "Outings"], essential: false, fixed: false, debt: false },
  { name: "Shopping", kind: "expense", subcategories: ["Clothing", "Household"], essential: false, fixed: false, debt: false },
  { name: "Health", kind: "expense", subcategories: ["Medicine", "Doctor"], essential: true, fixed: false, debt: false },
  { name: "Debt & Installments", kind: "expense", subcategories: [], essential: true, fixed: true, debt: true },
  { name: "Salary", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
  { name: "Freelance", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
  { name: "Other", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
];

export const DEFAULT_ACCOUNT = { name: "Cash", type: "Cash", purpose: "spendable", openingBalance: 0 } as const;

export interface SetupResult { categoriesCreated: number; accountCreated: boolean }

export async function ensureFinanceDefaults(repos: FinanceRepositories): Promise<SetupResult> {
  const [cats, accts] = await Promise.all([repos.categories.list(), repos.accounts.list()]);
  let categoriesCreated = 0;
  for (const c of DEFAULT_CATEGORIES) {
    if (cats.some((x) => x.kind === c.kind && x.name.toLowerCase() === c.name.toLowerCase())) continue;
    try {
      await repos.categories.create({ ...c, subcategories: [...c.subcategories] });
      categoriesCreated++;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e; // klik ganda: sudah dibuat permintaan lain
    }
  }
  let accountCreated = false;
  if (accts.length === 0) {
    try {
      await repos.accounts.create({ ...DEFAULT_ACCOUNT });
      accountCreated = true;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
    }
  }
  return { categoriesCreated, accountCreated };
}
