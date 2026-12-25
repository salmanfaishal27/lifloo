/**
 * Pengambil feed rahasia Google Calendar (server saja). URL = rahasia: tidak pernah dicatat, dikembalikan,
 * atau ikut pesan galat. Data kalender tidak disimpan di database dan tidak masuk MCP/AI.
 */
import { addDays } from "../domain/time";
import { parseIcs, type CalendarEvent } from "./ics";

export const MAX_ICS_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const TTL_MS = 5 * 60_000;

export function isAllowedIcsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === "calendar.google.com" && !u.port && !u.username && !u.password;
  } catch { return false; }
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("empty");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ICS_BYTES) { await reader.cancel(); throw new Error("too large"); }
    chunks.push(value);
  }
  return new Blob(chunks as BlobPart[]).text();
}

// Cache singkat per isolate (memori saja).
let cache: { url: string; at: number; text: string } | null = null;

export async function monthEvents(url: string, month: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<CalendarEvent[]> {
  if (!isAllowedIcsUrl(url)) throw new Error("url not allowed");
  if (!cache || cache.url !== url || now - cache.at > TTL_MS) {
    // redirect "manual": jangan pernah mengikuti ke host lain.
    const res = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error("fetch failed");
    const text = await readCapped(res);
    if (!text.startsWith("BEGIN:VCALENDAR")) throw new Error("not a calendar");
    cache = { url, at: now, text };
  }
  const from = `${month}-01`;
  const to = addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1);
  return parseIcs(cache.text, from, to);
}
