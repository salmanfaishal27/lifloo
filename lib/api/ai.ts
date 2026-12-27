/**
 * Route /api/v1/ai: asisten keuangan BACA-SAJA berbasis Claude (Anthropic).
 *  GET  /ai/status -> { configured, enabled, model, limits }  (tanpa kunci; tanpa memanggil penyedia)
 *  POST /ai/ask    -> { answer, scope, truncated (jawaban terpotong), dataTruncated (data dipangkas), ... }
 *  POST /ai/analyze -> { report, scope, period, generatedAt, remaining }  (laporan keuangan; hitungan deterministik di kode; memakai SATU jatah pertanyaan)
 * Urutan: sesi/origin (router) -> validasi -> aiEnabled & izin transaksi (403) -> kunci ada (503) -> batas pemakaian (429)
 *  -> kumpulkan data berbatas -> Claude -> jawaban. Tidak ada riwayat percakapan yang disimpan; prompt/jawaban tidak dicatat.
 */
import { buildContext, AI_MAX_PAGES, AI_MONTHS, AI_PAGE_SIZE, monthsBack, type AiScope } from "../ai/context";
import { callClaude, CLAUDE_DEFAULT_MODEL, validModelName, type ClaudeErrorCode } from "../ai/claude";
import { buildAnalysisRequest, buildClaudeRequest } from "../ai/prompt";
import { ANALYSIS_MAX_PAGES, ANALYSIS_READ_MONTHS, buildAnalysisFacts, type AnalysisPeriod } from "../ai/analysis";
import { AI_LIMIT_DAY, AI_LIMIT_HOUR, takeQuestion, type AiUsageStore } from "../ai/usage";
import { missingSections } from "../ai/analysis-cache";
import { AI_CONSENT_VERSION, aiConsented } from "../ai/consent";
import { todayInJakarta } from "../domain/time";
import type { Transaction } from "../domain/types";
import { fail, json } from "./http";
import type { ApiContext, Route } from "./router";
import { object, oneOf, str } from "./validate";

export interface AiRuntime {
  usage: AiUsageStore;
  env(): { ANTHROPIC_API_KEY?: string; ANTHROPIC_MODEL?: string };
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  nonce?: () => string;
  timeoutMs?: number;
}

/** Laporan lebih panjang daripada jawaban: batas waktu panggilan Claude dinaikkan hanya untuk rute ini. */
const ANALYSIS_TIMEOUT_MS = 30_000;
const ok = (data: unknown) => json(200, { data });
const analyzeV = object({}, { scope: oneOf("summary", "with_notes"), period: oneOf("month", "quarter") });
const askV = object({ question: str({ min: 1, max: 500 }) }, { scope: oneOf("summary", "with_notes") });

const MESSAGES: Record<ClaudeErrorCode, [number, string]> = {
  timeout: [504, "The service took too long to answer. Try again."],
  provider_busy: [503, "The analysis service is busy right now. Try again in a minute."],
  provider_error: [502, "The analysis service had a problem. Try again later."],
  billing: [503, "The analysis service account has no available credit or hit its spending limit. Check its billing page."],
  auth: [503, "The assistant is not configured correctly (the key was rejected). Check the service key."],
  bad_request: [502, "The request was rejected. Check the model setting."],
  blocked: [422, "The assistant declined to answer this question. Try rephrasing it."],
  bad_response: [502, "The service returned an unreadable answer. Try again."],
  network: [502, "Could not reach the analysis service. Try again later."],
};

function resolve(c: ApiContext) {
  const ai = c.ai;
  if (!ai) return null;
  const env = ai.env();
  const key = env.ANTHROPIC_API_KEY?.trim();
  const model = env.ANTHROPIC_MODEL?.trim() || CLAUDE_DEFAULT_MODEL;
  return { ai, key: key || undefined, model };
}

async function gather(c: ApiContext, today: string, scope: AiScope, question: string, timezone: string) {
  const from = monthsBack(today, AI_MONTHS);
  // Saldo: window(today) hanya membawa transaksi hari ini, tetapi akun dikembalikan dengan saldo awal terkoreksi.
  const bal = await c.finance.transactions.window(today);
  const txs: Transaction[] = [];
  let cursor: string | undefined;
  let readTruncated = false;
  for (let p = 0; p < AI_MAX_PAGES; p++) {
    const page = await c.finance.transactions.page({ from, limit: AI_PAGE_SIZE, cursor });
    txs.push(...page.items);
    if (!page.nextCursor) { cursor = undefined; break; }
    cursor = page.nextCursor;
    if (p === AI_MAX_PAGES - 1) readTruncated = true;
  }
  return buildContext({ today, timezone, accounts: bal.accounts, balanceTxs: bal.transactions, txs, readTruncated, scope, question });
}

