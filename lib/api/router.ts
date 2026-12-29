/**
 * Router /api/v1 (murni; dependensi disuntikkan agar dapat diuji tanpa Next/Supabase):
 *  origin (tulis) -> sesi -> body (<=64 KB, JSON) -> validasi -> repository -> respons {data} | {error}.
 * Setiap respons `Cache-Control: no-store`. Tidak ada pesan SQL yang keluar.
 */
import { validateThresholds, type FinancialHealthThresholds } from "../domain/financial-health/thresholds";
import type { Account, Bill, Preferences, Profile, Transaction } from "../domain/types";
import type { ActivitiesRepositories } from "../adapters/supabase/activities";
import type { LifeRepositories } from "../adapters/supabase/life";
import type { SettingsStore } from "../adapters/supabase/settings";
import { ensureFinanceDefaults } from "../finance-setup";
import { RECATEGORIZE_MAX, TX_PAGE_MAX, type FinanceRepositories, type TxPageQuery } from "../repositories";
import { isValidDate, todayInJakarta } from "../domain/time";
import { isUuid } from "../uuid";
import { lifeRoutes } from "./life";
import { activitiesRoutes } from "./activities";
import { agendaRoutes } from "./agenda";
import { debtRoutes } from "./debts";
import { aiRoutes, type AiRuntime } from "./ai";
import { workRoutes } from "./work";
import { calendarRoutes, type CalendarRuntime } from "./calendar";
import type { WorkRuntime } from "../notion/sync";
import { validateWorkSettings } from "../notion/work";
import { windowStartFor } from "../domain/history";
import { validateCategoryRules } from "../domain/category-rules";
import { validateFocusRefs, validateLinks, validateTop3 } from "../domain/workspace-settings";
import { checkSameOrigin, fail, json, readJsonBody, repoErrorResponse } from "./http";
import { arr, bool, date, int, month, object, oneOf, patch, str, uuid, type Fields, type Parsed } from "./validate";

export interface ApiContext {
  userId: string;
  finance: FinanceRepositories;
  settings: SettingsStore;
  /** Slice 2: Habits, Check-ins, Goals, Journal, Assets, Health. */
  life: LifeRepositories;
  /** Activities: tugas (+subtugas, berulang) dan inbox. */
  activities: ActivitiesRepositories;
  /** Asisten AI (opsional; tanpa ini /ai/ask = 503). */
  ai?: AiRuntime;
  /** Daftar kerja Notion (baca-saja; opsional; tanpa ini /work/* = 503). */
  work?: WorkRuntime;
  /** Google Calendar baca-saja (opsional; lihat lib/api/calendar.ts). */
  calendar?: CalendarRuntime;
}
export interface ApiDeps {
  /** null = tidak ada sesi valid (401). Melempar = layanan tidak tersedia (503). */
  getContext(): Promise<ApiContext | null>;
}

const MAX = 1_000_000_000_000;
const ACC_TYPES = ["Bank", "Cash", "E-wallet", "Savings", "Investment"] as const;
const PURPOSES = ["spendable", "emergency", "other"] as const;
const name80 = str({ min: 1, max: 80 });

const accountShape = { name: name80, type: oneOf(...ACC_TYPES), purpose: oneOf(...PURPOSES), openingBalance: int(-MAX, MAX) };
const accountCreate = object(accountShape, { archived: bool });
const accountPatch = patch({ ...accountShape, archived: bool });

const txShape = {
  date, amount: int(1, MAX), accountId: uuid, category: str({ max: 80 }), subcategory: str({ max: 80 }), note: str({ max: 500 }),
};
const txCreateV = object({ ...txShape, kind: oneOf("income", "expense", "transfer") }, { toAccountId: uuid, opId: uuid, debtId: uuid, savingsGoalId: uuid });
const txPatchV = patch({ ...txShape, kind: oneOf("income", "expense") });

const recategorizeV = object({ category: name80, ids: arr(uuid, RECATEGORIZE_MAX) }, { subcategory: name80, kind: oneOf("income", "expense") });
const catCreate = object({ name: name80, kind: oneOf("income", "expense"), subcategories: arr(name80, 50), essential: bool, fixed: bool, debt: bool });
const catPatch = patch({ essential: bool, fixed: bool, debt: bool });
const subCreate = object({ category: name80, name: name80 });
const budgetV = object({ month, category: name80, amount: int(0, MAX) });

