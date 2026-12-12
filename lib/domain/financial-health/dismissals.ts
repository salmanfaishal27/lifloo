import { addDays } from "../time";

/** Snooze/dismiss satu saran. `until` kosong = disembunyikan sampai dipulihkan. */
export interface SuggestionDismissal {
  key: string;
  /** Tanggal ISO. Saran tersembunyi selama hari ini < until. */
  until?: string;
}

/** Apakah dismissal masih menyembunyikan saran pada `today`. */
export function isHidden(d: SuggestionDismissal | undefined, today: string): boolean {
  if (!d) return false;
  return d.until === undefined ? true : today < d.until;
}

export interface SnoozeOption { id: "tomorrow" | "next-week" | "next-month"; label: string; until: string }

/** Pilihan snooze: besok, 7 hari lagi, tanggal 1 bulan depan. */
export function snoozeOptions(today: string): SnoozeOption[] {
  const [y, m] = today.split("-").map(Number);
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return [
    { id: "tomorrow", label: "Tomorrow", until: addDays(today, 1) },
    { id: "next-week", label: "Next week", until: addDays(today, 7) },
    { id: "next-month", label: "Next month", until: nextMonth },
  ];
}

/** Memisahkan saran yang tampil dan yang disembunyikan. Snooze yang sudah lewat dianggap tidak ada. */
export function splitByDismissals<S extends { key: string }>(
  suggestions: readonly S[], dismissals: readonly SuggestionDismissal[], today: string,
): { visible: S[]; hidden: (S & { dismissal: SuggestionDismissal })[] } {
  const map = new Map(dismissals.map((d) => [d.key, d]));
  const visible: S[] = [];
  const hidden: (S & { dismissal: SuggestionDismissal })[] = [];
  for (const s of suggestions) {
    const d = map.get(s.key);
    if (isHidden(d, today)) hidden.push({ ...s, dismissal: d! });
    else visible.push(s);
  }
  return { visible, hidden };
}