/** Urutan gerbang bersama (ask & analyze): izin -> kunci -> batas pemakaian. Mengembalikan Response (gagal) atau konteks siap pakai. */
async function admit(c: ApiContext): Promise<{ res: Response } | { res: null; settings: Awaited<ReturnType<ApiContext["settings"]["get"]>>; r: NonNullable<ReturnType<typeof resolve>> & { key: string }; now: Date; gate: Extract<Awaited<ReturnType<typeof takeQuestion>>, { ok: true }> }> {
  const settings = await c.settings.get();
  if (!aiConsented(settings.prefs)) {
    return { res: fail(403, "ai_disabled", "The assistant is turned off, or its data-sharing terms changed. Open the Finance Assistant panel and confirm first.") };
  }
  const r = resolve(c);
  if (!r || !r.key) return { res: fail(503, "ai_not_configured", "The assistant is not configured. The owner needs to add its service key.") };
  if (!validModelName(r.model)) return { res: fail(503, "ai_not_configured", "The assistant is not configured correctly (invalid model setting).") };
  const now = (r.ai.now ?? (() => new Date()))();
  let gate;
  try { gate = await takeQuestion(r.ai.usage, now); } catch {
    return { res: fail(503, "unavailable", "Usage limits could not be checked, so the request was not sent. Try again later.") };
  }
  if (!gate.ok) {
    return { res: fail(429, "ai_limit", gate.scope === "hour" ? `You reached ${AI_LIMIT_HOUR} requests this hour. Try again later.` : `You reached ${AI_LIMIT_DAY} requests today. Try again tomorrow.`, undefined, { "Retry-After": String(gate.retryAfterSec) }) };
  }
  return { res: null, settings, r: { ...r, key: r.key }, now, gate };
}

async function gatherAnalysis(c: ApiContext, today: string, period: AnalysisPeriod) {
  const from = monthsBack(today, ANALYSIS_READ_MONTHS[period]);
  const bal = await c.finance.transactions.window(today);
  const txs: Transaction[] = [];
  let cursor: string | undefined, readTruncated = false;
  const pages = ANALYSIS_MAX_PAGES[period];
  for (let p = 0; p < pages; p++) {
    const page = await c.finance.transactions.page({ from, limit: AI_PAGE_SIZE, cursor });
    txs.push(...page.items);
    if (!page.nextCursor) { cursor = undefined; break; }
    cursor = page.nextCursor;
    if (p === pages - 1) readTruncated = true;
  }
  const [categories, budgets, bills, debts] = await Promise.all([
    c.finance.categories.list(), c.finance.budgets.list(), c.finance.bills.list(),
    c.finance.debts.list().catch(() => null),   // utang opsional: gagal baca = tidak diketahui (dicatat di DATA LIMITS), bukan menggagalkan analisis
  ]);
  return { bal, txs, readTruncated, categories, budgets, bills, debts };
}

export const aiRoutes: Route[] = [
  { method: "GET", re: /^ai\/status$/, handle: async (c) => {
    const r = resolve(c);
    const settings = await c.settings.get();
    return ok({
      configured: !!r?.key, enabled: aiConsented(settings.prefs), consentVersion: AI_CONSENT_VERSION,
      model: r && validModelName(r.model) ? r.model : CLAUDE_DEFAULT_MODEL, limits: { perHour: AI_LIMIT_HOUR, perDay: AI_LIMIT_DAY },
    });
  } },
  { method: "POST", re: /^ai\/ask$/, body: askV, handle: async (c, a) => {
    const { question, scope = "with_notes" } = a.body as { question: string; scope?: AiScope };
    const adm = await admit(c);
    if (adm.res) return adm.res;
    const { settings, r, now, gate } = adm;
    const ctx = await gather(c, todayInJakarta(now), scope, question, settings.prefs!.timezone || "Asia/Jakarta");
    const nonce = (r.ai.nonce ?? (() => crypto.randomUUID()))();
    const body = buildClaudeRequest(ctx, question, nonce);
    const res = await callClaude({
      apiKey: r.key, model: r.model, body, fetchImpl: r.ai.fetchImpl, sleep: r.ai.sleep, timeoutMs: r.ai.timeoutMs,
      log: (e) => console.log(JSON.stringify({ ai: "claude", ...e })),   // hanya status/token/durasi
    });
    if (!res.ok) { const [st, msg] = MESSAGES[res.code]; return fail(st, `ai_${res.code}`, msg); }
    return ok({ answer: res.text, scope, rows: ctx.rows, truncated: res.truncated, dataTruncated: ctx.truncated, remaining: { hour: gate.remainingHour, day: gate.remainingDay } });
  } },
  { method: "POST", re: /^ai\/analyze$/, body: analyzeV, handle: async (c, a) => {
    const { scope = "with_notes", period = "month" } = a.body as { scope?: AiScope; period?: AnalysisPeriod };
    const adm = await admit(c);
    if (adm.res) return adm.res;
    const { settings, r, now, gate } = adm;
    const today = todayInJakarta(now);
    const g = await gatherAnalysis(c, today, period);
    const facts = buildAnalysisFacts({
      today, timezone: settings.prefs!.timezone || "Asia/Jakarta", period, scope, accounts: g.bal.accounts, balanceTxs: g.bal.transactions, txs: g.txs,
      readTruncated: g.readTruncated, categories: g.categories, budgets: g.budgets, bills: g.bills, debts: g.debts, thresholds: settings.financeHealth,
    });
    const nonce = (r.ai.nonce ?? (() => crypto.randomUUID()))();
    const res = await callClaude({
      apiKey: r.key, model: r.model, body: buildAnalysisRequest(facts, nonce), fetchImpl: r.ai.fetchImpl, sleep: r.ai.sleep,
      timeoutMs: r.ai.timeoutMs ?? ANALYSIS_TIMEOUT_MS,
      log: (e) => console.log(JSON.stringify({ ai: "claude", kind: "analyze", ...e })),   // hanya status/token/durasi
    });
    if (!res.ok) { const [st, msg] = MESSAGES[res.code]; return fail(st, `ai_${res.code}`, msg.replace("answer", "report")); }
    return ok({ report: res.text, scope, period, generatedAt: now.toISOString(), truncated: res.truncated || missingSections(res.text).length > 0, dataTruncated: facts.truncated || g.readTruncated, remaining: { hour: gate.remainingHour, day: gate.remainingDay } });
  } },
];
