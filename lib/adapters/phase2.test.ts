/**
 * PHASE 2: di mode supabase tidak ada data contoh yang bisa muncul, modul tak-terhubung menolak tulis
 * (NotConnectedError), dan nama pemilik datang dari database (fallback aman "Owner").
 */
import { describe, expect, it } from "vitest";
import { createServerRepositories } from "./supabase";
import { createSupabaseSettings, parseProfile } from "./supabase/settings";
import { createEmptySeed, createSeed, defaultWidgets } from "./memory/seed";
import { createNotConnectedRepositories } from "./not-connected";
import { createFakeSupabase } from "../testing/fake-supabase";
import { loadSnapshot } from "../repositories";
import { NOT_CONNECTED_MESSAGE, NotConnectedError, unhandledRepoMessage, UnauthenticatedError, UnavailableError } from "../repositories/errors";
import { mergeLayout } from "../domain/layout";
import { apiFetchFor } from "../testing/harness";
import { createSupabaseActivities, createSupabaseSlice, createSupabaseLife } from "./supabase";

const task = { title: "x", description: "", status: "Not started" as const, priority: "Low" as const, area: "Work", startDate: "", dueDate: "" };

describe("createEmptySeed", () => {
  it("has empty collections and no demo content", () => {
    const e = createEmptySeed();
    for (const k of ["tasks", "inbox", "agenda", "notes", "skills", "applications", "accounts", "transactions", "bills", "habits", "goals", "journal", "assets"] as const) expect(e[k]).toEqual([]);
    expect(e.workspace.top3).toEqual({ day: [], week: [] });
    expect([e.workspace.links, e.workspace.backups, e.workspace.devices, e.workspace.focusRefs]).toEqual([[], [], [], []]);
    expect(e.workspace.profile.displayName).toBe("Owner");
    expect(JSON.stringify(e)).not.toMatch(/Safari|Vision 2027|PT Teknologi|Atomic Habits/);
  });
  it("default widgets no longer include the hard-coded quote/vision/values", () => {
    const ids = defaultWidgets().map((w) => w.id);
    expect(ids).not.toContain("quote");
    expect(ids).not.toContain("vision");
    expect(ids).not.toContain("values");
    expect(createSeed().workspace.widgets.map((w) => w.id)).toEqual(ids);
  });
});

