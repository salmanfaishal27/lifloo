/**
 * Util tanggal satu pintu. Semua tanggal berupa string ISO `YYYY-MM-DD` dalam zona
 * Asia/Jakarta (lihat docs/DATA-ARCHITECTURE.md §4.3). Aritmetika memakai UTC murni
 * sehingga hasilnya tidak bergantung zona waktu mesin/server.
 */

/** Tanggal "hari ini" untuk data contoh (sesuai mockup). Diganti jam nyata saat backend ada. */
export const DEMO_TODAY = "2026-12-12";

/** Hari ini menurut zona Asia/Jakarta, dari jam nyata (belum dipakai UI selama data contoh). */
export function todayInJakarta(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Jam sekarang `HH:MM` menurut zona Asia/Jakarta (waktu check-in). */
export function timeInJakarta(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}

/** Satu-satunya sumber "hari ini" bagi UI. Selama mode data contoh: tanggal tetap mockup. */
export function getToday(): string {
  return DEMO_TODAY;
}

export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type DateFormat = "short" | "dmy" | "iso";

export function parseDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}

/** 0 = Minggu … 6 = Sabtu */
export function dayOfWeek(s: string): number {
  return parseDate(s).getUTCDay();
}

/** Selisih hari a − b. */
export function diffDays(a: string, b: string): number {
  return Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 864e5);
}

export function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && toIso(parseDate(s)) === s;
}

export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export type DateRange = readonly [string, string];

export function inRange(d: string, r: DateRange): boolean {
  return d >= r[0] && d <= r[1];
}

export function monthRange(month: string): DateRange {
  return [`${month}-01`, `${month}-31`];
}

export function formatDate(s: string | undefined | null, f: DateFormat = "short"): string {
  if (!s) return "–";
  const [y, m, d] = s.split("-").map(Number);
  if (f === "iso") return s;
  if (f === "dmy") return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/** `2026-12` → "Dec 2026" (atau "December 2026" bila `long`). */
export function monthLabel(m: string, long = false): string {
  const [y, mo] = m.split("-").map(Number);
  return `${(long ? MONTHS_LONG : MONTHS_SHORT)[mo - 1]} ${y}`;
}

/** Bulan sebelumnya dari `YYYY-MM`. */
export function prevMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
}
