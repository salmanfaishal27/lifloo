import { describe, expect, it, vi } from "vitest";
import { ANTHROPIC_VERSION, callClaude, CLAUDE_DEFAULT_MODEL, CLAUDE_URL } from "./claude";
import type { ClaudeRequestBody } from "./prompt";

const KEY = "sk-ant-FAKE-test-key-0000";
const body: ClaudeRequestBody = { max_tokens: 10, thinking: { type: "disabled" }, system: "s", messages: [{ role: "user", content: "u" }] };
const okRes = (content: unknown[] = [{ type: "text", text: "hello" }], extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: "message", role: "assistant", content, stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 }, ...extra }), { status: 200 });
const errRes = (status: number) => new Response(JSON.stringify({ type: "error", error: { type: "x", message: `secret detail ${KEY}` } }), { status });
const opts = (f: unknown, extra = {}) => ({ apiKey: KEY, model: CLAUDE_DEFAULT_MODEL, body, fetchImpl: f as typeof fetch, sleep: async () => {}, ...extra });

describe("callClaude", () => {
  it("success: key only in x-api-key header; documented headers/endpoint; joins text blocks, ignores non-text; usage reported", async () => {
    const f = vi.fn(async () => okRes([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "Hello " }, { type: "text", text: "world" }]));
    const logs: unknown[] = [];
    const r = await callClaude(opts(f, { log: (e: unknown) => logs.push(e) }));
    expect(r).toEqual({ ok: true, text: "Hello world", tokens: { input: 5, output: 2 }, stopReason: "end_turn", truncated: false });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CLAUDE_URL);
    expect(url).not.toContain(KEY);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json", "x-api-key": KEY, "anthropic-version": ANTHROPIC_VERSION });
    const sent = JSON.parse(String(init.body));
    expect(sent).toEqual({ model: CLAUDE_DEFAULT_MODEL, ...body });
    expect(sent.temperature).toBeUndefined();
    expect(sent.tools).toBeUndefined();
    expect(String(init.body)).not.toContain(KEY);
    expect(JSON.stringify(logs)).not.toContain(KEY);
    expect(JSON.stringify(logs)).not.toContain("Hello");
    expect(logs).toEqual([{ status: 200, ms: expect.any(Number), tokens: { input: 5, output: 2 }, attempt: 1, stop_reason: "end_turn" }]);
  });
  it("retries once on 429 then succeeds; no retry on 400, error never echoes provider body or key", async () => {
    const f = vi.fn().mockResolvedValueOnce(errRes(429)).mockResolvedValueOnce(okRes());
    expect((await callClaude(opts(f))).ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
    const g = vi.fn(async () => errRes(400));
    const r = await callClaude(opts(g));
    expect(r).toEqual({ ok: false, code: "bad_request" });
    expect(g).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain("secret detail");
  });
  it("529 overloaded: retried once, then succeeds; persistent 529 -> provider_busy", async () => {
    const f = vi.fn().mockResolvedValueOnce(errRes(529)).mockResolvedValueOnce(okRes());
    expect((await callClaude(opts(f))).ok).toBe(true);
    const g = vi.fn(async () => errRes(529));
    expect(await callClaude(opts(g))).toEqual({ ok: false, code: "provider_busy" });
    expect(g).toHaveBeenCalledTimes(2);
  });
  it("401/403 -> auth and 402 -> billing (no retry); persistent 500 -> provider_error after one retry; 429 twice -> provider_busy", async () => {
    for (const st of [401, 403]) {
      const a = vi.fn(async () => errRes(st));
      expect(await callClaude(opts(a))).toEqual({ ok: false, code: "auth" });
      expect(a).toHaveBeenCalledTimes(1);
    }
    expect(await callClaude(opts(vi.fn(async () => errRes(402))))).toEqual({ ok: false, code: "billing" });
    const s = vi.fn(async () => errRes(500));
    expect(await callClaude(opts(s))).toEqual({ ok: false, code: "provider_error" });
    expect(s).toHaveBeenCalledTimes(2);
    expect(await callClaude(opts(vi.fn(async () => errRes(429))))).toEqual({ ok: false, code: "provider_busy" });
  });
  it("times out via AbortController without retrying", async () => {
    const f = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => { init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))); }));
    const r = await callClaude(opts(f, { timeoutMs: 20 }));
    expect(r).toEqual({ ok: false, code: "timeout" });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("network failure retries once then network", async () => {
    const f = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await callClaude(opts(f))).toEqual({ ok: false, code: "network" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("malformed / empty / refusal responses are mapped, never thrown", async () => {
    const mk = (b: unknown) => (async () => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: 200 }));
    expect(await callClaude(opts(mk("not json")))).toEqual({ ok: false, code: "bad_response" });
    expect(await callClaude(opts(mk({})))).toEqual({ ok: false, code: "bad_response" });
    expect(await callClaude(opts(mk({ content: [] })))).toEqual({ ok: false, code: "bad_response" });
    expect(await callClaude(opts(mk({ content: [{ type: "tool_use" }] })))).toEqual({ ok: false, code: "bad_response" });
    expect(await callClaude(opts(mk({ content: [{ type: "text", text: "partial" }], stop_reason: "refusal" })))).toEqual({ ok: false, code: "blocked" });
    expect(await callClaude(opts(mk({ content: [], stop_reason: "refusal" })))).toEqual({ ok: false, code: "blocked" });
  });
  it("stop_reason max_tokens -> ok with truncated true and the partial text; stop_reason is logged without content", async () => {
    const f = vi.fn(async () => okRes([{ type: "thinking", thinking: "", signature: "sig" }, { type: "redacted_thinking", data: "x" }, { type: "text", text: "partial" }], { stop_reason: "max_tokens" }));
    const logs: unknown[] = [];
    const r = await callClaude(opts(f, { log: (e: unknown) => logs.push(e) }));
    expect(r).toMatchObject({ ok: true, text: "partial", truncated: true, stopReason: "max_tokens" });
    expect(logs).toEqual([expect.objectContaining({ status: 200, stop_reason: "max_tokens" })]);
    expect(JSON.stringify(logs)).not.toContain("partial");
  });
  it("only thinking blocks (budget spent thinking) is bad_response, not a fake success", async () => {
    const f = vi.fn(async () => okRes([{ type: "thinking", thinking: "", signature: "s" }], { stop_reason: "max_tokens" }));
    expect(await callClaude(opts(f))).toEqual({ ok: false, code: "bad_response" });
  });
  it("rejects model names that could alter the request", async () => {
    const f = vi.fn();
    expect(await callClaude(opts(f, { model: "x/../y?key=1" }))).toEqual({ ok: false, code: "bad_request" });
    expect(f).not.toHaveBeenCalled();
  });
});
