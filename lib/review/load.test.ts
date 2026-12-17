import { describe, expect, it, vi } from "vitest";
import { createMemoryRepositories } from "../adapters/memory";
import { buildReview, reviewPeriod, type Snapshot, type Transaction } from "../domain";
import { loadSnapshot } from "../repositories";
import { loadReviewInput, reflectionFromText, reflectionToText, saveReflection, REVIEW_TX_MAX_PAGES } from "./load";

const TODAY = "2026-12-12";

describe("loadReviewInput (memory adapter)", () => {
  it("full-history snapshot: no window, builds a review from seed data", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const snap = await loadSnapshot(repos);
    const period = reviewPeriod("monthly", TODAY, TODAY);
    const input = await loadReviewInput(repos, snap, period, TODAY);
    expect(input.coverage).toMatchObject({ txFrom: null, doneTasksFrom: null, checkinsFrom: null, activities: true, agenda: true });
    const r = buildReview(period, input, TODAY);
    expect(r.money.available && r.money.txCount).toBeGreaterThan(0);
  });

  it("windowed snapshot: pulls older transactions through the paged API and reports honest coverage", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const old: Transaction = { id: "old1", date: "2026-05-10", kind: "expense", amount: 123, accountId: (await repos.accounts.list())[0].id, category: "Food", subcategory: "", note: "" };
    await repos.transactions.create(old);
    const snap = await loadSnapshot(repos, { windowStart: "2026-07-15" });
    expect(snap.history?.truncated).toBe(true);
    const page = vi.spyOn(repos.transactions, "page");
    const period = reviewPeriod("monthly", "2026-05-20", TODAY);
    const input = await loadReviewInput(repos, snap, period, TODAY);
    expect(page).toHaveBeenCalled();
    expect(page.mock.calls.every(([q]) => q.limit <= 500 && q.to === "2026-07-14")).toBe(true);
    expect(input.coverage.txFrom).toBe(period.prev.start);
    const r = buildReview(period, input, TODAY);
    expect(r.money.available && r.money.expense).toBe(123);
    // tasks done window is 60 days in windowed mode -> honest n/a
    expect(r.tasks.available).toBe(false);
  });

  it("does not fetch when the period is inside the snapshot window", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const snap = await loadSnapshot(repos, { windowStart: "2026-07-15" });
    const page = vi.spyOn(repos.transactions, "page");
    await loadReviewInput(repos, snap, reviewPeriod("weekly", TODAY, TODAY), TODAY);
    expect(page).not.toHaveBeenCalled();
  });

  it("stops after the page cap and narrows the coverage instead of loading unbounded data", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const snap = await loadSnapshot(repos, { windowStart: "2026-07-15" });
    const snapT: Snapshot = { ...snap, history: { windowStart: "2026-07-15", truncated: true, firstTxDate: "2026-01-01" } };
    let n = 0;
    vi.spyOn(repos.transactions, "page").mockImplementation(async () => {
      n++;
      return { items: [{ id: `p${n}`, date: `2026-07-${String(14 - n).padStart(2, "0")}`, kind: "expense", amount: 1, accountId: "a", category: "x", subcategory: "", note: "" }], nextCursor: "more" };
    });
    const input = await loadReviewInput(repos, snapT, reviewPeriod("monthly", "2026-03-10", TODAY), TODAY);
    expect(n).toBe(REVIEW_TX_MAX_PAGES);
    expect(input.coverage.txFrom).toBe("2026-07-09");
    expect(buildReview(reviewPeriod("monthly", "2026-03-10", TODAY), input, TODAY).money.available).toBe(false);
  });

  it("a failing page request never throws; coverage stays at the window", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const snap = await loadSnapshot(repos, { windowStart: "2026-07-15" });
    const snapT: Snapshot = { ...snap, history: { windowStart: "2026-07-15", truncated: true, firstTxDate: "2026-01-01" } };
    vi.spyOn(repos.transactions, "page").mockRejectedValue(new Error("down"));
    const input = await loadReviewInput(repos, snapT, reviewPeriod("monthly", "2026-03-10", TODAY), TODAY);
    expect(input.coverage.txFrom).toBe("2026-07-15");
  });

  it("agenda unavailable module or failing range -> section unavailable", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const snap = await loadSnapshot(repos);
    vi.spyOn(repos.agenda, "range").mockRejectedValue(new Error("no table"));
    const p = reviewPeriod("monthly", "2026-01-10", TODAY);
    const input = await loadReviewInput(repos, snap, p, TODAY);
    expect(input.coverage.agenda).toBe(false);
    expect(buildReview(p, input, TODAY).agenda.available).toBe(false);
  });
});

describe("reflection", () => {
  it("round-trips the three sections", () => {
    const r = { wentWell: "Shipped\n\nthings", learned: "Sleep", focusNext: "" };
    expect(reflectionFromText(reflectionToText(r))).toEqual({ wentWell: "Shipped\n\nthings", learned: "Sleep", focusNext: "" });
  });
  it("saving twice yields ONE journal entry (update, not create)", async () => {
    const repos = createMemoryRepositories(undefined, { today: () => TODAY });
    const period = reviewPeriod("weekly", TODAY, TODAY);
    const before = (await repos.journal.list()).length;
    await saveReflection(repos.journal, await repos.journal.list(), period, { wentWell: "a", learned: "b", focusNext: "c" }, TODAY);
    await saveReflection(repos.journal, await repos.journal.list(), period, { wentWell: "a2", learned: "b", focusNext: "c" }, TODAY);
    const all = await repos.journal.list();
    const mine = all.filter((j) => j.title === "Weekly review 2026-W50");
    expect(all.length).toBe(before + 1);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ tags: ["review", "weekly"], mood: 0 });
    expect(reflectionFromText(mine[0].text).wentWell).toBe("a2");
  });
});
