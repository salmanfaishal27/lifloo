# AI Finance (Anthropic Claude) — read-only assistant

Status: coded and tested with a fake network. **A real Claude call has NOT been made or tested** (no key was available to the developer). First real use is by the owner after adding the key. This replaced an earlier Google Gemini implementation, which was deleted (no Gemini code or setting remains).

## What it is
Header sparkle button → panel. You ask a question about your finances; the server builds a small summary of your data, sends it to the Anthropic Messages API, and shows the answer as plain text. **Read-only**: no tools, the model cannot change data. **Nothing is stored** on LIFLOO's side (no chat history, no prompts, no answers); the answer exists only on screen.

## What is sent (per question)
Always (both scopes): currency + timezone + today's date; account **names, types and current balances** (never account numbers, ids); monthly income/expense/net for the last 12 calendar months; top categories per month.
With **"Notes are included"** (default): up to **300** transactions (most relevant by keyword match against note/category, then most recent), each as `date | amount | kind | category | account name | note`.
**"Summary only"** sends no transaction rows.
Notes are sanitized first: digit runs of 6+, `#…` reference blobs, QRIS/NBMB codes, emails, URLs, phone numbers, card fragments (`**** 1234`), long mixed letter-digit tokens are removed; newlines and `< > \` |` are removed; max 80 chars.
Hard caps: 300 rows, 60 000 characters, 6 pages × 500 rows read from the database, question ≤ 500 chars.

## What is never sent
Row ids, owner/user ids, tokens/keys, settings other than currency/timezone, account numbers, tasks, journal, habits, health. The API key stays on the server (Worker secret), travels only in the `x-api-key` header to Anthropic, and is never returned to the browser or logged.

## Provider data handling
The panel says your questions and the finance data needed to answer are sent to Anthropic (Claude API), and tells you to read Anthropic's current API data-handling terms (retention, training and review rules are Anthropic's and can change; this project did not verify them, so none are asserted here). Read them on Anthropic's site before enabling.

## Gating and consent version
`prefs.aiEnabled` **and** `prefs.aiScope.tx` **and** `prefs.aiConsent === AI_CONSENT_VERSION` (`lib/ai/consent.ts`, currently **2**) must all hold. Default is off. The panel's disclosure + "I understand, enable" button sets all three; "Turn AI Assistant off" clears `aiEnabled`. Settings › Privacy & AI shows the same switches, but flipping the switch there alone does not satisfy the version, so the panel still asks for consent.
Why: the consent text changed (Google → Anthropic). A flag set during the Gemini era carries no version (or an older one), so the server answers 403 `ai_disabled` and `/ai/status` reports `enabled:false` until the owner re-confirms in the panel. Bump `AI_CONSENT_VERSION` whenever the provider or what is sent changes. No migration: `aiConsent` is an optional field in the existing preferences JSON (`app_settings`). It is client-settable by the (single) owner, like the other flags.

