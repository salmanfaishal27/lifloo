/**
 * Klien REST Gemini generateContent (v1beta). Kunci HANYA di header `x-goog-api-key`, tidak pernah di URL.
 * Tidak mencatat prompt/jawaban; galat dipetakan ke kode aman (isi respons penyedia tidak pernah diteruskan).
 */
import type { GeminiRequestBody } from "./prompt";

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
export const GEMINI_TIMEOUT_MS = 15_000;

export type GeminiErrorCode = "timeout" | "provider_busy" | "provider_error" | "auth" | "bad_request" | "blocked" | "bad_response" | "network";
export type GeminiResult =
  | { ok: true; text: string; tokens?: { prompt?: number; output?: number; total?: number } }
  | { ok: false; code: GeminiErrorCode };

export interface GeminiOptions {
  apiKey: string;
  model: string;
  body: GeminiRequestBody;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Hanya status, token, durasi. */
  log?: (e: { status: number | string; ms: number; tokens?: { prompt?: number; output?: number; total?: number }; attempt: number }) => void;
}

export const validModelName = (m: string): boolean => /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(m);
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function extract(json: unknown): GeminiResult {
  const j = json as { candidates?: { content?: { parts?: { text?: unknown }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string }; usageMetadata?: Record<string, unknown> } | null;
  if (!j || typeof j !== "object") return { ok: false, code: "bad_response" };
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  const tokens = j.usageMetadata ? { prompt: num(j.usageMetadata.promptTokenCount), output: num(j.usageMetadata.candidatesTokenCount), total: num(j.usageMetadata.totalTokenCount) } : undefined;
  const cand = Array.isArray(j.candidates) ? j.candidates[0] : undefined;
  if (!cand) return { ok: false, code: j.promptFeedback?.blockReason ? "blocked" : "bad_response" };
  const text = (cand.content?.parts ?? []).map((p) => (typeof p?.text === "string" ? p.text : "")).join("").trim();
  if (!text) return { ok: false, code: cand.finishReason === "SAFETY" || cand.finishReason === "BLOCKLIST" || cand.finishReason === "RECITATION" ? "blocked" : "bad_response" };
  return { ok: true, text, tokens };
}

export async function callGemini(o: GeminiOptions): Promise<GeminiResult> {
  if (!validModelName(o.model)) return { ok: false, code: "bad_request" };
  const doFetch = o.fetchImpl ?? fetch;
  const sleep = o.sleep ?? defaultSleep;
  const url = `${GEMINI_BASE}${encodeURIComponent(o.model)}:generateContent`;
  const payload = JSON.stringify(o.body);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), o.timeoutMs ?? GEMINI_TIMEOUT_MS);
    let res: Response;
    try {
      res = await doFetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": o.apiKey }, body: payload, signal: ac.signal });
    } catch (e) {
      clearTimeout(timer);
      const aborted = ac.signal.aborted || (e instanceof Error && e.name === "AbortError");
      o.log?.({ status: aborted ? "timeout" : "network", ms: Date.now() - started, attempt });
      if (aborted) return { ok: false, code: "timeout" };
      if (attempt === 1) { await sleep(600); continue; }
      return { ok: false, code: "network" };
    }
    let result: GeminiResult;
    let retry = false;
    try {
      if (res.status === 429 || res.status >= 500) { retry = true; result = { ok: false, code: res.status === 429 ? "provider_busy" : "provider_error" }; }
      else if (res.status === 401 || res.status === 403) result = { ok: false, code: "auth" };
      else if (!res.ok) result = { ok: false, code: "bad_request" };
      else { let j: unknown = null; try { j = await res.json(); } catch { /* bad_response */ } result = extract(j); }
    } finally { clearTimeout(timer); }
    o.log?.({ status: res.status, ms: Date.now() - started, tokens: result.ok ? result.tokens : undefined, attempt });
    if (retry && attempt === 1) { await sleep(800); continue; }
    return result;
  }
  return { ok: false, code: "provider_error" };
}
