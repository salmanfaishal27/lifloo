/**
 * Tes kontrak Activities (tugas, subtugas, berulang, inbox) + pembayaran tagihan: perilaku yang SAMA pada adapter memory,
 * adapter Supabase (klien palsu) dan jalur HTTP -> route handler -> Supabase (palsu).
 * Fake TIDAK membuktikan RLS/grants/PostgREST nyata; perilaku SQL (complete_task, pay_bill, unpay_bill) diuji di supabase/tests (PGlite).
 */
import { describe, expect, it } from "vitest";
import { ACT_TODAY, makeActHttp, makeActMemory, makeActSupabase, type ActHarness } from "../testing/harness";
import { ConflictError, InvalidInputError, NotFoundError } from "./errors";
import type { Task } from "../domain/types";

const GONE = "00000000-0000-4000-8000-0000000fffff";
const base = { description: "", status: "Not started" as const, priority: "Medium" as const, area: "Work", startDate: "", dueDate: "2026-12-20" };
const tk = (title: string, extra: Partial<Omit<Task, "id">> = {}): Omit<Task, "id"> => ({ title, ...base, ...extra });

async function billSetup(h: ActHarness, o: { freq?: "Monthly" | "One-time"; category?: boolean; due?: string } = {}) {
  const r = h.repos;
  await r.categories.create({ name: "Utilities", kind: "expense", subcategories: [], essential: true, fixed: true, debt: false });
  const acc = await r.accounts.create({ name: "BCA", type: "Bank", purpose: "spendable", openingBalance: 5_000_000 });
  const bill = await r.bills.create({
    name: "Internet", amount: 385_000, dueDate: o.due ?? "2026-12-03", frequency: o.freq ?? "Monthly", paid: false,
    ...(o.category === false ? {} : { category: "Utilities" }),
  });
  return { acc, bill };
}
const billTx = async (h: ActHarness) => (await h.repos.transactions.list()).filter((t) => t.note === "Bill: Internet");

