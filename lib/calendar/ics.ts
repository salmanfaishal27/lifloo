/**
 * Parser .ics Google Calendar (baca-saja) -> daftar acara per hari, zona Asia/Jakarta.
 * ical.js (Mozilla, tanpa dependensi, jalan di Workers) dipakai untuk RRULE/EXDATE/RECURRENCE-ID/VTIMEZONE.
 */
import ICAL from "ical.js";
import { addDays } from "../domain/time";

export interface CalendarEvent {
  date: string; // YYYY-MM-DD (Jakarta)
  time: string; // "HH:mm", "until HH:mm", atau "All day"
  title: string;
}

const MAX_STEPS = 20_000; // pengaman aturan berulang yang tak berujung

/**
 * Buang VEVENT di luar jendela SEBELUM diparse: feed pribadi berisi bertahun-tahun riwayat, dan CPU Worker gratis
 * sangat terbatas. Cukup banding tanggal mentah dengan kelonggaran (2 hari; 31 hari untuk seri yang sudah berakhir).
 */
export function pruneIcs(text: string, from: string, to: string): string {
  const raw = (d: string, n: number) => addDays(d, n).replaceAll("-", "");
  const lo = raw(from, -2), hi = raw(to, 2), ended = raw(from, -31);
  return text.replace(/BEGIN:VEVENT\r?\n[\s\S]*?END:VEVENT\r?\n?/g, (block) => {
    const start = /^DTSTART[^:\r\n]*:(\d{8})/m.exec(block)?.[1];
    if (!start || /^RDATE[;:]/m.test(block)) return block;
    if (/^RRULE[;:]/m.test(block)) {
      const until = /^RRULE[^\r\n]*UNTIL=(\d{8})/m.exec(block)?.[1];
      return start > hi || (until && until < ended) ? "" : block;
    }
    // Pengganti kejadian berulang tetap perlu bila kejadian ASLINYA di jendela (dipindah keluar atau dibatalkan).
    const original = /^RECURRENCE-ID[^:\r\n]*:(\d{8})/m.exec(block)?.[1];
    if (original && original >= lo && original <= hi) return block;
    const end = /^DTEND[^:\r\n]*:(\d{8})/m.exec(block)?.[1] ?? start;
    return end < lo || start > hi ? "" : block;
  });
}

/** Tanggal + jam Jakarta. Nilai tanggal saja (all-day) dan "floating" dipakai apa adanya. */
function local(t: ICAL.Time): { date: string; time: string } {
  const p = (n: number) => String(n).padStart(2, "0");
  if (t.isDate || t.zone === ICAL.Timezone.localTimezone) return { date: `${t.year}-${p(t.month)}-${p(t.day)}`, time: `${p(t.hour)}:${p(t.minute)}` };
  // Jakarta tetap UTC+7 tanpa DST; Intl.DateTimeFormat per kejadian terlalu mahal untuk CPU Worker.
  const iso = new Date((t.toUnixTime() + 7 * 3600) * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

function push(out: CalendarEvent[], title: string, start: ICAL.Time, end: ICAL.Time, from: string, to: string) {
  const s = local(start), e = local(end);
  const allDay = start.isDate;
  // DTEND eksklusif: all-day selalu; berjam bila berakhir tepat 00:00.
  let last = allDay || (e.time === "00:00" && e.date > s.date) ? addDays(e.date, -1) : e.date;
  if (last < s.date) last = s.date;
  for (let d = s.date < from ? from : s.date; d <= last && d <= to; d = addDays(d, 1)) {
    const time = allDay ? "All day" : d === s.date ? s.time : d === last && e.time !== "00:00" ? `until ${e.time}` : "All day";
    out.push({ date: d, time, title });
  }
}

/**
 * Majukan awal seri harian/mingguan tanpa COUNT ke ±40 hari sebelum jendela, dengan kelipatan utuh INTERVAL (fase tetap),
 * supaya seri bertahun-tahun tidak diulang dari kejadian pertama. Aturan lain langkahnya sedikit: dibiarkan.
 */
export function fastForward(e: ICAL.Event, from: string): void {
  const rules = e.component.getAllProperties("rrule");
  if (rules.length !== 1 || e.component.hasProperty("rdate")) return;
  const r = rules[0].getFirstValue() as ICAL.Recur;
  const period = (r.freq === "WEEKLY" ? 7 : r.freq === "DAILY" ? 1 : 0) * (r.interval || 1);
  if (!period || r.count) return;
  const gap = (Date.parse(from) / 1000 - e.startDate.toUnixTime() - e.duration.toSeconds()) / 86400 - 40;
  const days = Math.floor(gap / period) * period;
  if (days <= 0) return;
  const start = e.startDate.clone();
  start.adjust(days, 0, 0, 0);
  e.component.updatePropertyWithValue("dtstart", start);
}

export function parseIcs(text: string, from: string, to: string): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(pruneIcs(text, from, to)));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const events = root.getAllSubcomponents("vevent").map((c) => new ICAL.Event(c, { strictExceptions: true, exceptions: [] }));
  const cancelled = (e: ICAL.Event) => String(e.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";
  const title = (e: ICAL.Event) => (e.summary || "(No title)").slice(0, 200);
  // Kejadian yang punya pengganti (dipindah atau dibatalkan) dilewati dari seri induk.
  const overridden = new Set(events.filter((e) => e.isRecurrenceException()).map((e) => `${e.uid}|${e.recurrenceId.toUnixTime()}`));
  const limit = addDays(to, 2);
  const out: CalendarEvent[] = [];
  for (const e of events) {
    if (e.isRecurrenceException() || !e.isRecurring()) {
      if (!cancelled(e)) push(out, title(e), e.startDate, e.endDate, from, to);
      continue;
    }
    if (cancelled(e)) continue;
    const length = e.duration;
    fastForward(e, from);
    const it = e.iterator();
    for (let i = 0; i < MAX_STEPS; i++) {
      const next = it.next();
      if (!next || local(next).date > limit) break;
      if (overridden.has(`${e.uid}|${next.toUnixTime()}`)) continue;
      const end = next.clone();
      end.addDuration(length);
      push(out, title(e), next, end, from, to);
    }
  }
  const rank = (t: string) => (t === "All day" ? "" : t.replace("until ", ""));
  return out.sort((a, b) => a.date.localeCompare(b.date) || rank(a.time).localeCompare(rank(b.time)) || a.title.localeCompare(b.title));
}
