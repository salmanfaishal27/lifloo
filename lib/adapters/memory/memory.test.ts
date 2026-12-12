import { describe, expect, it } from "vitest";
import { createMemoryRepositories } from ".";
import { createSeed } from "./seed";
import { accountBalance, totalBalance } from "../../domain/finance";
import { goalProgress } from "../../domain/goals";
import { buildCheckinSet, streak } from "../../domain/habits";
import { loadSnapshot } from "../../repositories";

describe("adapter memory + data contoh", () => {
  it("saldo akun dari data contoh sesuai mockup", async () => {
    const s = await loadSnapshot(createMemoryRepositories());
    const bal = (id: string) => accountBalance(s.accounts.find((a) => a.id === id)!, s.transactions);
    expect(bal("a4")).toBe(23_000_000); // 20 jt + transfer 3 jt
    expect(bal("a1")).toBe(12_500_000 + 18_500_000 + 2_750_000 - (412000 + 350000 + 385000 + 298000 + 240000 + 175000 + 460000 + 150000 + 0) - 3_000_000 + (18_500_000 - 1050000 - 2100000 - 1250000 - 640000));
    expect(totalBalance(s.accounts, s.transactions)).toBeGreaterThan(0);
  });
  it("progres goal dana darurat mengikuti saldo akun terhubung", async () => {
    const s = await loadSnapshot(createMemoryRepositories());
    const g = s.goals.find((x) => x.id === "g1")!;
    expect(goalProgress(g, 23_000_000).pct).toBe(38);
  });
  it("streak contoh: Baca buku 12 hari berurutan terakhir", async () => {
    const s = await loadSnapshot(createMemoryRepositories());
    const h = s.habits.find((x) => x.id === "h2")!;
    expect(streak(h, buildCheckinSet(s.checkins), "2026-12-12")).toBeGreaterThanOrEqual(12);
  });
  it("create/update/remove tidak memutasi seed asli", async () => {
    const seed = createSeed();
    const repo = createMemoryRepositories(seed);
    const t = await repo.tasks.create({ title: "x", description: "", status: "Belum mulai", priority: "Rendah", area: "Rumah", startDate: "", dueDate: "" });
    await repo.tasks.update(t.id, { status: "Selesai" });
    expect((await repo.tasks.list()).find((x) => x.id === t.id)?.status).toBe("Selesai");
    await repo.tasks.remove(t.id);
    expect(seed.tasks.some((x) => x.id === t.id)).toBe(false);
    await expect(repo.tasks.update("nope", {})).rejects.toThrow();
  });
  it("check-in tidak ganda", async () => {
    const r = createMemoryRepositories();
    const before = (await r.checkins.list()).length;
    await r.checkins.add({ habitId: "h2", date: "2026-12-11", note: "", time: "08:00" });
    expect((await r.checkins.list()).length).toBe(before);
  });
});
