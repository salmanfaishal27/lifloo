/**
 * Tes kontrak Agenda: perilaku SAMA pada adapter memory, adapter Supabase (klien palsu) dan jalur HTTP -> route -> Supabase (palsu).
 * Fake TIDAK membuktikan RLS/grants nyata; itu diuji di supabase/tests (PGlite).
 */
import { describe, expect, it } from "vitest";
import { makeActHttp, makeActMemory, makeActSupabase } from "../testing/harness";
import { InvalidInputError, NotFoundError } from "./errors";

const GONE = "00000000-0000-4000-8000-0000000fffff";
const OP = "eeeeeeee-0000-4000-8000-0000000000a1";
const ev = (title: string, date = "2026-12-15", extra: Record<string, unknown> = {}) => ({ title, date, time: "", done: false, ...extra });

for (const make of [makeActMemory, makeActSupabase, makeActHttp] as const) {
  describe(`Agenda repository contract: ${make().name}`, () => {
    it("create, list (sorted: time first, no-time last), edit, tick done, remove", async () => {
      const { repos: r } = make();
      const late = await r.agenda.create(ev("Dinner", "2026-12-15", { time: "19:00" }));
      const none = await r.agenda.create(ev("All day"));
      const midnight = await r.agenda.create(ev("Midnight call", "2026-12-15", { time: "00:00" }));
      await r.agenda.create(ev("Earlier day", "2026-12-14", { time: "23:59" }));
      expect(late).toMatchObject({ title: "Dinner", date: "2026-12-15", time: "19:00", done: false });
      expect(none.time).toBe("");
      expect(midnight.time).toBe("00:00");               // 00:00 is a real time, not "empty"
      expect((await r.agenda.list()).map((x) => x.title)).toEqual(["Earlier day", "Midnight call", "Dinner", "All day"]);

      const edited = await r.agenda.update(late.id, { title: "  Family dinner ", time: "18:30", date: "2026-12-16" });
      expect(edited).toMatchObject({ title: "Family dinner", time: "18:30", date: "2026-12-16" });
      expect((await r.agenda.update(late.id, { time: "" })).time).toBe("");        // empty time clears it
      expect((await r.agenda.update(late.id, { done: true })).done).toBe(true);
      expect((await r.agenda.update(late.id, { done: false })).done).toBe(false);

      await r.agenda.remove(late.id);
      await r.agenda.remove(late.id);                    // second remove is a no-op
      expect((await r.agenda.list()).some((x) => x.id === late.id)).toBe(false);
      await expect(r.agenda.update(GONE, { title: "x" })).rejects.toBeInstanceOf(NotFoundError);
    });

    it("the same opId never creates a duplicate", async () => {
      const { repos: r } = make();
      const a = await r.agenda.create(ev("Standup", "2026-12-15", { time: "09:00", opId: OP }));
      const b = await r.agenda.create(ev("Standup", "2026-12-15", { time: "09:00", opId: OP }));
      expect(b.id).toBe(a.id);
      expect((await r.agenda.list()).filter((x) => x.title === "Standup")).toHaveLength(1);
    });

    it("invalid input is rejected and nothing is written", async () => {
      const { repos: r } = make();
      await expect(r.agenda.create(ev("   "))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.create(ev("x".repeat(201)))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.create(ev("x", "2026-02-30"))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.create(ev("x", "15/12/2026"))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.create(ev("x", "2026-12-15", { time: "24:00" }))).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.create(ev("x", "2026-12-15", { time: "9:5" }))).rejects.toBeInstanceOf(InvalidInputError);
      const ok = await r.agenda.create(ev("ok"));
      await expect(r.agenda.update(ok.id, { title: "" })).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.update(ok.id, { date: "2026-13-01" })).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.update(ok.id, { time: "99:99" })).rejects.toBeInstanceOf(InvalidInputError);
      expect(await r.agenda.list()).toHaveLength(1);
    });

    it("range is inclusive, limited in span, and rejects a reversed or malformed range", async () => {
      const { repos: r } = make();
      for (const d of ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01"]) await r.agenda.create(ev(`e ${d}`, d));
      expect((await r.agenda.range("2026-12-01", "2026-12-31")).map((x) => x.date)).toEqual(["2026-12-01", "2026-12-31"]);
      expect(await r.agenda.range("2030-01-01", "2030-01-31")).toEqual([]);
      await expect(r.agenda.range("2026-12-31", "2026-12-01")).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.range("2026-01-01", "2027-12-31")).rejects.toBeInstanceOf(InvalidInputError);
      await expect(r.agenda.range("nope", "2026-12-31")).rejects.toBeInstanceOf(InvalidInputError);
    });
  });
}

describe("Agenda: default window (database adapters)", () => {
  for (const make of [makeActSupabase, makeActHttp] as const) {
    it(`${make().name}: list() is today -31..+92; range() reaches outside it`, async () => {
      const { repos: r } = make();                         // today = 2026-12-13 -> window 2026-11-12 .. 2027-03-15
      for (const d of ["2026-11-11", "2026-11-12", "2027-03-15", "2027-03-16"]) await r.agenda.create(ev(`e ${d}`, d));
      expect((await r.agenda.list()).map((x) => x.date)).toEqual(["2026-11-12", "2027-03-15"]);
      expect((await r.agenda.range("2027-03-16", "2027-03-31")).map((x) => x.date)).toEqual(["2027-03-16"]);
    });
  }
});

describe("Agenda: ownership and graceful unavailability (Supabase fake)", () => {
  it("never sends owner_id; delete is an archive (update), never a DELETE", async () => {
    const h = makeActSupabase();
    const a = await h.repos.agenda.create(ev("Private"));
    await h.repos.agenda.update(a.id, { title: "Private 2" });
    await h.repos.agenda.remove(a.id);
    const writes = h.fake!.writes.filter((w) => w.table === "agenda_items");
    expect(writes.map((w) => w.op)).toEqual(["insert", "update", "update"]);
    for (const w of writes) expect(JSON.stringify(w.payload)).not.toContain("owner_id");
    expect(h.fake!.calls.some((c) => c === "agenda_items.delete")).toBe(false);
    expect((await h.repos.agenda.list())).toEqual([]);
  });

  for (const make of [makeActSupabase, makeActHttp] as const) {
    it(`${make().name}: missing table -> reads are empty with available()=false, writes are refused`, async () => {
      const h = make({ missingTables: ["agenda_items"] });
      expect(h.repos.agenda.available?.()).not.toBe(false);   // unknown until the first read
      expect(await h.repos.agenda.list()).toEqual([]);
      expect(h.repos.agenda.available?.()).toBe(false);
      expect(await h.repos.agenda.range("2026-12-01", "2026-12-31")).toEqual([]);
      await expect(h.repos.agenda.create(ev("x"))).rejects.toMatchObject({ code: "not_connected" });
      await expect(h.repos.agenda.update(GONE, { done: true })).rejects.toMatchObject({ code: "not_connected" });
    });
  }
});
