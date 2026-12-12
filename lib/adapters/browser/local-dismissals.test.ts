import { describe, expect, it } from "vitest";
import { createMemoryDismissals } from "../memory/dismissals";
import { createLocalStorageDismissals, DISMISSALS_KEY, type KeyValueStorage } from "./local-dismissals";

function fakeStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); } };
}

/** Same contract for every adapter, so the UI never depends on which one is wired in. */
function contract(name: string, make: () => ReturnType<typeof createMemoryDismissals>) {
  describe(`DismissalRepository contract: ${name}`, () => {
    it("starts empty", async () => expect(await make().list()).toEqual([]));
    it("dismiss, snooze and restore", async () => {
      const r = make();
      expect(await r.dismiss("A")).toEqual([{ key: "A" }]);
      expect(await r.snooze("B", "2026-12-13")).toEqual([{ key: "A" }, { key: "B", until: "2026-12-13" }]);
      expect(await r.restore("A")).toEqual([{ key: "B", until: "2026-12-13" }]);
      expect(await r.list()).toEqual([{ key: "B", until: "2026-12-13" }]);
    });
    it("re-dismissing replaces an earlier snooze (and vice versa) for the same key", async () => {
      const r = make();
      await r.snooze("A", "2026-12-13");
      expect(await r.dismiss("A")).toEqual([{ key: "A" }]);
      expect(await r.snooze("A", "2027-01-01")).toEqual([{ key: "A", until: "2027-01-01" }]);
    });
    it("restore of an unknown key is a no-op; restoreAll clears everything", async () => {
      const r = make();
      await r.dismiss("A");
      expect(await r.restore("nope")).toEqual([{ key: "A" }]);
      expect(await r.restoreAll()).toEqual([]);
    });
    it("returned lists are copies", async () => {
      const r = make();
      const l = await r.dismiss("A");
      l.push({ key: "X" });
      expect(await r.list()).toEqual([{ key: "A" }]);
    });
  });
}
contract("memory", () => createMemoryDismissals());
contract("localStorage", () => createLocalStorageDismissals(fakeStorage()));
contract("localStorage unavailable (falls back to memory)", () => createLocalStorageDismissals(null));

describe("localStorage adapter", () => {
  it("persists per device under one key and is read back by a new instance", async () => {
    const st = fakeStorage();
    await createLocalStorageDismissals(st).snooze("BUDGET_OVER:Shopping", "2026-12-19");
    expect(JSON.parse(st.data[DISMISSALS_KEY])).toEqual([{ key: "BUDGET_OVER:Shopping", until: "2026-12-19" }]);
    expect(await createLocalStorageDismissals(st).list()).toEqual([{ key: "BUDGET_OVER:Shopping", until: "2026-12-19" }]);
  });
  it("ignores corrupt or malformed stored data", async () => {
    expect(await createLocalStorageDismissals(fakeStorage({ [DISMISSALS_KEY]: "{not json" })).list()).toEqual([]);
    expect(await createLocalStorageDismissals(fakeStorage({ [DISMISSALS_KEY]: '{"a":1}' })).list()).toEqual([]);
    const mixed = JSON.stringify([{ key: "ok" }, { key: 5 }, null, { key: "s", until: "2026-12-13" }, { key: "bad", until: 7 }]);
    expect(await createLocalStorageDismissals(fakeStorage({ [DISMISSALS_KEY]: mixed })).list()).toEqual([{ key: "ok" }, { key: "s", until: "2026-12-13" }]);
  });
  it("survives a storage that throws (blocked or full)", async () => {
    const throwing: KeyValueStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    const r = createLocalStorageDismissals(throwing);
    expect(await r.dismiss("A")).toEqual([{ key: "A" }]);
  });
});
