/**
 * Fixture skenario dari mockup Financial Health yang disetujui (hari ini = 2026-12-12, Des = 31 hari,
 * hari ke-12, sisa 19 hari). Hanya dipakai tes.
 */
import type { AccountFacts, BillFacts, CategoryFacts, HealthFacts } from "./types";

export const TODAY = "2026-12-12";

/** Kategori: [nama, essential, fixed, anggaran, mtd, bulan lalu (hari sama), 30 hari, debt]. */
export const cat = (name: string, essential: boolean, fixed: boolean, budget: number, mtd: number, prev: number, r30: number, debt = false): CategoryFacts =>
  ({ name, essential, fixed, debt, budget, mtd, prev, r30 });

const CATS: CategoryFacts[] = [
  cat("Housing", true, true, 5_500_000, 5_500_000, 5_500_000, 5_500_000),
  cat("Groceries", true, false, 1_800_000, 820_000, 700_000, 2_300_000),
  cat("Dining out", false, false, 1_200_000, 1_100_000, 780_000, 1_650_000),
  cat("Transport", true, false, 800_000, 295_000, 310_000, 880_000),
  cat("Bills & Utilities", true, true, 2_600_000, 735_000, 700_000, 2_150_000),
  cat("Debt & installments", true, true, 725_000, 725_000, 725_000, 725_000, true),
  cat("Entertainment", false, false, 250_000, 90_000, 120_000, 300_000),
  cat("Shopping", false, false, 800_000, 298_000, 150_000, 1_100_000),
  cat("Health", true, false, 600_000, 240_000, 0, 480_000),
  cat("Subscriptions", false, true, 300_000, 55_000, 55_000, 240_000),
];
const ACCOUNTS: AccountFacts[] = [
  { name: "BCA Main", purpose: "spendable", balance: 9_350_000 },
  { name: "Cash Wallet", purpose: "spendable", balance: 450_000 },
  { name: "GoPay", purpose: "spendable", balance: 280_000 },
  { name: "Emergency Fund (Jago)", purpose: "emergency", balance: 23_000_000 },
];
const BILLS: BillFacts[] = [
  { name: "Netflix", amount: 186_000, dueDate: "2026-12-15", category: "Subscriptions" },
  { name: "PLN electricity", amount: 350_000, dueDate: "2026-12-20", category: "Bills & Utilities" },
  { name: "Health insurance premium", amount: 1_450_000, dueDate: "2026-12-28", category: "Bills & Utilities" },
];

/** Dasar semua skenario; setiap tes menimpa bagian yang berbeda. */
export function makeFacts(over: Partial<HealthFacts> = {}): HealthFacts {
  return structuredClone({
    today: TODAY, historyDays: 120, income30: 21_250_000, loans30: { given: 0, repaid: 0, shared: 0 }, avgMonthlyExpense: 15_100_000,
    categories: CATS, accounts: ACCOUNTS, bills: BILLS, debts: 0,
    counts: { transactions: 96, budgets: 10, bills: 3, goals: 1 }, goalName: "Emergency fund (6 months)", ...over,
  });
}

const withCats = (patch: Record<string, Partial<CategoryFacts>>): CategoryFacts[] =>
  structuredClone(CATS).map((c) => ({ ...c, ...(patch[c.name] ?? {}) }));

/** 1. Needs attention (default sample). */
export const needsAttention = (): HealthFacts => makeFacts();

/** 2. Healthy. */
export const healthy = (): HealthFacts => makeFacts({
  avgMonthlyExpense: 14_200_000,
  accounts: [
    { name: "BCA Main", purpose: "spendable", balance: 13_300_000 },
    { name: "Cash Wallet", purpose: "spendable", balance: 520_000 },
    { name: "GoPay", purpose: "spendable", balance: 380_000 },
    { name: "Emergency Fund (Jago)", purpose: "emergency", balance: 96_000_000 },
  ],
  categories: withCats({
    Groceries: { mtd: 560_000, r30: 1_900_000, prev: 700_000 },
    "Dining out": { mtd: 380_000, r30: 900_000, prev: 780_000 },
    Shopping: { mtd: 150_000, r30: 600_000, prev: 190_000 },
    Entertainment: { mtd: 90_000, r30: 300_000, prev: 120_000 },
  }),
});

