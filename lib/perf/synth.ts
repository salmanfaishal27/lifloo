/** Data sintetis ala pemilik (tiga akun, ±4.400 transaksi, transfer = 2 baris) langsung ke fake Supabase. Hanya untuk tes/ukur. */
import { addDays } from "../domain/time";
import { createFakeSupabase, FAKE_USER } from "../testing/fake-supabase";

export interface SynthOptions { days?: number; today?: string; perDay?: number; checkinDays?: number; seed?: number }

/** PRNG deterministik (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function synthDb(o: SynthOptions = {}) {
  const today = o.today ?? "2026-12-13";
  const days = o.days ?? 1750; // ±Mar 2022 - Des 2026 = 4,75 tahun
  const perDay = o.perDay ?? 2.5;
  const rand = rng(o.seed ?? 7);
  const fake = createFakeSupabase();
  const T = (n: string) => fake.tbl(n);
  let n = 0;
  const id = (p: string) => `${p}0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const base = { owner_id: FAKE_USER, archived_at: null, created_at: "2026-01-01T00:00:00Z", updated_at: "" };
  const accIds = ["BRI", "BCA", "Jago"].map((name, i) => {
    const r = { id: id("a"), ...base, name, type: "bank", purpose: i === 1 ? "emergency" : "spendable", opening_balance: 1_000_000 * (i + 1), sort_order: i };
    T("accounts").push(r);
    return r.id;
  });
  const cats = [["Food", "expense", true], ["Transport", "expense", true], ["Shopping", "expense", false], ["Bills", "expense", true], ["Salary", "income", false]] as const;
  const catIds = cats.map(([name, kind, ess], i) => {
    const r = { id: id("c"), ...base, name, kind, parent_id: null, sort_order: i, is_essential: ess, is_fixed: name === "Bills", is_debt: false };
    T("categories").push(r);
    return { id: r.id, kind };
  });
  for (let d = days; d >= 0; d--) {
    const date = addDays(today, -d);
    const k = Math.floor(perDay) + (rand() < perDay - Math.floor(perDay) ? 1 : 0);
    for (let i = 0; i < k; i++) {
      const r = rand();
      const acc = accIds[Math.floor(rand() * 3)];
      if (r < 0.06) {
        const to = accIds[(accIds.indexOf(acc) + 1) % 3];
        const g = id("g"), amount = 50_000 * (1 + Math.floor(rand() * 40));
        for (const [dir, a] of [["out", acc], ["in", to]] as const) {
          T("transactions").push({ id: id("t"), ...base, tx_date: date, type: "transfer", account_id: a, category_id: null, amount, note: "Transfer", transfer_group_id: g, transfer_direction: dir });
        }
      } else {
        const income = r < 0.12;
        const pool = catIds.filter((c) => c.kind === (income ? "income" : "expense"));
        T("transactions").push({
          id: id("t"), ...base, tx_date: date, type: income ? "income" : "expense", account_id: acc, category_id: pool[Math.floor(rand() * pool.length)].id,
          amount: 10_000 * (1 + Math.floor(rand() * (income ? 600 : 80))), note: `QRIS payment merchant ${Math.floor(rand() * 9999)}`, transfer_group_id: null, transfer_direction: null,
        });
      }
    }
  }
  const habitIds = [id("h"), id("h"), id("h")];
  habitIds.forEach((h, i) => T("habits").push({ id: h, ...base, name: `Habit ${i}`, icon: "flame", days: [0, 1, 2, 3, 4, 5, 6], kind: "bangun", sort_order: i }));
  const cd = o.checkinDays ?? 60;
  for (const h of habitIds) for (let d = 0; d < cd; d++) T("habit_checkins").push({ id: id("k"), ...base, habit_id: h, checkin_date: addDays(today, -d), note: "", checked_at: `${addDays(today, -d)}T08:00:00Z` });
  return { fake, accIds, today };
}
