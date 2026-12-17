/**
 * Pemuat data Review (Batch 3a). Tidak bergantung pada adapter tertentu: hanya antarmuka `Repositories`
 * (memory/http/supabase). Mulai dari snapshot yang sudah ada di klien; hanya MENAMBAH data bila periode
 * (atau pembandingnya) mulai sebelum jendela snapshot:
 *  - transaksi: `transactions.page` (terbaru dulu, ≤ TX_PAGE_MAX per halaman) maks. REVIEW_TX_MAX_PAGES halaman;
 *  - agenda: `agenda.range(from,to)` hanya bila di luar jendela snapshot.
 * Tidak pernah memuat tanpa batas; bila batas tercapai, cakupan dilaporkan jujur (`coverage.txFrom`) sehingga
 * bagian yang terkait tampil "n/a" alih-alih angka menyesatkan. Kegagalan memuat tidak melempar.
 */
import {
  AGENDA_MAX_SPAN_DAYS, CHECKIN_WINDOW_DAYS, addDays, agendaWindow, buildCheckinSet, diffDays, reviewNeedRange, reviewTitle,
  type AgendaItem, type JournalEntry, type ReviewInput, type ReviewPeriod, type Snapshot, type Transaction,
} from "../domain";
import { TASK_DONE_WINDOW_DAYS, TX_PAGE_MAX, type Repositories } from "../repositories";

export const REVIEW_TX_MAX_PAGES = 6;

export type ReviewRepos = Pick<Repositories, "transactions" | "agenda">;

export async function loadReviewInput(repos: ReviewRepos, snap: Snapshot, period: ReviewPeriod, today: string): Promise<ReviewInput> {
  const [needFrom, needTo] = reviewNeedRange(period);
  const windowed = !!snap.history;

  /* Transaksi */
  let transactions: Transaction[] = snap.transactions;
  let txFrom: string | null = snap.history ? snap.history.windowStart : null;
  if (snap.history && snap.history.truncated && needFrom < snap.history.windowStart) {
    const extra: Transaction[] = [];
    const to = addDays(snap.history.windowStart, -1);
    try {
      let cursor: string | undefined;
      let complete = false;
      for (let i = 0; i < REVIEW_TX_MAX_PAGES; i++) {
        const page = await repos.transactions.page({ from: needFrom, to, limit: TX_PAGE_MAX, ...(cursor ? { cursor } : {}) });
        extra.push(...page.items);
        if (!page.nextCursor) { complete = true; break; }
        cursor = page.nextCursor;
      }
      if (complete) txFrom = needFrom;
      else {
        // Terbaru dulu: tanggal terlama yang terambil bisa terpotong di tengah hari -> anggap lengkap mulai hari berikutnya.
        const oldest = extra.reduce<string>((m, t) => (t.date < m ? t.date : m), to);
        txFrom = addDays(oldest, 1);
      }
      transactions = [...extra, ...snap.transactions];
    } catch { /* gagal: tetap pada jendela snapshot */ }
  }

  /* Agenda */
  let agenda: AgendaItem[] = snap.agenda;
  let agendaOk = snap.modules?.agenda !== false;
  const win = agendaWindow(today);
  if (agendaOk && (needFrom < win.from || needTo > win.to)) {
    try {
      const from = needFrom, to = needTo;
      if (diffDays(to, from) + 1 > AGENDA_MAX_SPAN_DAYS) throw new Error("range too long");
      agenda = await repos.agenda.range(from, to);
    } catch { agendaOk = false; }
  }

  return {
    transactions, agenda,
    tasks: snap.tasks, habits: snap.habits, checkinSet: buildCheckinSet(snap.checkins), budgets: snap.budgets, bills: snap.bills,
    journal: snap.journal, goals: snap.goals,
    coverage: {
      txFrom,
      doneTasksFrom: windowed ? addDays(today, -TASK_DONE_WINDOW_DAYS) : null,
      checkinsFrom: windowed ? addDays(today, -CHECKIN_WINDOW_DAYS) : null,
      activities: snap.modules?.activities !== false,
      agenda: agendaOk,
    },
  };
}

/* ---------- Refleksi tersimpan (entri jurnal) ---------- */

export interface Reflection { wentWell: string; learned: string; focusNext: string }
const HEADS: [keyof Reflection, string][] = [["wentWell", "What went well"], ["learned", "What I learned"], ["focusNext", "Focus next"]];

export function reflectionToText(r: Reflection): string {
  return HEADS.map(([k, h]) => `${h}:\n${r[k].trim()}`).join("\n\n");
}
export function reflectionFromText(text: string): Reflection {
  const out: Reflection = { wentWell: "", learned: "", focusNext: "" };
  const heads = HEADS.map(([, h]) => h).join("|");
  const re = new RegExp(`(?:^|\\n)(${heads}):\\n([\\s\\S]*?)(?=\\n\\n(?:${heads}):\\n|$)`, "g");
  for (const m of text.matchAll(re)) { const k = HEADS.find(([, h]) => h === m[1])![0]; out[k] = m[2].trim(); }
  return out;
}

export const findReflection = (journal: readonly JournalEntry[], period: Pick<ReviewPeriod, "kind" | "key">): JournalEntry | undefined =>
  journal.find((j) => j.title === reviewTitle(period) && j.tags.includes("review"));

/**
 * Simpan refleksi: ENTRI JURNAL berjudul `Weekly review 2026-W50` (tag `review` + `weekly|monthly`).
 * Judul yang sama = UPDATE (idempoten), bukan entri baru. Tidak ada tabel/migrasi baru.
 */
export async function saveReflection(
  journal: Pick<Repositories["journal"], "create" | "update">, existing: readonly JournalEntry[],
  period: ReviewPeriod, r: Reflection, today: string,
): Promise<JournalEntry> {
  const title = reviewTitle(period);
  const text = reflectionToText(r);
  const tags = ["review", period.kind];
  const found = findReflection(existing, period);
  if (found) return journal.update(found.id, { title, text, tags });
  return journal.create({ date: today, title, text, mood: 0, tags });
}