const billShape = {
  name: str({ min: 1, max: 120 }), amount: int(1, MAX), dueDate: date, frequency: oneOf("One-time", "Monthly", "Quarterly", "Yearly"),
  paid: bool, paidOn: date, subscription: bool, category: name80,
};
const billCreate = object({ name: billShape.name, amount: billShape.amount, dueDate: billShape.dueDate, frequency: billShape.frequency, paid: bool },
  { paidOn: date, subscription: bool, category: name80 });
const billPatch = patch(billShape);

const prefsV = object({
  timezone: str({ min: 1, max: 64 }), dateFormat: oneOf("short", "dmy", "iso"), currency: oneOf("IDR"), density: oneOf("nyaman", "padat"),
  autosave: bool, backupSchedule: oneOf("harian", "mingguan", "mati"), aiEnabled: bool,
  aiScope: (v, p, f) => {
    const r = object({ tx: bool, task: bool, jr: bool, hab: bool })(v);
    if (!r.ok) { for (const [k, m] of Object.entries(r.fields)) f[`${p}.${k}`] = m; return undefined; }
    return r.value;
  },
}, { aiConsent: int(0, 1000) });
const settingsPatch = patch({
  prefs: (v, p, f) => {
    const r = prefsV(v);
    if (!r.ok) { for (const [k, m] of Object.entries(r.fields)) f[`${p}.${k}`] = m; return undefined; }
    return r.value as Preferences;
  },
  profile: (v, p, f) => {
    const r = object({ displayName: str({ min: 1, max: 80 }) })(v);
    if (!r.ok) { for (const [k, m] of Object.entries(r.fields)) f[`${p}.${k}`] = m; return undefined; }
    return r.value as Profile;
  },
  top3: (v, p, f) => { const r = validateTop3(v); if (!r.ok) { f[p] = r.error; return undefined; } return r.value; },
  links: (v, p, f) => { const r = validateLinks(v); if (!r.ok) { f[p] = r.error; return undefined; } return r.value; },
  focusRefs: (v, p, f) => { const r = validateFocusRefs(v); if (!r.ok) { f[p] = r.error; return undefined; } return r.value; },
  categoryRules: (v, p, f) => { const r = validateCategoryRules(v); if (!r.ok) { f[p] = r.error; return undefined; } return r.value; },
  workNotion: (v, p, f) => { const r = validateWorkSettings(v); if (!r.ok) { f[p] = r.error; return undefined; } return r.value; },
  financeHealth: (v, p, f) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) { f[p] = "Send an object of thresholds."; return undefined; }
    const r = validateThresholds(v as Record<string, unknown>);
    if (!r.ok) { for (const [k, m] of Object.entries(r.errors)) f[`${p}.${k}`] = m ?? "Invalid."; return undefined; }
    const extra = Object.keys(v).filter((k) => !(k in r.value));
    if (extra.length) { f[p] = `Unknown thresholds: ${extra.join(", ")}.`; return undefined; }
    return r.value as FinancialHealthThresholds;
  },
});

export type Handler = (c: ApiContext, a: { params: string[]; body: unknown; query: URLSearchParams }) => Promise<Response>;
export interface Route { method: string; re: RegExp; body?: (v: unknown) => Parsed<unknown>; handle: Handler }

const ok = (data: unknown, status = 200) => json(status, { data });
const seg = (s: string): string => decodeURIComponent(s);

/** Validasi silang untuk transaksi baru (di luar validator per-kolom). */
function checkTx(t: Transaction): Fields | null {
  const f: Fields = {};
  if (t.debtId && t.kind !== "expense") f.debtId = "Only an expense can be a debt payment.";
  if (t.savingsGoalId && t.kind !== "transfer") f.savingsGoalId = "Only a transfer can be a savings contribution.";
  if (t.kind === "transfer") {
    if (!t.toAccountId) f.toAccountId = "Select a destination account.";
    else if (t.toAccountId === t.accountId) f.toAccountId = "Destination account must differ from the source account.";
  } else {
    if (t.toAccountId) f.toAccountId = "Only transfers have a destination account.";
  }
  return Object.keys(f).length ? f : null;
}

/** Query ketat: hanya kunci yang diizinkan, tiap kunci maksimal sekali, nilai tervalidasi. */
export function parseDateParam(q: URLSearchParams, key: string, f: Fields): string | undefined {
  const all = q.getAll(key);
  if (all.length > 1) { f[key] = "Send this only once."; return undefined; }
  if (!all.length) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(all[0]) || !isValidDate(all[0])) { f[key] = "Use a valid date (YYYY-MM-DD)."; return undefined; }
  return all[0];
}
const unknownKeys = (q: URLSearchParams, allowed: readonly string[], f: Fields) => {
  for (const k of new Set(q.keys())) if (!allowed.includes(k)) f[k] = "Unknown parameter.";
};

