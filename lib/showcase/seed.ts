/**
 * Data demo portofolio publik: SELURUHNYA karangan, dan semua tanggal relatif terhadap `today` agar demo tidak basi.
 * Dasarnya data contoh (adapters/memory/seed.ts) yang digeser; transaksi dibuat per bulan kalender supaya gaji,
 * anggaran, dan grafik bulanan tetap masuk akal pada tanggal berapa pun.
 */
import { createSeed, genCheckins } from "../adapters/memory/seed";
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
  [9, "expense", 175_000, "a1", "", "Transport", "Fuel", "Scooter fuel"],
  [10, "expense", 725_000, "a1", "", "Debt & Installments", "Phone installment", "Phone installment"],
  [11, "expense", 460_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [12, "expense", 98_000, "a3", "", "Food & Drink", "Restaurants", "Coffee & lunch"],
  [14, "income", 2_750_000, "a1", "", "Freelance", "", "Freelance project"],
  [16, "expense", 120_000, "a3", "", "Transport", "Ride-hailing", "Ride to a meeting"],
  [18, "expense", 430_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [20, "expense", 298_000, "a1", "", "Shopping", "Clothing", "Work shirt"],
  [22, "expense", 140_000, "a2", "", "Health", "Medicine", "Pharmacy"],
  [24, "expense", 150_000, "a1", "", "Entertainment", "Outings", "Exhibition ticket"],
  [25, "expense", 445_000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  [27, "expense", 165_000, "a1", "", "Transport", "Fuel", "Scooter fuel"],
];
const FIXED = new Set(["Monthly salary", "Room rent", "Phone installment", "Home internet"]);

function transactions(today: string): Transaction[] {
  const months = [monthOf(today)];
  while (months.length < 4) months.unshift(prevMonth(months[0]));
  let n = 0;
  return months.flatMap((m, mi) => MONTHLY.map(([day, kind, base, accountId, to, category, subcategory, note], i): Transaction => {
    // Variasi kecil yang tetap (bukan acak): server dan browser harus menghasilkan angka yang sama.
    const factor = kind === "transfer" || FIXED.has(note) ? 100 : 88 + ((i * 7 + mi * 5) % 25);
    return { id: `t${++n}`, date: `${m}-${String(day).padStart(2, "0")}`, kind, amount: Math.round((base * factor) / 100_000) * 1000, accountId, toAccountId: to || undefined, category, subcategory, note };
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
  const month = monthOf(today);
  return {
    ...s,
    transactions: transactions(today),
    checkins: genCheckins(today),
    budgets: s.budgets.map((b) => ({ ...b, month, amount: b.category === "Bills" ? 4_500_000 : b.amount })),
    journal: s.journal.map((j) => (j.title === "Start of a new month" ? { ...j, date: `${month}-01` } : j)),
    workspace: { ...s.workspace, profile: { displayName: "Alex" } },
  };
}
