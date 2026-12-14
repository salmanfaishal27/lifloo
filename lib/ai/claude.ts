/**
 * Klien REST Anthropic Messages API (POST /v1/messages). Kunci HANYA di header `x-api-key`, tidak pernah di URL/body.
 * Tidak mencatat prompt/jawaban; galat dipetakan ke kode aman (isi respons penyedia tidak pernah diteruskan).
 * Tanpa `temperature`: versi API 2026-10-21 menolak (400) parameter sampling. Tanpa tools: baca-saja.
 * `thinking: {type:"disabled"}` dikirim dari prompt.ts: pada Haiku 5.5 thinking aktif secara default (adaptive) dan token thinking
 * dihitung ke `max_tokens`, jadi tanpa ini jawaban bisa terpotong. Blok non-teks (thinking/redacted_thinking) diabaikan.
 */
import type { ClaudeRequestBody } from "./prompt";

export const CLAUDE_DEFAULT_MODEL = "claude-haiku-5-5";
export const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2026-10-21";
export const CLAUDE_TIMEOUT_MS = 15_000;

export type ClaudeErrorCode = "timeout" | "provider_busy" | "provider_error" | "auth" | "billing" | "bad_request" | "blocked" | "bad_response" | "network";
export type ClaudeTokens = { input?: number; output?: number };
export type ClaudeResult =
  | { ok: true; text: string; tokens?: ClaudeTokens; stopReason?: string; /** stop_reason === "max_tokens" (atau context window penuh): teks hanya sebagian. */ truncated: boolean }
  | { ok: false; code: ClaudeErrorCode };

export interface ClaudeOptions {
  apiKey: string;
  model: string;
  body: ClaudeRequestBody;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Hanya status, token, durasi. */
  log?: (e: { status: number | string; ms: number; tokens?: ClaudeTokens; attempt: number; stop_reason?: string }) => void;
}

export const validModelName = (m: string): boolean => /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(m);
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function extract(json: unknown): ClaudeResult {
  const j = json as { content?: unknown; stop_reason?: unknown; usage?: Record<string, unknown> } | null;
  if (!j || typeof j !== "object") return { ok: false, code: "bad_response" };
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  const tokens = j.usage && typeof j.usage === "object" ? { input: num(j.usage.input_tokens), output: num(j.usage.output_tokens) } : undefined;
  if (j.stop_reason === "refusal") return { ok: false, code: "blocked" };
  if (!Array.isArray(j.content)) return { ok: false, code: "bad_response" };
  const text = (j.content as { type?: unknown; text?: unknown }[])
    .map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : ""))
    .join("").trim();
  if (!text) return { ok: false, code: "bad_response" };
  const stopReason = typeof j.stop_reason === "string" ? j.stop_reason.slice(0, 40) : undefined;
  return { ok: true, text, tokens, stopReason, truncated: stopReason === "max_tokens" || stopReason === "model_context_window_exceeded" };
}

export async function callClaude(o: ClaudeOptions): Promise<ClaudeResult> {
  if (!validModelName(o.model)) return { ok: false, code: "bad_request" };
  const doFetch = o.fetchImpl ?? fetch;
  const sleep = o.sleep ?? defaultSleep;
  const payload = JSON.stringify({ model: o.model, ...o.body });
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), o.timeoutMs ?? CLAUDE_TIMEOUT_MS);
    let res: Response;
    try {
      res = await doFetch(CLAUDE_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": o.apiKey, "anthropic-version": ANTHROPIC_VERSION },
        body: payload, signal: ac.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      const aborted = ac.signal.aborted || (e instanceof Error && e.name === "AbortError");
      o.log?.({ status: aborted ? "timeout" : "network", ms: Date.now() - started, attempt });
      if (aborted) return { ok: false, code: "timeout" };
      if (attempt === 1) { await sleep(600); continue; }
      return { ok: false, code: "network" };
    }
    let result: ClaudeResult;
    let retry = false;
    try {
      if (res.status === 429 || res.status === 529) { retry = true; result = { ok: false, code: "provider_busy" }; }
      else if (res.status >= 500) { retry = true; result = { ok: false, code: "provider_error" }; }
      else if (res.status === 401 || res.status === 403) result = { ok: false, code: "auth" };
      else if (res.status === 402) result = { ok: false, code: "billing" };
      else if (!res.ok) result = { ok: false, code: "bad_request" };
      else { let j: unknown = null; try { j = await res.json(); } catch { /* bad_response */ } result = extract(j); }
    } finally { clearTimeout(timer); }
    o.log?.({ status: res.status, ms: Date.now() - started, tokens: result.ok ? result.tokens : undefined, attempt, ...(result.ok ? (result.stopReason ? { stop_reason: result.stopReason } : {}) : result.code === "blocked" ? { stop_reason: "refusal" } : {}) });
    if (retry && attempt === 1) { await sleep(800); continue; }
    return result;
  }
  return { ok: false, code: "provider_error" };
}
