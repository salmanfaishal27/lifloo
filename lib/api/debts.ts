/**
 * Route /api/v1 Utang (`/debts`) dan Target tabungan (`/savings`). Validasi ketat di sini (id UUID, maks. 200 id per
 * tautan, nominal bulat); aturan data ditegakkan ulang oleh adapter dan database (RLS owner-only).
 * Tautan pembayaran: POST /debts/:id/link { ids } hanya mengisi debt_id pada pengeluaran milik sendiri yang belum tertaut.
 */
import type { DebtInput, SavingsInput } from "../domain/debts";
import { DEBT_LINK_MAX } from "../domain/debts";
import { isValidDate } from "../domain/time";
import { TX_PAGE_MAX } from "../repositories";
import type { Route } from "./router";
import { fail, json } from "./http";
import { arr, bool, date, dateOrEmpty, int, object, patch, str, uuid, type Fields } from "./validate";

const ok = (data: unknown, status = 200) => json(status, { data });
const MAX = 1_000_000_000_000;
const name = str({ min: 1, max: 120 });

const debtShape = {
  name, principal: int(1, MAX), monthlyPayment: int(0, MAX), installmentCount: int(0, 1200), dueDay: int(0, 31), startDate: dateOrEmpty, settled: bool,
};
const debtCreate = object({ name, principal: debtShape.principal }, {
  monthlyPayment: int(1, MAX), installmentCount: int(1, 1200), dueDay: int(1, 31), startDate: date, settled: bool,
});
const debtPatch = patch(debtShape);
const idsV = object({ ids: arr(uuid, DEBT_LINK_MAX) });

const goalShape = { name, targetAmount: int(1, MAX), targetDate: dateOrEmpty, accountId: (v: unknown, p: string, f: Fields) => (v === "" ? "" : uuid(v, p, f)) };
const goalCreate = object({ name, targetAmount: goalShape.targetAmount }, { targetDate: date, accountId: uuid });
const goalPatch = patch(goalShape);

/** Query ketat untuk kandidat pembayaran. */
function parseCandidates(q: URLSearchParams): { ok: true; value: { category?: string; from?: string; to?: string; limit: number } } | { ok: false; fields: Fields } {
  const f: Fields = {};
  for (const k of new Set(q.keys())) if (!["category", "from", "to", "limit"].includes(k)) f[k] = "Unknown parameter.";
  const one = (k: string): string | undefined => {
    const all = q.getAll(k);
    if (all.length > 1) { f[k] = "Send this only once."; return undefined; }
    return all[0];
  };
  const dt = (k: string) => { const v = one(k); if (v !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !isValidDate(v))) { f[k] = "Use a valid date (YYYY-MM-DD)."; return undefined; } return v; };
  const from = dt("from"), to = dt("to");
  if (from && to && from > to) f.to = "End date must not be before the start date.";
  const category = one("category");
  if (category !== undefined && (category.length < 1 || category.length > 80)) f.category = "Use 1 to 80 characters.";
  let limit = 200;
  const lim = one("limit");
  if (lim !== undefined) {
    if (!/^\d{1,4}$/.test(lim) || Number(lim) < 1 || Number(lim) > TX_PAGE_MAX) f.limit = `Use a whole number from 1 to ${TX_PAGE_MAX}.`;
    else limit = Number(lim);
  }
  return Object.keys(f).length ? { ok: false, fields: f } : { ok: true, value: { category, from, to, limit } };
}

export const debtRoutes: Route[] = [
  { method: "GET", re: /^debts$/, handle: async (c) => ok(await c.finance.debts.list()) },
  { method: "POST", re: /^debts$/, body: debtCreate, handle: async (c, a) => ok(await c.finance.debts.create(a.body as DebtInput), 201) },
  { method: "GET", re: /^debts\/candidates$/, handle: async (c, a) => {
    const q = parseCandidates(a.query);
    if (!q.ok) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", q.fields);
    return ok(await c.finance.debts.candidates(q.value));
  } },
  { method: "PATCH", re: /^debts\/([^/]+)$/, body: debtPatch, handle: async (c, a) => ok(await c.finance.debts.update(a.params[0], a.body as Partial<DebtInput>)) },
  { method: "DELETE", re: /^debts\/([^/]+)$/, handle: async (c, a) => { await c.finance.debts.remove(a.params[0]); return ok({ ok: true }); } },
  { method: "GET", re: /^debts\/([^/]+)\/payments$/, handle: async (c, a) => ok(await c.finance.debts.payments(a.params[0])) },
  { method: "POST", re: /^debts\/([^/]+)\/link$/, body: idsV, handle: async (c, a) => {
    const ids = (a.body as { ids: string[] }).ids;
    if (!ids.length) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", { ids: "Send at least one transaction." });
    return ok(await c.finance.debts.link(a.params[0], ids));
  } },
  { method: "POST", re: /^debts\/([^/]+)\/unlink$/, body: idsV, handle: async (c, a) => {
    const ids = (a.body as { ids: string[] }).ids;
    if (!ids.length) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", { ids: "Send at least one transaction." });
    return ok(await c.finance.debts.unlink(a.params[0], ids));
  } },

  { method: "GET", re: /^savings$/, handle: async (c) => ok(await c.finance.savings.list()) },
  { method: "POST", re: /^savings$/, body: goalCreate, handle: async (c, a) => ok(await c.finance.savings.create(a.body as SavingsInput), 201) },
  { method: "PATCH", re: /^savings\/([^/]+)$/, body: goalPatch, handle: async (c, a) => ok(await c.finance.savings.update(a.params[0], a.body as Partial<SavingsInput>)) },
  { method: "DELETE", re: /^savings\/([^/]+)$/, handle: async (c, a) => { await c.finance.savings.remove(a.params[0]); return ok({ ok: true }); } },
  { method: "GET", re: /^savings\/([^/]+)\/contributions$/, handle: async (c, a) => ok(await c.finance.savings.contributions(a.params[0])) },
];
