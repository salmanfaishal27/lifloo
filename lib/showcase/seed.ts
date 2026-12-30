/**
 * Data demo portofolio publik: SELURUHNYA karangan, dan semua tanggal relatif terhadap `today` agar demo tidak basi.
 * Dasarnya data contoh (adapters/memory/seed.ts) yang digeser; transaksi dibuat per bulan kalender supaya gaji,
 * anggaran, dan grafik bulanan tetap masuk akal pada tanggal berapa pun.
 */
import { createSeed, genCheckins } from "../adapters/memory/seed";
import { UNCATEGORIZED } from "../domain/category-rules";
import type { Snapshot, Transaction } from "../domain/types";
import { addDays, DEMO_TODAY, diffDays, monthOf, prevMonth } from "../domain/time";

type Row = [day: number, kind: Transaction["kind"], amount: number, acc: string, to: string, cat: string, sub: string, note: string];
const MONTHLY: Row[] = [
  [1, "income", 14_000_000, "a1", "", "Salary", "", "Monthly salary"],
  [1, "transfer", 600_000, "a1", "a3", "", "", "Top up e-wallet"],
  [1, "transfer", 500_000, "a1", "a2", "", "", "Cash withdrawal"],
  [2, "expense", 3_200_000, "a1", "", "Bills", "", "Room rent"],
  [2, "expense", 85_000, "a3", "", "Food & Drink", "Restaurants", "Team lunch"],
  [3, "expense", 350_000, "a1", "", "Bills", "Electricity", "Home electricity"],
  [3, "expense", 385_000, "a1", "", "Bills", "Internet", "Home internet"],
  [4, "expense", 412_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [5, "transfer", 3_000_000, "a1", "a4", "", "", "Emergency fund deposit"],
  [6, "expense", 55_000, "a3", "", "Entertainment", "Streaming", "Music streaming"],
  [7, "expense", 186_000, "a2", "", "Food & Drink", "Restaurants", "Family dinner"],
  [8, "expense", 45_000, "a3", "", UNCATEGORIZED, "", "Corner shop"],
  [9, "expense", 175_000, "a1", "", "Transport", "Fuel", "Scooter fuel"],
  [10, "expense", 725_000, "a1", "", "Debt & Installments", "Phone installment", "Phone installment"],
  [11, "expense", 460_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [12, "expense", 98_000, "a3", "", "Food & Drink", "Restaurants", "Coffee & lunch"],
  [14, "income", 2_750_000, "a1", "", "Freelance", "", "Freelance project"],
  [16, "expense", 120_000, "a3", "", "Transport", "Ride-hailing", "Ride to a meeting"],
  [18, "expense", 430_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [19, "expense", 90_000, "a3", "", UNCATEGORIZED, "", "Bookshop"],
  [20, "expense", 298_000, "a1", "", "Shopping", "Clothing", "Work shirt"],
  [22, "expense", 140_000, "a2", "", "Health", "Medicine", "Pharmacy"],
  [24, "expense", 150_000, "a1", "", "Entertainment", "Outings", "Exhibition ticket"],
  [25, "expense", 445_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [27, "expense", 165_000, "a1", "", "Transport", "Fuel", "Scooter fuel"],
];
/** Sekali saja, per bulan (0 = tertua, 3 = bulan ini): contoh pinjaman, cicilan pengembaliannya, dan patungan yang diganti. */
const ONCE: Record<number, Row[]> = {
  2: [[13, "expense", 500_000, "a1", "", "Loans given", "Friend A", "Loan to Friend A"]],
  3: [[1, "income", 200_000, "a1", "", "Loans repaid", "Friend A", "Partial repayment from Friend A"], [2, "income", 40_000, "a3", "", "Shared costs repaid", "", "Friend B's share of the team lunch"]],
};
const FIXED = new Set(["Monthly salary", "Room rent", "Phone installment", "Home internet", ...Object.values(ONCE).flat().map((r) => r[7])]);

function transactions(today: string): Transaction[] {
  const months = [monthOf(today)];
  while (months.length < 4) months.unshift(prevMonth(months[0]));
  let n = 0;
  return months.flatMap((m, mi) => [...MONTHLY, ...(ONCE[mi] ?? [])].map(([day, kind, base, accountId, to, category, subcategory, note], i): Transaction => {
    // Variasi kecil yang tetap (bukan acak): server dan browser harus menghasilkan angka yang sama.
    const factor = kind === "transfer" || FIXED.has(note) ? 100 : 88 + ((i * 7 + mi * 5) % 25);
    return { id: `t${++n}`, date: `${m}-${String(day).padStart(2, "0")}`, kind, amount: Math.round((base * factor) / 100_000) * 1000, accountId, toAccountId: to || undefined, category, subcategory, note, ...(note === "Phone installment" ? { debtId: "d1" } : note === "Emergency fund deposit" ? { savingsGoalId: "s1" } : {}) };
  })).filter((t) => t.date <= today);
}

/** Geser setiap nilai tanggal `YYYY-MM-DD` (boleh diikuti jam) di seluruh struktur. */
function shift<T>(v: T, days: number): T {
  if (typeof v === "string") return (/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(v) ? addDays(v.slice(0, 10), days) + v.slice(10) : v) as T;
  if (Array.isArray(v)) return v.map((x) => shift(x, days)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x, days)])) as T;
  return v;
}

export function createShowcaseSeed(today: string): Snapshot {
  const s = shift(createSeed(), diffDays(today, DEMO_TODAY));
  const month = monthOf(today), txs = transactions(today);
  const sum = (of: (t: Transaction) => boolean) => txs.filter(of).reduce((n, t) => n + t.amount, 0);
  return {
    ...s,
    transactions: txs,
    categories: [...s.categories, ...([[UNCATEGORIZED, "expense"], ["Loans given", "expense"], ["Loans repaid", "income"], ["Shared costs repaid", "income"]] as const)
      .map(([name, kind]) => ({ name, kind, subcategories: name.startsWith("Loans") ? ["Friend A"] : [], essential: false, fixed: false, debt: false }))],
    bills: s.bills.map((b) => (b.name.startsWith("Phone installment") ? { ...b, name: "Laptop installment (1/12)", amount: 650_000 } : b)),
    debts: [
      { id: "d1", name: "Phone installment", principal: 8_700_000, monthlyPayment: 725_000, installmentCount: 12, dueDay: 10, startDate: txs[0].date, settled: false, paid: sum((t) => t.debtId === "d1") },
      { id: "d2", name: "Laptop installment", principal: 7_800_000, monthlyPayment: 650_000, installmentCount: 12, startDate: addDays(today, -30), settled: false, paid: 0 },
    ],
    savings: [{ id: "s1", name: "Emergency fund top-up", targetAmount: 18_000_000, targetDate: addDays(today, 120), accountId: "a4", saved: sum((t) => t.savingsGoalId === "s1") }],
    checkins: genCheckins(today),
    budgets: s.budgets.map((b) => ({ ...b, month, amount: b.category === "Bills" ? 4_500_000 : b.amount })),
    journal: s.journal.map((j) => (j.title === "Start of a new month" ? { ...j, date: `${month}-01` } : j)),
    workspace: { ...s.workspace, profile: { displayName: "Alex" }, categoryRules: [{ id: "r1", text: "corner shop", category: "Food & Drink", subcategory: "Groceries" }] },
  };
}
