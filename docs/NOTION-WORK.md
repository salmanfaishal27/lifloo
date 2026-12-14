# Notion "Work" list (read-only)

Shows the owner's office task list from a Notion database inside LIFLOO: **Activities → Work** tab and an **Overview → Work (Notion)** widget.

## What it does / does not do
- **Read-only.** The server makes only these Notion calls: `GET /v1/databases/{id}`, `GET /v1/data_sources/{id}`, `POST /v1/data_sources/{id}/query` (a read; it changes nothing). There is no write path; a test asserts that no other call is ever made. The integration should also only hold the *Read content* capability, so Notion itself would refuse writes.
- **Not stored.** Titles, statuses and due dates are fetched per request, pass through the Cloudflare Worker, and live only (a) in the browser's React state and (b) in a ~60 s cache in the Worker isolate's memory (lost when the isolate recycles; not shared and not persistent). Nothing goes to Supabase, localStorage or logs.
- **Not in backups, not in exports, not in the AI assistant context.** The backup job, Export, and `lib/ai/*` never read it.
- **No two-way sync, no import** into LIFLOO tables. Edit tasks in Notion ("Open in Notion" link on each row).
- The key is a Cloudflare **Secret**; it is sent only in the `Authorization` header from the Worker to `api.notion.com` and never reaches the browser.

## Owner steps
1. Notion → <https://www.notion.so/profile/integrations> → **New integration** (type *Internal*). Under Capabilities keep **Read content** only (untick insert/update content, comments, user info).
2. Copy the *Internal Integration Secret*.
3. Open your work database in Notion → **•••** (top right) → **Connections** → add your integration. (Without this Notion answers "not found" — see troubleshooting.)
4. Copy the database ID: open the database as a full page; the URL is `https://www.notion.so/<workspace>/<32-hex-id>?v=…` — the 32 hex characters before `?v=` are the ID (dashes optional). Use the *database* ID, not a view ID.
5. Cloudflare dashboard → Workers & Pages → `lifloo` → Settings → Variables and Secrets → add two **Secret**-type entries: `NOTION_API_KEY` and `NOTION_DATABASE_ID`. (Secret type, not plaintext: `deploy.yml` deletes plaintext dashboard variables, and the repo is public so IDs are not committed.) CLI alternative: `npx wrangler secret put NOTION_API_KEY` and `… NOTION_DATABASE_ID`.
6. Redeploy needed? Adding a secret in the dashboard creates a new Worker version that picks it up; if the Work tab still says "not connected", trigger a redeploy (re-run the Deploy workflow) once. Secrets survive later deploys. Same for `lifloo-staging` if wanted.

## How properties are chosen (auto-detection)
From the database (data source) schema: **title** = the title property; **Status** = first property of type `status`, else a `select` named like status/state/progress; **Due** = a `date` property, preferring a name containing due/deadline/tenggat/target, else the first date; **Priority** = a `select` named like priority/urgency; **Assignee** = a `people` property. `GET /api/v1/work/status` returns the detected names/types (no page data) so you can check the guess.

Groups: with a Notion *status* property, Notion's own groups decide (group "Complete" → Done; a group named like "In progress" → In progress; the rest → To do). With a *select*, names such as Done/Complete/Selesai → Done and In progress/Doing/Review → In progress.

**Fixing a wrong guess without code:** save `workNotion` in settings (validated, stored in the existing `app_settings` table — no migration), e.g. from the browser console while signed in:
```js
fetch("/api/v1/settings",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({workNotion:{statusProp:"Stage",dueProp:"Target date",priorityProp:"Urgency",doneValues:["Shipped","Cancelled"]}})}).then(r=>r.json()).then(console.log)
```
All fields optional; names match case-insensitively; `doneValues` replaces done-detection. There is no settings screen for this yet.

## API
`GET /api/v1/work/status` → `{ configured, detected? }`. `GET /api/v1/work/tasks?includeDone=0|1[&fresh=1]` → `{ tasks[], fetchedAt, truncated, cached, doneCount }`, task = `{ id, title, status, statusGroup: todo|doing|done, due?: YYYY-MM-DD, priority?, url, editedAt }`, sorted by due date then priority (undated last). Owner session required (401), no-store, GET only (other methods 405). Missing secrets → 503 `work_not_configured` ("Notion is not configured…"). Notion errors map to safe messages (401/403 → 503, not found/not shared → 503, 429 → 429 + `Retry-After`, 5xx/network → 502); provider bodies are never forwarded or logged — logs only carry operation, HTTP status, duration, counts. `fresh=1` (Refresh button) bypasses the cache only if the cached data is older than 10 s.

