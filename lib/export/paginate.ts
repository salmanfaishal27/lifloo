import { InvalidInputError, UnauthenticatedError } from "../repositories/errors";
import type { Transaction } from "../domain/types";
import type { TxPage } from "../repositories";

export type PageFetcher = (cursor: string | undefined) => Promise<TxPage>;
export interface PaginateOptions {
  /** Jeda antar halaman (ms) supaya Worker tidak kewalahan. Bawaan 300. */
  delayMs?: number;
  /** Percobaan per halaman (termasuk yang pertama). Bawaan 3. */
  attempts?: number;
  /** Batas pengaman jumlah halaman. Bawaan 2000 (= 1 juta transaksi pada 500/halaman). */
  maxPages?: number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  onPage?: (info: { pages: number; rows: number }) => void;
}

export class ExportError extends Error {
  constructor(message: string, readonly pages: number, readonly rows: number) { super(message); this.name = "ExportError"; }
}
export class ExportCancelled extends Error { constructor() { super("Export cancelled."); this.name = "ExportCancelled"; } }

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
// Galat yang tidak akan membaik dengan percobaan ulang.
const fatal = (e: unknown) => e instanceof UnauthenticatedError || e instanceof InvalidInputError;

/**
 * Ambil SEMUA halaman berurutan (tidak paralel). Berhenti saat `nextCursor` null. Duplikat (id sama) dibuang.
 * Halaman gagal dicoba ulang (backoff), lalu ExportError yang jelas: TIDAK pernah mengembalikan hasil sebagian secara diam-diam.
 */
export async function fetchAllTransactions(fetchPage: PageFetcher, o: PaginateOptions = {}): Promise<Transaction[]> {
  const { delayMs = 300, attempts = 3, maxPages = 2000, sleep = realSleep } = o;
  const seen = new Set<string>();
  const out: Transaction[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;
  for (;;) {
    if (o.signal?.aborted) throw new ExportCancelled();
    if (pages >= maxPages) throw new ExportError(`Stopped after ${pages} pages (safety limit). The file would be incomplete, so nothing was produced.`, pages, out.length);
    let page: TxPage | undefined;
    let lastErr: unknown;
    for (let a = 1; a <= attempts; a++) {
      try { page = await fetchPage(cursor); break; } catch (e) {
        lastErr = e;
        if (fatal(e) || a === attempts) break;
        await sleep(800 * a);
        if (o.signal?.aborted) throw new ExportCancelled();
      }
    }
    if (!page) {
      const why = lastErr instanceof Error ? lastErr.message : "Unknown error.";
      throw new ExportError(`Could not load transactions page ${pages + 1} (after ${out.length} transactions): ${why} Nothing was exported; try again.`, pages, out.length);
    }
    pages++;
    for (const t of page.items) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
    o.onPage?.({ pages, rows: out.length });
    if (page.nextCursor === null) return out;
    if (cursors.has(page.nextCursor) || page.nextCursor === cursor) {
      throw new ExportError("The server returned a repeating page cursor. Export stopped to avoid an incomplete or endless download.", pages, out.length);
    }
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
    await sleep(delayMs);
  }
}