export function parseTxQuery(q: URLSearchParams): { ok: true; value: TxPageQuery } | { ok: false; fields: Fields } {
  const f: Fields = {};
  unknownKeys(q, ["from", "to", "limit", "cursor", "accountId", "kind", "category", "text", "id"], f);
  const from = parseDateParam(q, "from", f), to = parseDateParam(q, "to", f);
  if (from && to && from > to) f.to = "End date must not be before the start date.";
  const one = (k: string): string | undefined => {
    const all = q.getAll(k);
    if (all.length > 1) { f[k] = "Send this only once."; return undefined; }
    return all[0];
  };
  let limit = 100;
  const lim = one("limit");
  if (lim !== undefined) {
    if (!/^\d{1,4}$/.test(lim) || Number(lim) < 1 || Number(lim) > TX_PAGE_MAX) f.limit = `Use a whole number from 1 to ${TX_PAGE_MAX}.`;
    else limit = Number(lim);
  }
  const cursor = one("cursor");
  if (cursor !== undefined && !/^\d{1,7}$/.test(cursor)) f.cursor = "Invalid cursor.";
  const accountId = one("accountId"), id = one("id");
  if (accountId !== undefined && !isUuid(accountId)) f.accountId = "Invalid account.";
  if (id !== undefined && !isUuid(id)) f.id = "Invalid transaction.";
  const kind = one("kind");
  if (kind !== undefined && !["income", "expense", "transfer"].includes(kind)) f.kind = "Use income, expense or transfer.";
  const category = one("category");
  if (category !== undefined && (category.length < 1 || category.length > 80)) f.category = "Use 1 to 80 characters.";
  const text = one("text");
  if (text !== undefined && (text.length < 1 || text.length > 100)) f.text = "Use 1 to 100 characters.";
  if (Object.keys(f).length) return { ok: false, fields: f };
  return { ok: true, value: { from, to, limit, cursor, accountId, kind: kind as TxPageQuery["kind"], category, text, id } };
}

