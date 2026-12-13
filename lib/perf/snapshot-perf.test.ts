import { describe, it } from "vitest";
import { createServerRepositories } from "../adapters/supabase";
import { CHECKIN_WINDOW_DAYS, addDays, buildFinancialHealth, totalBalance, windowStartFor } from "../domain";
import { loadSnapshot } from "../repositories";
import { synthDb } from "./synth";

const ms = (f: () => void, n = 5) => { const t = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - t) / n; };

describe("PERF windowed", () => {
  it("measure", async () => {
    const { fake, today } = synthDb();
    const repos = createServerRepositories(fake.client);
    const t0 = performance.now();
    const snap = await loadSnapshot(repos, { windowStart: windowStartFor(today), checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS) });
    const load = performance.now() - t0;
    const json = JSON.stringify(snap);
    const parts = Object.fromEntries(Object.entries(snap).map(([k, v]) => [k, JSON.stringify(v).length]));
    const hl = ms(() => buildFinancialHealth(snap, today));
    const tb = ms(() => totalBalance(snap.accounts, snap.transactions));
    console.log("PERF", JSON.stringify({ tx: snap.transactions.length, bytes: json.length, parts, loadMs: Math.round(load), healthMs: +hl.toFixed(2), balanceMs: +tb.toFixed(2) }));
  });
});