describe("server snapshot in supabase mode", () => {
  it("contains empty collections for every unconnected module (no demo data leaks)", async () => {
    const fake = createFakeSupabase();
    const snap = await loadSnapshot(createServerRepositories(fake.client));
    expect(snap.tasks).toEqual([]);
    expect(snap.inbox).toEqual([]);
    expect(snap.agenda).toEqual([]);
    expect(snap.notes).toEqual([]);
    expect(snap.skills).toEqual([]);
    expect(snap.applications).toEqual([]);
    expect(snap.workspace.top3).toEqual({ day: [], week: [] });
    expect(snap.workspace.links).toEqual([]);
    expect(snap.workspace.backups).toEqual([]);
    expect(snap.workspace.devices).toEqual([]);
    expect(snap.workspace.focusRefs).toEqual([]);
    expect(snap.workspace.widgets.map((w) => w.id)).not.toEqual(expect.arrayContaining(["quote"]));
    // Nothing from the demo seed appears anywhere in the serialized snapshot.
    const demo = createSeed();
    const text = JSON.stringify(snap);
    for (const t of demo.tasks) expect(text).not.toContain(t.title);
    for (const n of demo.notes) expect(text).not.toContain(n.title);
    for (const a of demo.applications) expect(text).not.toContain(a.company);
    for (const b of demo.workspace.devices) expect(text).not.toContain(b.name);
    for (const [name] of demo.workspace.links) expect(text).not.toContain(name);
  });

  it("writes to unconnected modules throw NotConnectedError with the clear English message; reads stay empty", async () => {
    const r = createServerRepositories(createFakeSupabase().client);
    await expect(r.notes.create({ title: "a", text: "", tags: [], date: "2026-12-12" })).rejects.toBeInstanceOf(NotConnectedError);
    await expect(r.notes.remove("o1")).rejects.toThrow(NOT_CONNECTED_MESSAGE);
    await expect(r.workspace.addBackup({ at: "now", size: "1 KB", auto: false, records: {} })).rejects.toBeInstanceOf(NotConnectedError);
    // Layout is the only local-only part of the workspace now; any other local key is refused.
    await expect(r.workspace.update({ devices: [] })).rejects.toBeInstanceOf(NotConnectedError);
    expect(NOT_CONNECTED_MESSAGE).toBe("This module is not saved to the database yet. Nothing was saved.");
    expect(await r.agenda.list()).toEqual([]);
  });

  it("Phase 3B: tasks, inbox, Top 3, links and focus are now saved to the database (no NotConnectedError)", async () => {
    const r = createServerRepositories(createFakeSupabase().client);
    const t = await r.tasks.create(task);
    expect((await r.tasks.list()).map((x) => x.id)).toEqual([t.id]);
    const i = await r.inbox.create({ title: "a", done: false });
    expect((await r.inbox.list()).map((x) => x.id)).toEqual([i.id]);
    await r.workspace.update({ top3: { day: [["d1", "x"]], week: [] }, links: [["a", "https://a.test"]], focusRefs: [t.id] });
    const w = await r.workspace.get();
    expect([w.top3, w.links, w.focusRefs]).toEqual([{ day: [["d1", "x"]], week: [] }, [["a", "https://a.test"]], [t.id]]);
  });

  it("the device-only Overview layout can still be saved; persisted settings still work", async () => {
    const r = createServerRepositories(createFakeSupabase().client);
    const next = defaultWidgets().map((w, i) => ({ ...w, on: i !== 0 }));
    await r.workspace.update({ widgets: next });
    expect((await r.workspace.get()).widgets).toEqual(next);
    const p = (await r.workspace.get()).prefs;
    await r.workspace.update({ prefs: { ...p, density: "padat" } });
    expect((await r.workspace.get()).prefs.density).toBe("padat");
  });

  it("unconnected repositories alone: empty reads, refusing writes", async () => {
    const nc = createNotConnectedRepositories();
    expect(await nc.agenda.list()).toEqual([]);
    expect(await nc.growth.applications()).toEqual([]);
    await expect(nc.notes.remove("o1")).rejects.toBeInstanceOf(NotConnectedError);
  });
});