const routes: Route[] = [
  { method: "GET", re: /^finance\/snapshot$/, handle: async (c, a) => {
    const f: Fields = {};
    unknownKeys(a.query, ["since"], f);
    const sinceParam = parseDateParam(a.query, "since", f);
    if (Object.keys(f).length) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", f);
    // Tanpa `since` tetap berjendela (bukan seluruh riwayat): memuat ribuan transaksi memicu Error 1102 di Worker.
    // Riwayat penuh diambil lewat GET /transactions (berhalaman).
    const since = sinceParam ?? windowStartFor(todayInJakarta());
    // Dengan `since`: transaksi hanya sejak tanggal itu + saldo awal akun dikoreksi (saldo tetap benar) + metadata riwayat.
    const [win, categories, budgets, bills, settings] = await Promise.all([
      since ? c.finance.transactions.window(since) : Promise.all([c.finance.accounts.list(), c.finance.transactions.list()]).then(([accounts, transactions]) => ({ accounts, transactions, history: undefined })),
      c.finance.categories.list(), c.finance.budgets.list(), c.finance.bills.list(), c.settings.get(),
    ]);
    return ok({ accounts: win.accounts, transactions: win.transactions, categories, budgets, bills, settings, ...(win.history ? { history: win.history } : {}) });
  } },
  // Riwayat berhalaman (terbaru dulu), hanya milik pemilik sesi (RLS). Satu transfer = satu item.
  { method: "GET", re: /^transactions$/, handle: async (c, a) => {
    const q = parseTxQuery(a.query);
    if (!q.ok) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", q.fields);
    return ok(await c.finance.transactions.page(q.value));
  } },
  { method: "POST", re: /^accounts$/, body: accountCreate, handle: async (c, a) => ok(await c.finance.accounts.create(a.body as Omit<Account, "id">), 201) },
  { method: "PATCH", re: /^accounts\/([^/]+)$/, body: accountPatch, handle: async (c, a) => ok(await c.finance.accounts.update(a.params[0], a.body as Partial<Account>)) },
  { method: "DELETE", re: /^accounts\/([^/]+)$/, handle: async (c, a) => { await c.finance.accounts.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^transactions$/, body: txCreateV, handle: async (c, a) => {
    const t = a.body as Omit<Transaction, "id">;
    const bad = checkTx(t as Transaction);
    if (bad) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", bad);
    return ok(await c.finance.transactions.create(t), 201);
  } },
  // Pindah massal dari Uncategorized (maks. 200 id; atomik di database; fungsi belum ada -> 501 not_connected).
  { method: "POST", re: /^transactions\/recategorize$/, body: recategorizeV, handle: async (c, a) => {
    const b = a.body as { category: string; subcategory?: string; ids: string[]; kind?: "income" | "expense" };
    if (!b.ids.length) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", { ids: "Send at least one transaction." });
    return ok(await c.finance.transactions.recategorize(b));
  } },
  { method: "PATCH", re: /^transactions\/([^/]+)$/, body: txPatchV, handle: async (c, a) => ok(await c.finance.transactions.update(a.params[0], a.body as Partial<Transaction>)) },
  { method: "DELETE", re: /^transactions\/([^/]+)$/, handle: async (c, a) => { await c.finance.transactions.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "POST", re: /^categories$/, body: catCreate, handle: async (c, a) => ok(await c.finance.categories.create(a.body as never), 201) },
  { method: "POST", re: /^categories\/subcategories$/, body: subCreate, handle: async (c, a) => {
    const b = a.body as { category: string; name: string };
    await c.finance.categories.addSubcategory(b.category, b.name);
    return ok({ ok: true }, 201);
  } },
  { method: "PATCH", re: /^categories\/([^/]+)$/, body: catPatch, handle: async (c, a) => ok(await c.finance.categories.update(seg(a.params[0]), a.body as never)) },
  { method: "DELETE", re: /^categories\/([^/]+)$/, handle: async (c, a) => { await c.finance.categories.remove(seg(a.params[0])); return ok({ ok: true }); } },

  { method: "PUT", re: /^budgets$/, body: budgetV, handle: async (c, a) => ok(await c.finance.budgets.upsert(a.body as never)) },

  { method: "POST", re: /^bills$/, body: billCreate, handle: async (c, a) => ok(await c.finance.bills.create(a.body as Omit<Bill, "id">), 201) },
  { method: "PATCH", re: /^bills\/([^/]+)$/, body: billPatch, handle: async (c, a) => ok(await c.finance.bills.update(a.params[0], a.body as Partial<Bill>)) },
  { method: "DELETE", re: /^bills\/([^/]+)$/, handle: async (c, a) => { await c.finance.bills.remove(a.params[0]); return ok({ ok: true }); } },

  { method: "GET", re: /^settings$/, handle: async (c) => ok(await c.settings.get()) },
  { method: "PATCH", re: /^settings$/, body: settingsPatch, handle: async (c, a) => ok(await c.settings.update(a.body as never)) },

  // Hanya pemilik (sesi + RLS); idempoten; membuat yang belum ada saja.
  { method: "POST", re: /^setup\/defaults$/, handle: async (c) => ok(await ensureFinanceDefaults(c.finance), 201) },

  ...debtRoutes,
  ...aiRoutes,
  ...workRoutes,
  ...calendarRoutes,
  ...lifeRoutes,
  ...activitiesRoutes,
  ...agendaRoutes,
];

/** Untuk tes: setiap rute harus menolak tanpa sesi. */
export const API_ROUTES: readonly Pick<Route, "method" | "re">[] = routes;

const PREFIX = "/api/v1/";

export async function handleApi(req: Request, deps: ApiDeps): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(PREFIX)) return fail(404, "not_found", "Unknown endpoint.");
  const path = url.pathname.slice(PREFIX.length).replace(/\/+$/, "");
  const method = req.method.toUpperCase();

  const matches = routes.filter((r) => r.re.test(path));
  if (!matches.length) return fail(404, "not_found", "Unknown endpoint.");
  const route = matches.find((r) => r.method === method);
  if (!route) return fail(405, "method_not_allowed", "Method not allowed.", undefined, { Allow: matches.map((r) => r.method).join(", ") });

  if (method !== "GET" && !checkSameOrigin(req)) return fail(403, "forbidden_origin", "Cross-site request rejected.");

  let ctx: ApiContext | null;
  try { ctx = await deps.getContext(); } catch {
    return fail(503, "unavailable", "The data service is not available. Nothing was saved.");
  }
  if (!ctx) return fail(401, "unauthenticated", "Sign in again to continue.");

  let body: unknown;
  if (route.body) {
    const raw = await readJsonBody(req);
    if (!raw.ok) return raw.res;
    const parsed = route.body(raw.value);
    if (!parsed.ok) return fail(400, "invalid_input", "Fix the highlighted fields and try again.", parsed.fields);
    body = parsed.value;
  }
  const params = (route.re.exec(path) ?? []).slice(1);
  try {
    return await route.handle(ctx, { params, body, query: url.searchParams });
  } catch (e) {
    return repoErrorResponse(e);
  }
}