/** 3. At risk: anggaran jebol, tagihan > kas, pengeluaran > pemasukan. */
export const atRisk = (): HealthFacts => makeFacts({
  income30: 19_000_000, avgMonthlyExpense: 21_500_000,
  counts: { transactions: 121, budgets: 10, bills: 4, goals: 1 },
  accounts: [
    { name: "BCA Main", purpose: "spendable", balance: 1_650_000 },
    { name: "Cash Wallet", purpose: "spendable", balance: 120_000 },
    { name: "GoPay", purpose: "spendable", balance: 80_000 },
    { name: "Emergency Fund (Jago)", purpose: "emergency", balance: 4_200_000 },
  ],
  bills: [
    { name: "Phone installment", amount: 725_000, dueDate: "2026-12-10", category: "Debt & installments" },
    { name: "Netflix", amount: 186_000, dueDate: "2026-12-15", category: "Subscriptions" },
    { name: "PLN electricity", amount: 350_000, dueDate: "2026-12-20", category: "Bills & Utilities" },
    { name: "Health insurance premium", amount: 1_450_000, dueDate: "2026-12-25", category: "Bills & Utilities" },
  ],
  categories: [
    cat("Housing", true, true, 5_000_000, 5_000_000, 5_000_000, 5_000_000),
    cat("Groceries", true, false, 1_800_000, 2_050_000, 1_500_000, 2_900_000),
    cat("Dining out", false, false, 1_200_000, 1_350_000, 780_000, 2_100_000),
    cat("Transport", true, false, 800_000, 640_000, 600_000, 1_100_000),
    cat("Bills & Utilities", true, true, 2_600_000, 1_900_000, 1_700_000, 2_600_000),
    cat("Debt & installments", true, true, 6_000_000, 5_200_000, 5_200_000, 6_900_000, true),
    cat("Entertainment", false, false, 250_000, 310_000, 150_000, 700_000),
    cat("Shopping", false, false, 800_000, 520_000, 300_000, 1_300_000),
    cat("Health", true, false, 600_000, 380_000, 100_000, 600_000),
    cat("Subscriptions", false, true, 300_000, 55_000, 55_000, 300_000),
  ],
});

/** 4. Not enough data: baru 5 hari, belum ada akun dana darurat. */
export const notEnoughData = (): HealthFacts => makeFacts({
  historyDays: 5, income30: 12_000_000, avgMonthlyExpense: null, goalName: null,
  counts: { transactions: 11, budgets: 5, bills: 2, goals: 0 },
  accounts: [
    { name: "BCA Main", purpose: "spendable", balance: 11_100_000 },
    { name: "Cash Wallet", purpose: "spendable", balance: 300_000 },
  ],
  bills: [
    { name: "Netflix", amount: 186_000, dueDate: "2026-12-15", category: "Subscriptions" },
    { name: "PLN electricity", amount: 350_000, dueDate: "2026-12-20", category: "Bills & Utilities" },
  ],
  categories: [
    cat("Groceries", true, false, 1_500_000, 210_000, 0, 210_000),
    cat("Dining out", false, false, 800_000, 95_000, 0, 95_000),
    cat("Transport", true, false, 600_000, 120_000, 0, 120_000),
    cat("Bills & Utilities", true, true, 1_200_000, 385_000, 0, 385_000),
    cat("Entertainment", false, false, 250_000, 0, 0, 0),
  ],
});

/** 5. No income recorded in the last 30 days. */
export const noIncome = (): HealthFacts => makeFacts({ income30: 0, counts: { transactions: 72, budgets: 10, bills: 3, goals: 1 } });
