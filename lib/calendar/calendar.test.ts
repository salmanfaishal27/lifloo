import { describe, expect, it, vi } from "vitest";
import { isAllowedIcsUrl, MAX_ICS_BYTES, monthEvents } from "./feed";
import { parseIcs, pruneIcs } from "./ics";

const ev = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
/** Feed sintetis; tidak ada data asli. */
const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0",
  "BEGIN:VTIMEZONE", "TZID:America/New_York",
  "BEGIN:STANDARD", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "END:STANDARD",
  "BEGIN:DAYLIGHT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400", "END:DAYLIGHT",
  "END:VTIMEZONE",
  ...ev("UID:utc", "DTSTART:20261204T180000Z", "DTEND:20261204T190000Z", "SUMMARY:UTC evening"),
  ...ev("UID:ny", "DTSTART;TZID=America/New_York:20261210T090000", "DTEND;TZID=America/New_York:20261210T100000", "SUMMARY:New York call"),
  ...ev("UID:allday", "DTSTART;VALUE=DATE:20261208", "DTEND;VALUE=DATE:20261209", "SUMMARY:Holiday"),
  ...ev("UID:trip", "DTSTART;VALUE=DATE:20261130", "DTEND;VALUE=DATE:20261203", "SUMMARY:Trip"),
  ...ev("UID:night", "DTSTART:20261215T150000Z", "DTEND:20261215T190000Z", "SUMMARY:Overnight"),
  ...ev("UID:gone", "DTSTART:20261216T030000Z", "DTEND:20261216T040000Z", "SUMMARY:Cancelled one", "STATUS:CANCELLED"),
  ...ev("UID:weekly", "DTSTART:20261201T010000Z", "DTEND:20261201T020000Z", "RRULE:FREQ=WEEKLY;COUNT=5", "EXDATE:20261208T010000Z", "SUMMARY:Weekly"),
  ...ev("UID:weekly", "RECURRENCE-ID:20261215T010000Z", "DTSTART:20261217T030000Z", "DTEND:20261217T040000Z", "SUMMARY:Weekly moved"),
  ...ev("UID:weekly", "RECURRENCE-ID:20261222T010000Z", "DTSTART:20261222T010000Z", "DTEND:20261222T020000Z", "SUMMARY:Weekly", "STATUS:CANCELLED"),
  ...ev("UID:old", "DTSTART:20190101T000000Z", "DTEND:20190101T010000Z", "SUMMARY:Ancient"),
  ...ev("UID:ended", "DTSTART:20190101T000000Z", "DTEND:20190101T010000Z", "RRULE:FREQ=WEEKLY;UNTIL=20200101T000000Z", "SUMMARY:Ended series"),
  ...ev("UID:standup", "DTSTART;TZID=America/New_York:20200106T090000", "DTEND;TZID=America/New_York:20200106T093000", "RRULE:FREQ=MONTHLY;BYDAY=1MO", "SUMMARY:Old open series"),
  ...ev("UID:standup", "RECURRENCE-ID;TZID=America/New_York:20261207T090000", "DTSTART;TZID=America/New_York:20270105T090000", "DTEND;TZID=America/New_York:20270105T093000", "SUMMARY:Moved out of the month"),
  "END:VCALENDAR", "",
].join("\r\n");

const list = () => parseIcs(ICS, "2026-12-01", "2026-12-31").map((e) => `${e.date} ${e.time} ${e.title}`);

describe("parseIcs", () => {
  it("converts zones, spreads multi-day events and applies recurrence exceptions", () => {
    expect(list()).toEqual([
      "2026-12-01 All day Trip",
      "2026-12-01 08:00 Weekly",
      "2026-12-02 All day Trip",
      "2026-12-05 01:00 UTC evening",
      "2026-12-08 All day Holiday",
      "2026-12-10 21:00 New York call",
      "2026-12-15 22:00 Overnight",
      "2026-12-16 until 02:00 Overnight",
      "2026-12-17 10:00 Weekly moved",
      "2026-12-29 08:00 Weekly",
    ]);
  });

  it("drops one-off events outside the window before parsing, keeps recurring ones", () => {
    const pruned = pruneIcs(ICS, "2026-12-01", "2026-12-31");
    expect(pruned).not.toContain("Ancient");
    expect(pruned).not.toContain("Ended series");
    expect(pruned).toContain("RRULE:FREQ=WEEKLY");
  });
});

const URL_OK = "https://calendar.google.com/calendar/ical/synthetic/basic.ics";
const reply = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));

it("keeps an old open-ended series running", () => {
  // Senin pertama Jan 2027 = 4 Jan 09:00 New York (EST) = 21:00 WIB; kejadian Desember yang dipindah muncul 5 Jan.
  expect(parseIcs(ICS, "2027-01-01", "2027-01-31").map((e) => `${e.date} ${e.time} ${e.title}`)).toEqual([
    "2027-01-04 21:00 Old open series", "2027-01-05 21:00 Moved out of the month",
  ]);
});

it("fast-forwarded series match full expansion", () => {
  const TZ = ICS.slice(ICS.indexOf("BEGIN:VTIMEZONE"), ICS.indexOf("END:VTIMEZONE") + 15);
  for (const rule of ["FREQ=WEEKLY", "FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH", "FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=SU,WE", "FREQ=DAILY;INTERVAL=5", "FREQ=DAILY;BYDAY=SA", "FREQ=WEEKLY;UNTIL=20261215T000000Z"]) {
    for (const start of ["DTSTART;TZID=America/New_York:20240104T233000\r\nDTEND;TZID=America/New_York:20240105T010000", "DTSTART;VALUE=DATE:20240104\r\nDTEND;VALUE=DATE:20240107"]) {
      const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", TZ, ...ev("UID:s", start, `RRULE:${rule}`, "SUMMARY:S"), "END:VCALENDAR", ""].join("\r\n");
      // Jendela penuh sejak awal seri tidak pernah dimajukan: itulah pembandingnya.
      const full = parseIcs(ics, "2024-01-01", "2026-12-31").filter((e) => e.date >= "2026-12-01");
      expect(parseIcs(ics, "2026-12-01", "2026-12-31"), `${rule} ${start}`).toEqual(full);
      expect(full.length).toBeGreaterThan(0);
    }
  }
});

describe("feed", () => {
  it("accepts only https calendar.google.com", () => {
    expect(isAllowedIcsUrl(URL_OK)).toBe(true);
    for (const bad of ["http://calendar.google.com/a.ics", "https://calendar.google.com.evil.test/a", "https://evil.test/a", "https://u:p@calendar.google.com/a", "https://calendar.google.com:8443/a", "nope"]) {
      expect(isAllowedIcsUrl(bad)).toBe(false);
    }
  });

  it("caches briefly and never follows redirects", async () => {
    const f = reply(ICS);
    await monthEvents(`${URL_OK}?a`, "2026-12", f as unknown as typeof fetch, 1000);
    await monthEvents(`${URL_OK}?a`, "2026-11", f as unknown as typeof fetch, 2000);
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].redirect).toBe("manual");
    await monthEvents(`${URL_OK}?a`, "2026-12", f as unknown as typeof fetch, 1000 + 6 * 60_000);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("rejects redirects, non-calendar bodies and oversized feeds", async () => {
    for (const [i, f] of [reply("", 302), reply("<html>"), reply("BEGIN:VCALENDAR" + "x".repeat(MAX_ICS_BYTES))].entries()) {
      await expect(monthEvents(`${URL_OK}?b${i}`, "2026-12", f as unknown as typeof fetch)).rejects.toThrow();
    }
  });
});
