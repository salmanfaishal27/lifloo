/** Keluaran domain dari snapshot berjendela HARUS sama dengan dari riwayat penuh untuk lookback yang dipakai UI. */
import { describe, expect, it } from "vitest";
import { createServerRepositories } from "../adapters/supabase";
import {
  CHECKIN_WINDOW_DAYS, accountBalance, addDays, buildCheckinSet, buildFinancialHealth, monthOf, prevMonth, spentInCategory, streak, sumByKind, monthRange,
  totalBalance, windowStartFor, type Habit,
} from "../domain";
import { loadSnapshot } from "../repositories";
import { synthDb } from "./synth";

describe("windowed snapshot == full snapshot for domain outputs", () => {
  it("Financial Health report, monthly summaries, category spend and balances (many 'today' values)", async () => {
    const { fake } = synthDb({ days: 1750, today: "2026-12-13" });
    const repos = createServerRepositories(fake.client);
    const full = await loadSnapshot(repos);
    const todays = ["2026-12-13", "2026-12-01", "2026-11-30", "2026-10-31", "2026-09-15", "2026-06-30", "2026-03-01", "2025-12-31", "2025-02-28"];
    for (const today of todays) {
      const win = await loadSnapshot(repos, { windowStart: windowStartFor(today) });
      expect(win.transactions.length).toBeLessThan(full.transactions.length);
      expect(win.history?.truncated).toBe(true);
      // Financial Health: identik kecuali hitungan "transaksi" (jendela) yang hanya label sumber.
      const a = buildFinancialHealth(full, today), b = buildFinancialHealth(win, today);
      const strip = (r: typeof a) => ({ ...r, counts: { ...r.counts, transactions: 0 } });
      expect(strip(b)).toEqual(strip(a));
      expect(b.counts.transactions).toBeLessThanOrEqual(a.counts.transactions);
      // ringkasan bulanan (bulan ini + bulan lalu), pengeluaran per kategori (dasar anggaran)
      const m = monthOf(today);
      for (const mm of [m, prevMonth(m)]) {
        const r = monthRange(mm);
        expect(sumByKind(win.transactions, "income", r)).toBe(sumByKind(full.transactions, "income", r));
        expect(sumByKind(win.transactions, "expense", r)).toBe(sumByKind(full.transactions, "expense", r));
        for (const c of full.categories) expect(spentInCategory(win.transactions, c.name, mm)).toBe(spentInCategory(full.transactions, c.name, mm));
      }
      // saldo akun & total
      for (const acc of full.accounts) expect(accountBalance(win.accounts.find((x) => x.id === acc.id)!, win.transactions)).toBe(accountBalance(acc, full.transactions));
      expect(totalBalance(win.accounts, win.transactions)).toBe(totalBalance(full.accounts, full.transactions));
    }
  });

  it("history length drives 'historyDays' correctly even when the window is shorter than the history", async () => {
    const { fake } = synthDb({ days: 400, today: "2026-12-13" });
    const repos = createServerRepositories(fake.client);
    const full = await loadSnapshot(repos);
    const win = await loadSnapshot(repos, { windowStart: windowStartFor("2026-12-13") });
    expect(buildFinancialHealth(win, "2026-12-13").historyDays).toBe(buildFinancialHealth(full, "2026-12-13").historyDays);
    expect(buildFinancialHealth(win, "2026-12-13").historyDays).toBeGreaterThan(300);
  });

  it("check-in window keeps streaks identical (streak looks back at most 400 days)", async () => {
    const { fake, today } = synthDb({ checkinDays: 450 });
    const repos = createServerRepositories(fake.client);
    const full = await loadSnapshot(repos);
    const win = await loadSnapshot(repos, { windowStart: windowStartFor(today), checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS) });
    expect(win.checkins.length).toBeLessThan(full.checkins.length);
    const fs = buildCheckinSet(full.checkins), ws = buildCheckinSet(win.checkins);
    for (const h of full.habits as Habit[]) expect(streak(h, ws, today)).toBe(streak(h, fs, today));
    expect(streak(full.habits[0], ws, today)).toBe(400);
  });
});

describe("snapshot size and CPU budget (30-day, 4.4k-transaction owner)", () => {
  it("windowed snapshot is >85% smaller and under 150 KB; mapping stays fast", async () => {
    const { fake, today } = synthDb();
    const repos = createServerRepositories(fake.client);
    const full = JSON.stringify(await loadSnapshot(repos)).length;
    const t0 = performance.now();
    const win = await loadSnapshot(repos, { windowStart: windowStartFor(today), checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS) });
    const ms = performance.now() - t0;
    const small = JSON.stringify(win).length;
    expect(small).toBeLessThan(150_000);
    expect(small).toBeLessThan(full * 0.15);
    expect(ms).toBeLessThan(500);
  });
});