for (const make of [makeActMemory, makeActSupabase, makeActHttp] as const) {
  describe(`Activities repository contract: ${make().name}`, () => {
    it("tasks: create, list, edit, reopen, remove (archived, gone from the list)", async () => {
      const h = make();
      const a = await h.repos.tasks.create(tk("Pay rent", { priority: "High", description: "monthly", area: "Home", startDate: "2026-12-15" }));
      expect(a).toMatchObject({ title: "Pay rent", priority: "High", status: "Not started", area: "Home", dueDate: "2026-12-20", startDate: "2026-12-15" });
      expect(a.subtasks ?? []).toEqual([]);
      const u = await h.repos.tasks.update(a.id, { title: "Pay rent Dec", status: "In progress", priority: "Low", dueDate: "2026-12-22" });
      expect(u).toMatchObject({ title: "Pay rent Dec", status: "In progress", priority: "Low", dueDate: "2026-12-22" });
      const done = await h.repos.tasks.update(a.id, { status: "Done" });
      expect(done.status).toBe("Done");
      expect(done.doneOn).toBe(ACT_TODAY);
      const re = await h.repos.tasks.update(a.id, { status: "Not started" });
      expect(re.status).toBe("Not started");
      expect(re.doneOn).toBeUndefined();
      await h.repos.tasks.remove(a.id);
      await h.repos.tasks.remove(a.id);                       // second remove is a no-op
      expect((await h.repos.tasks.list()).filter((t) => t.id === a.id)).toEqual([]);
      await expect(h.repos.tasks.update(GONE, { title: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("tasks: invalid input is rejected (title, dates, repeat rules)", async () => {
      const h = make();
      await expect(h.repos.tasks.create(tk("   "))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.create(tk("x", { startDate: "2026-12-25", dueDate: "2026-12-20" }))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.create(tk("x", { dueDate: "", recur: { freq: "daily", interval: 1 } }))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.create(tk("x", { recur: { freq: "daily", interval: 0 } }))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.create(tk("x", { recur: { freq: "weekly", interval: 2, days: [1] } }))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.create(tk("x", { recur: { freq: "daily", interval: 1, until: "2026-12-01" } }))).rejects.toBeInstanceOf(InvalidInputError);
      expect(await h.repos.tasks.list()).toEqual([]);
    });

    it("subtasks: add, rename, check, reorder, remove; included in the task; capped at 50", async () => {
      const h = make();
      const t = await h.repos.tasks.create(tk("Move house"));
      const a = await h.repos.tasks.addSubtask(t.id, "Pack");
      const b = await h.repos.tasks.addSubtask(t.id, "Book truck");
      const c = await h.repos.tasks.addSubtask(t.id, "Clean");
      const names = async () => (await h.repos.tasks.list()).find((x) => x.id === t.id)!.subtasks!.map((s) => s.title);
      expect(await names()).toEqual(["Pack", "Book truck", "Clean"]);
      await h.repos.tasks.moveSubtask(c.id, -1);
      expect(await names()).toEqual(["Pack", "Clean", "Book truck"]);
      await h.repos.tasks.moveSubtask(a.id, -1);               // already first: no-op
      await h.repos.tasks.moveSubtask(b.id, 1);                // already last: no-op
      expect(await names()).toEqual(["Pack", "Clean", "Book truck"]);
      expect(await h.repos.tasks.updateSubtask(a.id, { done: true, title: "Pack boxes" })).toMatchObject({ title: "Pack boxes", done: true });
      await h.repos.tasks.removeSubtask(b.id);
      expect(await names()).toEqual(["Pack boxes", "Clean"]);
      await expect(h.repos.tasks.addSubtask(t.id, "  ")).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.tasks.addSubtask(GONE, "x")).rejects.toBeInstanceOf(NotFoundError);
      await expect(h.repos.tasks.updateSubtask(GONE, { done: true })).rejects.toBeInstanceOf(NotFoundError);
      for (let i = 0; i < 48; i++) await h.repos.tasks.addSubtask(t.id, `s${i}`);
      await expect(h.repos.tasks.addSubtask(t.id, "one too many")).rejects.toBeInstanceOf(InvalidInputError);
    });

    it("complete: plain task is done, no successor; repeating it changes nothing", async () => {
      const h = make();
      const t = await h.repos.tasks.create(tk("One-off"));
      const r = await h.repos.tasks.complete(t.id);
      expect(r.next).toBeNull();
      expect(r.task).toMatchObject({ status: "Done", doneOn: ACT_TODAY });
      expect((await h.repos.tasks.complete(t.id)).next).toBeNull();
      expect(await h.repos.tasks.list()).toHaveLength(1);
      await expect(h.repos.tasks.complete(GONE)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("complete: repeating task creates exactly ONE successor; overdue completion lands AFTER today (no pile-up); subtasks are copied unchecked", async () => {
      const h = make();
      const t = await h.repos.tasks.create(tk("Water plants", { dueDate: "2026-12-10", startDate: "2026-12-09", recur: { freq: "daily", interval: 1 } }));
      const s = await h.repos.tasks.addSubtask(t.id, "Balcony");
      await h.repos.tasks.updateSubtask(s.id, { done: true });
      const r = await h.repos.tasks.complete(t.id);
      expect(r.task.status).toBe("Done");
      expect(r.next).toMatchObject({ title: "Water plants", status: "Not started", dueDate: "2026-12-14", startDate: "2026-12-13", recur: { freq: "daily", interval: 1 } });
      expect(r.next!.subtasks!.map((x) => [x.title, x.done])).toEqual([["Balcony", false]]);
      const again = await h.repos.tasks.complete(t.id);
      expect(again.next!.id).toBe(r.next!.id);
      const viaUpdate = await h.repos.tasks.update(t.id, { status: "Done" });
      expect(viaUpdate.status).toBe("Done");
      const all = await h.repos.tasks.list();
      expect(all).toHaveLength(2);
      expect(all.filter((x) => x.status !== "Done")).toHaveLength(1);
      const chain = await h.repos.tasks.complete(r.next!.id);          // completing the successor makes the next one
      expect(chain.next!.dueDate).toBe("2026-12-15");
    });

    it("complete: update({status:'Done'}) on a repeating task goes through the same path (one successor); series ends at 'until'", async () => {
      const h = make();
      const t = await h.repos.tasks.create(tk("Weekly review", { dueDate: "2026-12-14", recur: { freq: "weekly", interval: 1, days: [1, 3] } }));
      await h.repos.tasks.update(t.id, { status: "Done" });
      const list = await h.repos.tasks.list();
      expect(list.filter((x) => x.id !== t.id)).toHaveLength(1);
      expect(list.find((x) => x.id !== t.id)!.dueDate).toBe("2026-12-16");
      const last = await h.repos.tasks.create(tk("Last one", { dueDate: "2026-12-20", recur: { freq: "daily", interval: 1, until: "2026-12-20" } }));
      expect((await h.repos.tasks.complete(last.id)).next).toBeNull();
    });

    it("inbox: capture, check, convert to ONE task (atomic, idempotent), cannot reopen a converted note, remove", async () => {
      const h = make();
      const i = await h.repos.inbox.create({ title: "Call the bank", done: false });
      expect((await h.repos.inbox.list()).map((x) => x.title)).toEqual(["Call the bank"]);
      expect((await h.repos.inbox.update(i.id, { done: true })).done).toBe(true);
      expect((await h.repos.inbox.update(i.id, { done: false })).done).toBe(false);
      await expect(h.repos.inbox.create({ title: "  ", done: false })).rejects.toBeInstanceOf(InvalidInputError);
      const task = await h.repos.inbox.process(i.id, { priority: "High", dueDate: "2026-12-20", area: "Home" });
      expect(task).toMatchObject({ title: "Call the bank", priority: "High", dueDate: "2026-12-20", area: "Home", status: "Not started" });
      const item = (await h.repos.inbox.list()).find((x) => x.id === i.id)!;
      expect(item).toMatchObject({ done: true, processedTaskId: task.id });
      expect((await h.repos.inbox.process(i.id)).id).toBe(task.id);
      expect(await h.repos.tasks.list()).toHaveLength(1);
      await expect(h.repos.inbox.update(i.id, { done: false })).rejects.toBeInstanceOf(InvalidInputError);
      await expect(h.repos.inbox.process(GONE)).rejects.toBeInstanceOf(NotFoundError);
      const j = await h.repos.inbox.create({ title: "temp", done: false });
      await h.repos.inbox.remove(j.id);
      expect((await h.repos.inbox.list()).find((x) => x.id === j.id)).toBeUndefined();
    });

    it("bills: pay creates ONE linked expense, marks paid, creates the next period; replays do not double", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h);
      const op = "dddddddd-0000-4000-8000-000000000001";
      const r = await h.repos.bills.pay(bill.id, { accountId: acc.id, paidOn: "2026-12-04", opId: op });
      expect(r).toMatchObject({ billId: bill.id, created: true });
      expect(r.nextBillId).toBeTruthy();
      const bills = await h.repos.bills.list();
      expect(bills.find((b) => b.id === bill.id)).toMatchObject({ paid: true, paidOn: "2026-12-04" });
      expect(bills.find((b) => b.id === r.nextBillId)).toMatchObject({ paid: false, dueDate: "2027-01-03", name: "Internet", amount: 385_000 });
      const tx = await billTx(h);
      expect(tx).toHaveLength(1);
      expect(tx[0]).toMatchObject({ kind: "expense", amount: 385_000, accountId: acc.id, category: "Utilities", date: "2026-12-04" });
      const replay = await h.repos.bills.pay(bill.id, { accountId: acc.id, paidOn: "2026-12-04", opId: op });
      expect([replay.created, replay.transactionId, replay.nextBillId]).toEqual([false, r.transactionId, r.nextBillId]);
      expect(await billTx(h)).toHaveLength(1);
      expect((await h.repos.bills.list()).filter((b) => b.name === "Internet")).toHaveLength(2);
      await expect(h.repos.bills.pay(bill.id, { accountId: acc.id, opId: "dddddddd-0000-4000-8000-000000000002" })).rejects.toBeInstanceOf(ConflictError);
      expect(await billTx(h)).toHaveLength(1);
    });

    it("bills: a late payment keeps the next period at +1 step from the OLD due date (it looks overdue)", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h, { due: "2026-10-03" });
      const r = await h.repos.bills.pay(bill.id, { accountId: acc.id });
      expect((await h.repos.bills.list()).find((b) => b.id === r.nextBillId)!.dueDate).toBe("2026-11-03");
    });

    it("bills: one-time bill has no successor; a bill without a category cannot be paid (no side effects)", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h, { freq: "One-time" });
      expect((await h.repos.bills.pay(bill.id, { accountId: acc.id })).nextBillId).toBeNull();
      const h2 = make();
      const s2 = await billSetup(h2, { category: false });
      await expect(h2.repos.bills.pay(s2.bill.id, { accountId: s2.acc.id })).rejects.toBeInstanceOf(InvalidInputError);
      expect(await billTx(h2)).toHaveLength(0);
      expect((await h2.repos.bills.list())[0].paid).toBe(false);
      await expect(h2.repos.bills.pay(GONE, { accountId: s2.acc.id })).rejects.toThrow();
    });

    it("bills: unpay archives the payment, restores unpaid, archives the untouched successor; idempotent; pay again restores ONE successor", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h);
      const p1 = await h.repos.bills.pay(bill.id, { accountId: acc.id, paidOn: "2026-12-04" });
      const u = await h.repos.bills.unpay(bill.id);
      expect(u).toMatchObject({ billId: bill.id, undone: true, nextBillArchived: true, transactionId: p1.transactionId });
      expect(await billTx(h)).toHaveLength(0);
      let bills = await h.repos.bills.list();
      expect(bills.find((b) => b.id === bill.id)).toMatchObject({ paid: false });
      expect(bills.find((b) => b.id === bill.id)!.paidOn).toBeUndefined();
      expect(bills.filter((b) => b.name === "Internet")).toHaveLength(1);
      expect(await h.repos.bills.unpay(bill.id)).toMatchObject({ undone: false, transactionId: null });
      const p2 = await h.repos.bills.pay(bill.id, { accountId: acc.id, paidOn: "2026-12-05" });
      expect(p2.created).toBe(true);
      bills = await h.repos.bills.list();
      expect(bills.filter((b) => b.name === "Internet")).toHaveLength(2);
      expect(await billTx(h)).toHaveLength(1);
    });

    it("bills: unpay is refused (nothing changes) when the next period was already paid", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h);
      const p1 = await h.repos.bills.pay(bill.id, { accountId: acc.id, paidOn: "2026-12-04" });
      await h.repos.bills.pay(p1.nextBillId!, { accountId: acc.id, paidOn: "2026-12-13" });
      await expect(h.repos.bills.unpay(bill.id)).rejects.toBeInstanceOf(ConflictError);
      expect((await h.repos.bills.list()).find((b) => b.id === bill.id)!.paid).toBe(true);
      expect(await billTx(h)).toHaveLength(2);
    });

    it("bills: reminders list unpaid bills only, with state by days until due", async () => {
      const h = make();
      const { acc, bill } = await billSetup(h, { due: "2026-12-10" });
      await h.repos.bills.create({ name: "Soon", amount: 1, dueDate: "2026-12-16", frequency: "One-time", paid: false });
      await h.repos.bills.create({ name: "Far", amount: 1, dueDate: "2027-02-01", frequency: "One-time", paid: false });
      const r = await h.repos.bills.reminders();
      expect(r.map((x) => [x.name, x.state])).toEqual([["Internet", "overdue"], ["Soon", "soon"], ["Far", "upcoming"]]);
      expect(r[0].daysUntil).toBe(-3);
      await h.repos.bills.pay(bill.id, { accountId: acc.id });
      expect((await h.repos.bills.reminders()).some((x) => x.billId === bill.id)).toBe(false);
    });
  });
}
