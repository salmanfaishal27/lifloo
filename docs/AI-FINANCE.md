# AI Finance (Google Gemini) — read-only assistant

Status: coded and tested with a fake network. **A real Gemini call has NOT been made or tested** (no key was available to the developer). First real use is by the owner after adding the key.

## What it is
Header sparkle button → panel. You ask a question about your finances; the server builds a small summary of your data, sends it to Gemini `generateContent`, and shows the answer as plain text. **Read-only**: no tools / function calling, the model cannot change data. **Nothing is stored** on LIFLOO's side (no chat history, no prompts, no answers); the answer exists only on screen.

## What is sent (per question)
Always (both scopes): currency + timezone + today's date; account **names, types and current balances** (never account numbers, ids); monthly income/expense/net for the last 12 calendar months; top categories per month.
With **"Notes are included"** (default): up to **300** transactions (most relevant by keyword match against note/category, then most recent), each as `date | amount | kind | category | account name | note`.
**"Summary only"** sends no transaction rows.
Notes are sanitized first: digit runs of 6+, `#…` reference blobs, QRIS/NBMB codes, emails, URLs, phone numbers, card fragments (`**** 1234`), long mixed letter-digit tokens are removed; newlines and `< > \` |` are removed; max 80 chars.
Hard caps: 300 rows, 60 000 characters, 6 pages × 500 rows read from the database, question ≤ 500 chars.

## What is never sent
Row ids, owner/user ids, tokens/keys, settings other than currency/timezone, account numbers, tasks, journal, habits, health. The API key stays on the server (Worker secret), travels only in the `x-goog-api-key` header to Google, and is never returned to the browser or logged.

## Privacy tiers (Google's terms, read 2026-12-14 at https://aistudio.google.com/docs/terms, effective 2026-03-23)
- **Free API tier ("Unpaid Services")**: Google may use submitted content and responses to provide, improve and develop products and ML; human reviewers may read it. The panel shows this disclosure before AI can be enabled. (In the EEA/Switzerland/UK paid-service terms apply even to free quota, per the same page.)
- **Paid tier**: prompts/responses are not used to improve products; logged for a limited time for abuse detection.
- A Gemini *consumer subscription* does not include API access; the key comes from Google AI Studio.

## Gating
`prefs.aiEnabled` **and** `prefs.aiScope.tx` must both be true (default false). The panel's one-time disclosure + "I understand, enable" button sets both; "Turn AI Assistant off" clears `aiEnabled`. Settings › Privacy & AI shows the same switches. When off the server answers 403 and never calls Google.

## Owner steps to enable
1. Google AI Studio (https://aistudio.google.com) → create an API key. Decide free vs paid tier (see above).
2. Cloudflare dashboard → Workers & Pages → `lifloo` → Settings → Variables and Secrets → **Add** → type **Secret**, name `GEMINI_API_KEY`, paste the key → Deploy. (Do the same on `lifloo-staging` if you want it there.) CLI alternative: `npx wrangler secret put GEMINI_API_KEY`.
3. Optional: `GEMINI_MODEL`. Default is `gemini-3.5-flash-lite`. If you set it, add it **as a Secret type too** (see "Deploys" below) or leave it unset.
4. Open LIFLOO → sparkle button → read the disclosure → "I understand, enable AI Assistant".
Without the secret the panel says "AI is not set up yet" and the API returns 503 `ai_not_configured`.

## Deploys do not wipe the secret
Secrets are never deleted by `wrangler deploy` (Cloudflare docs: secrets are managed separately from config; checked via search 2026-12-14). `deploy.yml` passes `--var DATA_MODE…` and the config has a `vars` block; by default wrangler **deletes dashboard-set plaintext variables** that are not in the config (unless `--keep-vars` / `keep_vars`). So: `GEMINI_API_KEY` as a Secret is safe; a plaintext `GEMINI_MODEL` set only in the dashboard could be wiped by the next deploy — use a Secret-type value or leave the default. Not exercised against the real deploy pipeline.

## Model and endpoint (verified from Google's official docs, 2026-12-14)
- Docs moved from ai.google.dev to aistudio.google.com: models https://aistudio.google.com/docs/models, REST reference https://aistudio.google.com/api-reference/generate-content, key page https://aistudio.google.com/docs/api-key.
- `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, header `x-goog-api-key` (the reference's curl examples also show `?key=`; we do **not** use it).
- Body: `systemInstruction`, `contents[].parts[].text`, `generationConfig{temperature,maxOutputTokens}`; answer = `candidates[0].content.parts[].text`; `usageMetadata.{prompt,candidates,total}TokenCount` (logged as counts only).
- Default model `gemini-3.5-flash-lite`: listed "Stable", described as the fastest/lowest-cost general model for high-volume tasks, $0.30 / $2.50 per 1M input/output tokens (docs "choosing a model"). Alternatives marked Stable: `gemini-3.8-flash`, `gemini-3.6-flash`. The default is my choice (cost + stability), not a Google recommendation for finance Q&A; change via `GEMINI_MODEL` if answers are weak. Model names change: if Google retires it, Gemini returns an error and the panel says the request was rejected ("Check GEMINI_MODEL").
- Docs say `temperature` is silently ignored on Gemini 3.6 Flash and newer; we still send 0.2, and the system instruction asks for concise, data-only answers.

## Limits and cost control
- **Per-question size**: caps above; request body to the Worker ≤ 64 KB.
- **Rate limit**: 20 questions/hour and 100/day, stored in one `app_settings` row (key `aiUsage`; no migration; one read + one write per question; RLS owner-only). Hour and day are UTC. Counted *before* calling Google (failed calls count). Not atomic: two requests in the same few milliseconds may count once — acceptable for one owner. Fail-closed: if the counter cannot be read/written the question is refused (503). 429 includes `Retry-After`.
- Gemini call: 15 s timeout, one retry on 429/5xx (800 ms), none on 4xx/timeout.
- Worker load (Error 1102): the question path reads ≤ 6 pages of 500 rows plus one tiny window query, then aggregates in memory; it never loads full history.
- Rough cost: a full-context question is about 15–25k input tokens; at the default model's listed price that is on the order of $0.005–$0.01 per question; 100/day ceiling ⇒ ≲ $1/day worst case. Estimate, not measured.

## Prompt-injection stance
Transaction text is untrusted: sanitized, placed between per-request unique `DATA_BEGIN_x`/`DATA_END_x` markers (marker lookalikes stripped from notes), and the system instruction says to treat it as data only. The model has no tools and no write path, so the worst case is a misleading answer, not a data change. Tests: `lib/ai/prompt.test.ts`.

## Not tested / known gaps
- No real Gemini request (no key); response parsing is tested against the documented shape only.
- Not tested in a browser (mobile 375 px layout reasoned from existing CSS classes) or on the production Worker.
- Rate limit and deploy behaviour as described above are untested on Cloudflare.
- Answers can be wrong; arithmetic is done by the model on summaries (the totals are pre-computed, but the model may misread). Truncation is reported to the model and the user.
- Journal/tasks/habits are never sent; `aiScope.task/jr/hab` switches have no effect yet.