## Limits
- At most **300 pages** per refresh (3 queries × 100), newest-edited first; if more exist the UI says so (`truncated`). Chosen to stay far below Cloudflare Error 1102 (CPU) and Notion's ~3 req/s limit. Total Notion requests per cold load: 2 (schema) + ≤3 (pages) = ≤5.
- One 10 s timeout per request, one retry on 429 (honors `Retry-After`, capped at 3 s) and 5xx/network.
- If the database has several data sources, the first is used.
- Page titles over 300 characters are cut; relation/rollup/formula properties are ignored.
- The cache is per Worker isolate, so different isolates may each call Notion once per minute.

## Troubleshooting
| Symptom | Cause / fix |
|---|---|
| "Notion is not connected yet" | Secrets missing or ID not 32-hex. Re-check names, redeploy once. |
| "Notion could not find the database…" | Notion returns *not found* for databases not shared with the integration. Share via **•••** → **Connections**; check you used the database ID. |
| "…lacks permission" | Integration lacks *Read content*. |
| "Notion rejected the key" | Wrong/rotated secret. |
| Wrong status/due column | See `work/status` and the `workNotion` override. |
| Empty list but Notion has items | Check sharing; items in the trash are skipped. |

## Verified Notion API facts (read 2026-12-14 from Notion's official docs)
- Base `https://api.notion.com`; header `Notion-Version` is **required** (missing → 400 `missing_version`) — <https://developers.notion.com/reference/versioning>. Versions listed, newest first: 2026-12-01, 2026-03-11, 2025-09-03, 2022-06-28 … — <https://developers.notion.com/reference/changes-by-version>. Notion states older versions stay supported.
- **Data sources vs databases:** since 2025-09-03 a database is a container of data sources; querying is `POST /v1/data_sources/{id}/query` — <https://developers.notion.com/reference/query-a-data-source>. The old `POST /v1/databases/{id}/query` is marked deprecated (still documented for ≤2022-06-28) — <https://developers.notion.com/reference/post-database-query>. A data source id comes from the `data_sources[]` array of `GET /v1/databases/{id}` — <https://developers.notion.com/reference/retrieve-a-database>; its schema from `GET /v1/data_sources/{id}` — <https://developers.notion.com/reference/retrieve-a-data-source>.
- **Version choice: `2025-09-03`** (the first version with data sources; the newer ones' differences — 2026-12-01 returns only the title property unless `filter_properties` is passed — are handled anyway because we always pass `filter_properties`). Query body keys used: `page_size`, `sorts` (`last_edited_time` descending), `start_cursor`; `filter_properties` is a repeated query-string parameter. Response: `results`, `next_cursor`, `has_more`. Needs *Read content*; 404 if the database isn't shared.
- Schema `properties[name] = { id, name, type, <type>: config }`; `status` config has `options[]` and `groups[]` (`name`, `option_ids`); `select` has `options[]`. Page: `id`, `url`, `last_edited_time`, `in_trash`, `properties` (`title[].plain_text`, `status.name`, `select.name`, `date.start`).
- Rate limits ~3 req/s per connection, 429 with integer `Retry-After`; errors `unauthorized` 401, `restricted_resource` 403, `object_not_found` 404, `rate_limited` 429, 5xx — <https://developers.notion.com/reference/request-limits>, <https://developers.notion.com/reference/status-codes>.

## NOT verified
- **No real Notion call was made.** Everything is tested against a fake `fetch` built from the docs. Real response details (e.g. exact shape under `2025-09-03`, the `page_size` maximum of 100 — not stated in the pages read, whether `date.start` always matches the shapes assumed) are unconfirmed until the first real run.
- Rendering at 375 px and in a real browser was not checked visually; the layout reuses existing list/chip classes and wraps (`flex-wrap`).
- The `workNotion` override via the real settings table (the tests use the fake Supabase).
- The Cloudflare secret/redeploy flow and `npm run build:cf` effects in production.
