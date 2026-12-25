/**
 * GET /calendar/events?month=YYYY-MM -> { configured, events?, failed? }. Khusus pemilik: data ini tidak lewat RLS,
 * jadi is_owner dicek di sini. Tanpa secret -> configured:false. URL/galat mentah tidak pernah keluar.
 */
import { monthEvents } from "../calendar/feed";
import { fail, json } from "./http";
import type { Route } from "./router";

export interface CalendarRuntime {
  url(): string | undefined;
  isOwner(): Promise<boolean>;
  fetch?: typeof fetch;
}

const ok = (data: unknown) => json(200, { data });

export const calendarRoutes: Route[] = [
  { method: "GET", re: /^calendar\/events$/, handle: async (c, a) => {
    const month = a.query.get("month") ?? "";
    if ([...a.query.keys()].join() !== "month" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return fail(400, "invalid_input", "Use ?month=YYYY-MM.");
    const url = c.calendar?.url()?.trim();
    if (!c.calendar || !url) return ok({ configured: false });
    if (!(await c.calendar.isOwner())) return fail(403, "forbidden", "Only the owner can read the calendar.");
    try {
      return ok({ configured: true, events: await monthEvents(url, month, c.calendar.fetch) });
    } catch {
      return ok({ configured: true, failed: true });
    }
  } },
];