describe("owner profile", () => {
  it("parseProfile maps the row and rejects empty names", () => {
    expect(parseProfile([{ display_name: "  Salman Faishal " }])).toEqual({ displayName: "Salman Faishal" });
    expect(parseProfile([{ display_name: "   " }])).toBeUndefined();
    expect(parseProfile([])).toBeUndefined();
    expect(parseProfile(null)).toBeUndefined();
    expect(parseProfile([{ display_name: 5 }])).toBeUndefined();
  });

  it("falls back to 'Owner' when no profile row exists (migration not applied yet)", async () => {
    const r = createServerRepositories(createFakeSupabase().client);
    expect((await r.workspace.get()).profile).toEqual({ displayName: "Owner" });
  });

  it("falls back to 'Owner' when reading profiles fails", async () => {
    const fake = createFakeSupabase({ failOn: { "profiles.select": { code: "42P01", message: "relation profiles does not exist" } } });
    const r = createServerRepositories(fake.client);
    expect((await r.workspace.get()).profile.displayName).toBe("Owner");
  });

  it("reads the database name, and an update creates then edits the single row", async () => {
    const fake = createFakeSupabase();
    fake.tbl("profiles").push({ owner_id: "11111111-1111-4111-8111-111111111111", display_name: "Salman Faishal" });
    const r = createServerRepositories(fake.client);
    expect((await r.workspace.get()).profile.displayName).toBe("Salman Faishal");
    await r.workspace.update({ profile: { displayName: "Salman F." } });
    expect((await r.workspace.get()).profile.displayName).toBe("Salman F.");
    expect(fake.tbl("profiles")).toHaveLength(1);

    const fresh = createFakeSupabase();
    const r2 = createServerRepositories(fresh.client);
    await r2.workspace.update({ profile: { displayName: "New Name" } });
    expect(fresh.tbl("profiles")).toHaveLength(1);
    expect((await r2.workspace.get()).profile.displayName).toBe("New Name");
    // owner_id is never sent by the client (database default auth.uid()).
    for (const w of fresh.writes) expect(JSON.stringify(w.payload)).not.toMatch(/owner_id/);
  });

  it("a failing profile write surfaces as an error", async () => {
    const fake = createFakeSupabase({ failOn: { "profiles.insert": { code: "XX000", message: "boom" } } });
    const r = createServerRepositories(fake.client);
    await expect(r.workspace.update({ profile: { displayName: "x" } })).rejects.toThrow();
  });

  it("settings API validates the display name (1-80 characters, trimmed)", async () => {
    const fake = createFakeSupabase();
    const { settings, ...finance } = createSupabaseSlice(fake.client);
    const f = apiFetchFor({ userId: "u", finance, settings, life: createSupabaseLife(fake.client), activities: createSupabaseActivities(fake.client) });
    const patch = (body: unknown) => f("http://localhost/api/v1/settings", { method: "PATCH", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) });
    expect((await patch({ profile: { displayName: "" } })).status).toBe(400);
    expect((await patch({ profile: { displayName: "   " } })).status).toBe(400);
    expect((await patch({ profile: { displayName: "x".repeat(81) } })).status).toBe(400);
    expect((await patch({ profile: {} })).status).toBe(400);
    const ok = await patch({ profile: { displayName: "  Salman Faishal  " } });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.profile).toEqual({ displayName: "Salman Faishal" });
    const got = await f("http://localhost/api/v1/settings");
    expect((await got.json()).data.profile.displayName).toBe("Salman Faishal");
  });
});

describe("settings store without a profile table row", () => {
  it("keeps prefs/financeHealth reads working", async () => {
    const s = createSupabaseSettings(createFakeSupabase().client);
    expect(await s.get()).toEqual({});
  });
});

describe("overview layout merge", () => {
  const known = defaultWidgets().map((w) => w.id);
  it("drops removed ids (quote/vision/values), keeps order and flags, appends new ids", () => {
    const stored = [{ id: "quote", on: true }, { id: "habits", on: false }, { id: "vision", on: true }, { id: "activity", on: true }];
    const m = mergeLayout(stored, known)!;
    expect(m.map((w) => w.id).slice(0, 2)).toEqual(["habits", "activity"]);
    expect(m.find((w) => w.id === "habits")!.on).toBe(false);
    expect(m.map((w) => w.id)).not.toContain("quote");
    expect(m.map((w) => w.id).sort()).toEqual([...known].sort());
  });
  it("ignores junk and duplicates; non-array -> null", () => {
    expect(mergeLayout(null, known)).toBeNull();
    expect(mergeLayout({ a: 1 }, known)).toBeNull();
    const m = mergeLayout([null, 5, { id: 3 }, { id: "cal", on: 1 }, { id: "cal", on: false }], known)!;
    expect(m.filter((w) => w.id === "cal")).toEqual([{ id: "cal", on: true }]);
  });
});

describe("unhandledRepoMessage", () => {
  it("surfaces repository errors as toast text, except expired sessions and non-repository errors", () => {
    expect(unhandledRepoMessage(new NotConnectedError())).toBe(NOT_CONNECTED_MESSAGE);
    expect(unhandledRepoMessage(new UnavailableError())).toMatch(/nothing was saved/i);
    expect(unhandledRepoMessage(new UnauthenticatedError())).toBeNull();
    expect(unhandledRepoMessage(new Error("boom"))).toBeNull();
    expect(unhandledRepoMessage("x")).toBeNull();
  });
});

