import { describe, expect, it, vi } from "vitest";
import { callGemini, GEMINI_DEFAULT_MODEL } from "./gemini";
import type { GeminiRequestBody } from "./prompt";

const KEY = "AIzaFAKE-test-key-0000";
const body: GeminiRequestBody = { systemInstruction: { parts: [{ text: "s" }] }, contents: [{ role: "user", parts: [{ text: "u" }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 10 } };
const okRes = (text = "hello") => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 } }), { status: 200 });
const opts = (f: typeof fetch, extra = {}) => ({ apiKey: KEY, model: GEMINI_DEFAULT_MODEL, body, fetchImpl: f, sleep: async () => {}, ...extra });

describe("callGemini", () => {
  it("success: key only in x-goog-api-key header, not in URL or body; token counts reported", async () => {
    const f = vi.fn(async () => okRes("hi"));
    const logs: unknown[] = [];
    const r = await callGemini(opts(f as unknown as typeof fetch, { log: (e: unknown) => logs.push(e) }));
    expect(r).toEqual({ ok: true, text: "hi", tokens: { prompt: 5, output: 2, total: 7 } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_DEFAULT_MODEL}:generateContent`);
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect(String(init.body)).not.toContain(KEY);
    expect(JSON.stringify(logs)).not.toContain(KEY);
    expect(JSON.stringify(logs)).not.toContain("hello");
  });
  it("retries once on 429 then succeeds; no retry on 4xx", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 429 })).mockResolvedValueOnce(okRes());
    expect((await callGemini(opts(f as unknown as typeof fetch))).ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
    const g = vi.fn(async () => new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), { status: 400 }));
    const r = await callGemini(opts(g as unknown as typeof fetch));
    expect(r).toEqual({ ok: false, code: "bad_request" });
    expect(g).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
  it("401/403 -> auth (no retry); persistent 5xx -> provider_error after one retry; 429 twice -> provider_busy", async () => {
    const a = vi.fn(async () => new Response("{}", { status: 403 }));
    expect(await callGemini(opts(a as unknown as typeof fetch))).toEqual({ ok: false, code: "auth" });
    expect(a).toHaveBeenCalledTimes(1);
    const s = vi.fn(async () => new Response("{}", { status: 503 }));
    expect(await callGemini(opts(s as unknown as typeof fetch))).toEqual({ ok: false, code: "provider_error" });
    expect(s).toHaveBeenCalledTimes(2);
    const t = vi.fn(async () => new Response("{}", { status: 429 }));
    expect(await callGemini(opts(t as unknown as typeof fetch))).toEqual({ ok: false, code: "provider_busy" });
  });
  it("times out via AbortController without retrying", async () => {
    const f = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => { init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))); }));
    const r = await callGemini(opts(f as unknown as typeof fetch, { timeoutMs: 20 }));
    expect(r).toEqual({ ok: false, code: "timeout" });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("malformed / empty / blocked responses are mapped, never thrown", async () => {
    const mk = (b: unknown) => (async () => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: 200 })) as unknown as typeof fetch;
    expect(await callGemini(opts(mk("not json")))).toEqual({ ok: false, code: "bad_response" });
    expect(await callGemini(opts(mk({ candidates: [] })))).toEqual({ ok: false, code: "bad_response" });
    expect(await callGemini(opts(mk({ promptFeedback: { blockReason: "SAFETY" } })))).toEqual({ ok: false, code: "blocked" });
    expect(await callGemini(opts(mk({ candidates: [{ finishReason: "SAFETY" }] })))).toEqual({ ok: false, code: "blocked" });
  });
  it("rejects model names that could alter the URL", async () => {
    const f = vi.fn();
    expect(await callGemini(opts(f as unknown as typeof fetch, { model: "x/../y?key=1" }))).toEqual({ ok: false, code: "bad_request" });
    expect(f).not.toHaveBeenCalled();
  });
});
