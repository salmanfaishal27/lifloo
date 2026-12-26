import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReflectionForm } from "@/components/features/insights/review-view";
import { reviewPeriod, type JournalEntry } from "../domain";
import { signOutAndRedirect } from "../auth/client";
import { browserStorage } from "../showcase/store";
import { DRAFTS_KEY, loadDraft, storeDraft } from "./draft";

const app = vi.hoisted(() => ({ showcase: false, journal: [] as unknown[] }));
vi.mock("@/components/providers/app-provider", () => ({ useApp: () => ({ data: { journal: app.journal }, repos: {}, today: "2026-12-16", refresh: vi.fn(), showcase: app.showcase }) }));
vi.mock("@/components/providers/toast", () => ({ useToast: () => vi.fn() }));

const week = reviewPeriod("weekly", "2026-12-16", "2026-12-16"), last = reviewPeriod("weekly", "2026-12-09", "2026-12-16");
const text = (wentWell: string) => ({ wentWell, learned: "", focusNext: "" });
const html = (p = week) => renderToStaticMarkup(createElement(ReflectionForm, { period: p }));
let m: Map<string, string>;

beforeEach(() => {
  m = new Map(); app.showcase = false; app.journal = [];
  const localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  vi.stubGlobal("window", { localStorage, location: { assign: vi.fn() } });
});
afterEach(() => vi.unstubAllGlobals());

describe("unsaved reflection drafts", () => {
  it("the form reopens with the draft of its own period, over the saved text", () => {
    app.journal = [{ id: "j", title: "Weekly review 2026-W51", tags: ["review", "weekly"], date: "2026-12-16", mood: 0, text: "What went well:\nsaved text" } satisfies JournalEntry];
    expect(html()).toContain("saved text");
    expect(html()).not.toContain("Discard draft");
    storeDraft(browserStorage(false), week, text("my draft"));
    expect(html()).toContain("my draft");
    expect(html()).toContain("Discard draft");
    expect(html(last)).not.toContain("my draft");
    storeDraft(browserStorage(false), week, text("saved text \n"));
    expect(html()).not.toContain("Discard draft");
  });
  it("removing one period keeps the others; broken storage is ignored", () => {
    const s = browserStorage(false);
    storeDraft(s, week, text("a")); storeDraft(s, last, text("b"));
    storeDraft(s, week, null);
    expect([loadDraft(s, week), loadDraft(s, last)]).toEqual([null, text("b")]);
    storeDraft(s, last, null);
    expect(m.size).toBe(0);
    for (const bad of ["{", "3", JSON.stringify({ "weekly-2026-W51": { wentWell: 1 } }), JSON.stringify({ "weekly-2026-W51": null })]) { m.set(DRAFTS_KEY, bad); expect(loadDraft(s, week)).toBeNull(); }
  });
  it("demo and owner drafts never mix, and sign-out removes the owner's", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    storeDraft(browserStorage(false), week, text("private")); storeDraft(browserStorage(true), week, text("demo text"));
    app.showcase = true;
    expect(html()).toContain("demo text");
    expect(html()).not.toContain("private");
    await signOutAndRedirect();
    expect(JSON.stringify([...m])).not.toContain("private");
    expect(loadDraft(browserStorage(true), week)).toEqual(text("demo text"));
  });
});