## Owner steps to enable
1. Create an Anthropic Console account (https://console.anthropic.com), buy the **minimum prepaid credits**, and create an API key. Keep spend limits low there.
2. Cloudflare dashboard → Workers & Pages → `lifloo` → Settings → Variables and Secrets → **Add** → type **Secret**, name `ANTHROPIC_API_KEY`, paste the key → Deploy. (Same on `lifloo-staging` if wanted.) CLI alternative: `npx wrangler secret put ANTHROPIC_API_KEY`.
3. Optional: `ANTHROPIC_MODEL`. Default `claude-haiku-5-5`; `claude-sonnet-5-5` is stronger but ~20x the price. If you set it, add it **as a Secret type** or leave it unset (see "Deploys").
4. Open LIFLOO → sparkle button → read the disclosure → "I understand, enable AI Assistant".
5. After Claude works, delete the old `GEMINI_API_KEY` secret in Cloudflare (nothing reads it anymore) and revoke the old key in Google AI Studio.
Without the secret the panel says "AI is not set up yet" and the API returns 503 `ai_not_configured`.

## Deploys do not wipe the secret
Secrets are never deleted by `wrangler deploy`. `deploy.yml` passes `--var DATA_MODE…` and the config has a `vars` block; by default wrangler **deletes dashboard-set plaintext variables** that are not in the config (unless `--keep-vars` / `keep_vars`). So `ANTHROPIC_API_KEY` as a Secret is safe; a plaintext `ANTHROPIC_MODEL` set only in the dashboard could be wiped by the next deploy — use a Secret-type value or leave the default. Not exercised against the real deploy pipeline.

## API facts (from Anthropic's official docs, read 2026-12-14)
- Endpoint `POST https://api.anthropic.com/v1/messages` (https://platform.claude.com/docs/en/api/messages, https://platform.claude.com/docs/en/api/errors).
- Headers: `x-api-key` (key only here, never URL/body), `anthropic-version`, `content-type: application/json` (https://platform.claude.com/docs/en/api/overview: `anthropic-version` and `content-type` required; `x-api-key` is the legacy-fallback key header). We send `anthropic-version: 2026-10-21`, the value the versioning page (https://platform.claude.com/docs/en/api/versioning) lists first and recommends. The older `2023-06-01` is also listed in the version history but we did not confirm it is still accepted.
- **No `temperature`**: the versioning/migration pages (https://platform.claude.com/docs/en/api/migration-2026-10-21) say that from `2026-10-21` a request containing `temperature`, `top_p` or `top_k` returns 400, and the Sonnet 5.5 model page says the same. So the request has none (the brief asked for a low temperature; it cannot be sent). Brevity/accuracy rely on the system prompt.
- Body: `model`, `max_tokens` (1024), `system` (string), `messages` (one `user` message). Response: `content[]` blocks (we join `type:"text"` blocks, ignore others such as thinking), `stop_reason` (`refusal` → mapped to "declined"), `usage.input_tokens` / `output_tokens` (logged as counts only). Haiku 5.5 / Sonnet 5.5 may think by default and `max_tokens` includes it; if answers get cut short, raise `max_tokens` in `lib/ai/prompt.ts`.
- Errors: 400 `invalid_request_error`, 401 `authentication_error`, 402 `billing_error`, 403 `permission_error`, 404, 413, 429 `rate_limit_error`, 500 `api_error`, 504 `timeout_error`, 529 `overloaded_error`. Mapping: 401/403 → "check ANTHROPIC_API_KEY"; 402 → billing; 400/404/413 → "request rejected, check ANTHROPIC_MODEL"; 429/529 → busy (one retry); 5xx → provider error (one retry); abort → timeout. Provider bodies are never forwarded or logged. A 429 can also be a spend cap that stays until raised (errors page).
- Models (https://platform.claude.com/docs/en/about-claude/models/overview): `claude-haiku-5-5` and `claude-sonnet-5-5` are both listed Claude API ids (dateless ids are pinned snapshots).
- Pricing (https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-14): Haiku 5.5 $0.10 input / $0.50 output per MTok for prompts ≤100k tokens ($0.50 / $2.50 above); Sonnet 5.5 $2 / $10. Prices change; check the page. Billed by Anthropic from prepaid credit.

## Limits and cost control
- **Per-question size**: caps above; request body to the Worker ≤ 64 KB.
- **Rate limit**: 20 questions/hour and 100/day, stored in one `app_settings` row (key `aiUsage`; no migration; one read + one write per question; RLS owner-only). Hour and day are UTC. Counted *before* calling Google (failed calls count). Not atomic: two requests in the same few milliseconds may count once — acceptable for one owner. Fail-closed: if the counter cannot be read/written the question is refused (503). 429 includes `Retry-After`.
- Claude call: 15 s timeout (AbortController), one retry after 800 ms on 429/5xx/529 (network errors: one retry after 600 ms), none on other 4xx or timeout. `max_tokens` 1024.
- Worker load (Error 1102): the question path reads ≤ 6 pages of 500 rows plus one tiny window query, then aggregates in memory; it never loads full history.
- Rough cost: a full-context question is about 15–25k input tokens and up to ~1k output tokens. At Haiku 5.5's listed price (below) that is on the order of $0.002–$0.004 per question; the 100/day ceiling bounds the worst case at well under $1/day. With Sonnet 5.5 ($2/$10 per MTok) roughly 20x more. Estimate, not measured.

## Prompt-injection stance
Transaction text is untrusted: sanitized, placed between per-request unique `DATA_BEGIN_x`/`DATA_END_x` markers (marker lookalikes stripped from notes), and the system instruction says to treat it as data only. The model has no tools and no write path, so the worst case is a misleading answer, not a data change. Tests: `lib/ai/prompt.test.ts`.

## Not tested / known gaps
- **No real Claude request** (no key); client, error mapping and parsing are tested against the documented shape with a fake `fetch` only. In particular the `2026-10-21` version value and "no temperature" rely on docs, not a live call.
- Not tested in a browser (mobile 375 px layout reasoned from existing CSS classes) or on the production Worker / Cloudflare.
- Rate limit and deploy behaviour as described above are untested on Cloudflare.
- Anthropic's data-handling terms were not read or verified.
- Answers can be wrong; arithmetic is done by the model on summaries (totals are pre-computed, but the model may misread). Truncation is reported to the model and the user.
- Journal/tasks/habits are never sent; `aiScope.task/jr/hab` switches have no effect yet.

## Finance "AI analysis" card (`POST /api/v1/ai/analyze`)
Card on Finance › Summary. Press **Analyze** → a plain-text report with fixed headings: *Overall condition, What changed, Watch out for, Suggestions (3–5), Data limits*. Same trust rules as the assistant: read-only, no tools, no `temperature`, same gates (`aiEnabled` + `aiScope.tx` + `aiConsent === 2`), key only on the server. If AI is off/outdated the button opens the existing AI panel (consent flow) instead of calling; if the key is missing the card says so.

**Quota cost:** one analysis = **one** request from the same 20/hour, 100/day counter (`takeQuestion`, counted before the Claude call; failed calls count). Response carries `remaining` and the card shows it.

**Numbers are computed by code, not by the model** (`lib/ai/analysis.ts`): current vs comparison period income/expense/net/savings rate, 6- (month) or 12-month (quarter) trend table, top 8 expense categories with amount and % change, current-month budget use, unpaid bills (overdue flagged), outstanding debts, net worth after debts (`computeNetWorth`), active account balances, and the existing Financial Health results (`buildFinancialHealth` with the owner's thresholds). Loans given and repaid are left out of every total and shared costs repaid lower the expense total (same `sumByKind` rule as the screens, see `FINANCIAL-HEALTH.md`); their amounts are stated on separate lines, only when present. The assistant's context does the same. The prompt tells the model not to do arithmetic. With **Notes included**, the 10 largest current-period expenses are added with sanitized notes (same sanitizer as the assistant); **Summary only** sends none.
- **Period:** `month` (default) = this month to date vs the previous full month, trend 6 months; `quarter` = last 3 months (incl. this month to date) vs the 3 before, trend 12 months. Reads 6 / 12 calendar months of transactions (max 3 / 6 pages × 500 rows) + categories, budgets, bills, debts; one tiny window query for balances. Facts capped at 30 000 characters. No per-row dump of old months.
- **Language:** the report is written in **Indonesian** (constant `AI_REPORT_LANGUAGE` in `lib/ai/analysis.ts`); the five headings stay English so the UI can split them. UI text stays English.
- **Output size:** `max_tokens` **2048** for this route only (assistant stays 1024); Claude timeout 30 s for this route (assistant 15 s); still no `temperature`. The system instruction asks for ≤ ~350 words.
- **Storage:** the latest report is kept **only in this browser** (`localStorage` key `lifloo.ai.analysis.v1`, with timestamp, scope and period); nothing is stored server-side; the **Clear** button removes it. Rendering is React text (`whiteSpace: pre-wrap`), never HTML.
- **Rough cost:** facts are ~2–6k tokens in, ≤ 2k out; far smaller than a full-context question. Estimate, not measured.

Not tested: **no real Claude call**; browser/375 px rendering not checked; Cloudflare behaviour (Error 1102 headroom of the 3–6 page read, 30 s timeout on Workers) not measured; report quality and Indonesian wording unseen. Tests: `lib/ai/analysis.test.ts` (facts math, prompt structure, hostile note delimiting), `lib/ai/analysis-cache.test.ts`, `lib/api/ai.test.ts` (gating, rate limit, success and provider errors with a fake `fetch`).

## Fix: truncated / low-quality report (2026-12-14)
First real production report was cut off after one bullet (no "Data limits"), invented a meaning for a category ("pembayaran kartu kredit"), printed `IDR 55667520`, leaked `FINANCIAL_HEALTH`, and showed English headings over Indonesian text.

**Cause (probable, not reproduced against a live call):** Haiku 5.5 thinks by default (adaptive) and thinking tokens count toward `max_tokens` ("a hard cap on total output ... thinking and response text combined"), and the client treated `stop_reason: max_tokens` as success.

**Changes**
- Request now sends `"thinking": {"type": "disabled"}` for both `/ai/ask` and `/ai/analyze` (still no temperature/top_p/top_k/tools). `output_config.effort` is left at its default (`medium`); `disabled` is valid at effort `high` or below.
- `max_tokens`: analyze **3000** (about 300-350 Indonesian words is roughly 800-1,100 tokens; Indonesian tokenizes heavier than English, so ~3x margin; the cap costs nothing unless used and thinking no longer eats it), ask stays **1024** (about 150 words).
- `stop_reason` `max_tokens` (and `model_context_window_exceeded`) -> HTTP 200 with `truncated: true` and the partial text. The old "some data rows were not read" flag is now `dataTruncated` (also on `/ai/ask`). A report missing any of the five section tokens (`missingSections`) is also `truncated: true`. `refusal` is still an error (422). Only thinking/no text -> `bad_response`.
- Logs (status, ms, tokens, attempt) now include `stop_reason`; never content.
- UI: amber "The report was cut off. Try again, or choose Summary only / Month." in the card (button becomes "Try again"; the flag is cached with the report); assistant panel shows "The answer was cut off. Try again, or ask a shorter question." Section tokens stay English for splitting; the card shows Kondisi umum / Perubahan / Perlu diwaspadai / Saran / Batas data.
- Data block formatted by one helper (`lib/ai/format.ts`): `Rp 55.667.520`, `-Rp 2.211.142`, `37,3%`; prompt rules (both prompts): never explain/guess what a category/account is ("kategori ini"), never print raw keys such as FINANCIAL_HEALTH, rupiah/percent style incl. "Rp 55,7 juta", figures "from the provided data" and "kemungkinan" for inferred causes, ~300 words, report must end with Data limits, do not translate/rename the five tokens.

**Verified API facts (docs read 2026-12-14)**
- Haiku 5.5 default thinking is adaptive; disable with `thinking: {"type": "disabled"}`; `type: "enabled"` with `budget_tokens` and `between_tools` return 400. Thinking is billed as output tokens and counts toward `max_tokens`. https://platform.claude.com/docs/en/build-with-claude/thinking , .../extended-thinking , .../effort , .../thinking-steering-and-cost
- `output_config.effort` values: `low`, `medium` (default), `high`, `xhigh`, `max`; `disabled` thinking is rejected at `xhigh`/`max`. https://platform.claude.com/docs/en/build-with-claude/effort
- Thinking content block types: `thinking`, `redacted_thinking`; we keep only `type: "text"` blocks.
- `stop_reason` values: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, `model_context_window_exceeded`. https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
- The `2026-10-21` "no sampling params on any model" rule: the fetching helper only saw it via a model-extracted summary; it matches the migration page cited above. Not verified by a live call.

**Not tested:** a real Claude call (the fix is verified only against the documented shape with a fake `fetch`: request body has `thinking` disabled and no temperature/tools; max_tokens/missing-section/thinking-block handling); whether the prompt really yields the requested style and whether 3000 tokens is enough in practice; 375 px rendering of the amber notices; Cloudflare runtime behaviour.
