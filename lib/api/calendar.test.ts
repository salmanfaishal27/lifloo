import { describe, expect, it, vi } from "vitest";
import type { CalendarRuntime } from "./calendar";
import { handleApi, type ApiContext } from "./router";

const get = async (calendar: CalendarRuntime | undefined, q = "?month=2026-12", signedIn = true) => {
  const res = await handleApi(new Request(`https://app.test/api/v1/calendar/events${q}`), {
    getContext: async () => (signedIn ? ({ userId: "u", calendar } as unknown as ApiContext) : null),
  });
  return { status: res.status, text: await res.text() };
};
const URL_OK = "https://calendar.google.com/calendar/ical/secret-token/basic.ics";

describe("GET /calendar/events", () => {
  it("requires a session and the owner", async () => {
    expect((await get(undefined, undefined, false)).status).toBe(401);
    expect((await get({ url: () => URL_OK, isOwner: async () => false })).status).toBe(403);
  });
  it("is silent without the secret and validates the month", async () => {
    expect((await get({ url: () => undefined, isOwner: async () => true })).text).toBe('{"data":{"configured":false}}');
    expect((await get({ url: () => URL_OK, isOwner: async () => true }, "?month=2026-13")).status).toBe(400);
  });
  it("reports a failure without leaking the URL", async () => {
    const f = vi.fn(async () => { throw new Error(`boom ${URL_OK}`); });
    const r = await get({ url: () => URL_OK, isOwner: async () => true, fetch: f as unknown as typeof fetch });
    expect(r.text).toBe('{"data":{"configured":true,"failed":true}}');
  });
});
