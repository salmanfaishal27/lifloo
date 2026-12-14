# Notion export of work tasks (one-way: LIFLOO → Notion)

LIFLOO tasks are saved to **a Notion database you own for this purpose**. LIFLOO never reads your office Notion or any other Notion data: the only Notion data it ever reads is the schema of the configured database and the pages it created itself (to avoid duplicates and to verify ownership before archiving).

## What is sent, what is not
| Sent (per task) | Where in Notion |
|---|---|
| Title | `Name` (title) |
| Status (Not started / In progress / Done) | `Status` (mapped to the database's real option names) |
| Due date (cleared if empty) | `Due` (date) |
| Priority (only if an option with the same name exists) | `Priority` (select, optional) |
| Task id | `LIFLOO ID` (text, required) |
| Description (one paragraph, cut at ~1,900 chars) and subtasks (checklist) | page body, **written only when the page is first created** |

Not sent: notes, goals, recurrence, inbox, finance, habits, anything else. Later edits to the description or subtasks are **not** pushed (safe replacement of page blocks would need deleting blocks, which could destroy text you wrote in Notion; skipped on purpose). Changing status, title, due or priority updates the properties.

Not stored by this feature beyond the existing task data: Notion content is never read into LIFLOO. Backups/exports contain the existing task data plus one small mapping record (`notionMap`: task id → Notion page id, sync time, hash; ≤500 entries). The AI assistant never sees Notion data.

## Which tasks are sent
- Tasks whose **area** is `Work` (case-insensitive) are sent **automatically** when you create, edit, complete or delete them. The area list can be changed (`workNotion.areas`, below).
- Any other task: press **Send to Notion** on it. From then on it is kept in sync like a Work task.
- The Activities page shows this rule, a connection badge, **Sync now**, and per task: *Synced / Changed, not synced / Failed (retry) / Not synced*.
- Auto-sync is best effort: if Notion is down or misconfigured, your task is still saved; it is marked not synced and you can press Sync/Retry.
- **Deleting** a task archives (moves to Notion's trash) its page **only if** LIFLOO re-reads the page and confirms it is in the configured database and its `LIFLOO ID` equals the task id; otherwise the page is left alone. Notion keeps trashed pages, so you can restore them from Notion.
- Recurring tasks: completing one creates the next task; it is synced like any other.

## Owner steps (about 5 minutes)
1. In Notion create a database (full page) with **exactly these properties**:

| Property | Type | Required |
|---|---|---|
| Name | Title (the default) | yes |
| Status | Status (or Select) | yes |
| Due | Date | yes |
| Priority | Select (options High / Medium / Low) | optional |
| LIFLOO ID | Text | yes |

   Copy/paste: `Name · Status · Due · Priority · LIFLOO ID`. Status needs at least a "not started"-like, an "in progress"-like and a "done"-like option (Notion's default Status property has To-do / In progress / Complete). Names are detected automatically; see Overrides.
2. <https://www.notion.so/profile/integrations> → **New integration** (Internal). Capabilities: **Read content, Insert content, Update content** (nothing else needed: no comments, no user info).
3. Open the database → **•••** → **Connections** → add the integration. Share **only this database**.
4. Copy the integration secret and the database ID (the 32 hex characters in the database URL before `?v=`).
5. Cloudflare → Workers & Pages → `lifloo` → Settings → Variables and Secrets → add two **Secret**-type entries `NOTION_API_KEY` and `NOTION_DATABASE_ID` (Secret, not plaintext: `deploy.yml` deletes plaintext dashboard variables, and the repo is public). Redeploy once if the Activities page still says "not configured". Secrets survive later deploys.

**Trade-off, stated plainly:** the token can read, create and edit pages in that one shared database (Notion's capabilities are not per-property). LIFLOO's code only writes the five properties above (plus the page body at creation, and `in_trash` for verified own pages), and has no code path that deletes permanently or touches other databases; the key lives only as a Cloudflare Secret and is sent only to `api.notion.com`. Because the database is dedicated, nothing else is exposed. Do not share anything else with this integration.

### Overrides (optional; no migration)
Stored in `app_settings.workNotion`, validated; set it while signed in, e.g. from the browser console:
```js
fetch("/api/v1/settings",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({workNotion:{areas:["Work","Office"],statusMap:{todo:"Backlog",doing:"Working",done:"Finished"},dueProp:"Deadline"}})}).then(r=>r.json()).then(console.log)
```
Keys: `areas` (≤10), `statusMap` (`todo|doing|done` → option name that must exist), `statusProp`, `dueProp`, `priorityProp`, `idProp`. There is no settings screen yet.

Status mapping: Notion *status* property → its groups decide (group "Complete" → Done, "In progress" → In progress, "To-do" → Not started); *select* → names (done/selesai/complete/finished; progress/doing/sedang/berjalan; not started/to do/backlog/belum). Options that look cancelled (cancel/batal/dropped) are never chosen automatically. LIFLOO has no "Cancelled" status.

## API
`GET /api/v1/work/notion/status` → `{ configured, schemaOk, missingProps[], lastSyncAt, areas, detected, tasks: { id: synced|stale|failed|pending } }` (schemaOk `null` + `problem` if Notion is unreachable; never calls Notion when not configured). `POST /api/v1/work/notion/sync` `{ taskIds?: uuid[≤50] }` → `{ results: [{ taskId, status: created|updated|unchanged|failed, message? }], remaining }`; without ids it syncs eligible/mapped tasks (max 50 per call). Both need the owner session; POST needs same origin; responses are no-store. Missing secrets → 503 "Notion is not configured".

## Limits and behavior
- ≤50 tasks per sync call and ≤40 Notion requests per run (Workers free plan allows 50 subrequests per request); remaining tasks say "Too many items for one run" → press Sync again. Requests are paced at ~3/s, 10 s timeout, one retry on 429 (Retry-After, capped 3 s) and 5xx/network. Auth/permission/not-found/rate-limit errors stop the run instead of repeating.
- The database schema is cached ~60 s in the Worker isolate's memory (not persistent).
- Unchanged tasks are skipped using a hash of the mirrored properties (no Notion call). A lost mapping is rebuilt by querying `LIFLOO ID` (no duplicates).
- Logs contain only operation, HTTP status, duration; never titles, bodies or the key.
- The "page is in the configured database" guard: pages are only ever updated if they were created by us or found by our `LIFLOO ID` query inside the configured data source; update responses are checked against the configured database id.
- Only the first data source of the database is used.

## Troubleshooting
| Message | Fix |
|---|---|
| Notion: not configured | Add both Secrets; redeploy once. |
| "NOTION_API_KEY does not look like a Notion token (length N)…" | The secret is not a full token (masked dots, spaces, line breaks or a truncated paste). Re-copy the token starting `ntn_` and paste it again as a Secret. No request was sent to Notion. The bar also shows the key length and whether it looks like a token (never its characters). |
| "NOTION_DATABASE_ID does not look like a Notion database id" | Use the 32-character id from the database URL (dashes optional). |
| "The request to Notion could not be sent…" | The key made the request fail before it left (invalid characters) or the network failed. Re-paste `NOTION_API_KEY`. |
| "Notion did not answer in time" | Timeout; try again. |
| "Notion is not reachable right now…" | Notion itself answered 409 or 5xx; try again later. |
| "…could not find the database or page…Connections" | Notion answers *not found* for databases not shared with the integration. |
| "…lacks permission…Read, Insert and Update" | Enable all three content capabilities on the integration. |
| "database is missing: …" | Add the listed property with the listed type. |
| "…has no option for…" | Add a done/in-progress/to-do option or set `statusMap`. |
| Failed (retry) on a task | Press Retry; the message says why. |

## Verified Notion API facts (official docs, read 2026-12-14)
- Header `Notion-Version` is required; I send **`2026-03-11`**, which is listed in the enums of Create page and Update page (those pages list `2026-03-11` and `2026-12-01`; `2025-09-03` is not listed there). Sources: <https://developers.notion.com/reference/versioning>, <https://developers.notion.com/reference/changes-by-version>, <https://developers.notion.com/reference/post-page>, <https://developers.notion.com/reference/patch-page>.
- Databases contain data sources since 2025-09-03: `GET /v1/databases/{id}` → `data_sources[]`; `GET /v1/data_sources/{id}` → property schema (`status.options/groups`, `select.options`); `POST /v1/data_sources/{id}/query` with `filter`, `page_size`. <https://developers.notion.com/reference/retrieve-a-database>, <https://developers.notion.com/reference/retrieve-a-data-source>, <https://developers.notion.com/reference/query-a-data-source>.
- Create: `POST /v1/pages` with `parent: { data_source_id }` (docs sample), `properties`, `children` (≤100 blocks); needs Insert content. Update: `PATCH /v1/pages/{id}` with `properties` or `in_trash`; needs Update content; "a page's parent cannot be changed". Read: Read content. 
- Write shapes (verbatim from page-property-values): `{"Name":{"title":[{"type":"text","text":{"content":"…"}}]}}`, `{"Summary":{"rich_text":[{"type":"text","text":{"content":"…"}}]}}`, `{"Due date":{"date":{"start":"2026-09-15"}}}`, clear `{"date":null}`, `{"Status":{"status":{"name":"In progress"}}}`, `{"Priority":{"select":{"name":"High"}}}`. A page write never creates a status option (a select write can; so LIFLOO only writes existing option names). <https://developers.notion.com/reference/page-property-values>
- Filter: `{"filter":{"property":"<name>","rich_text":{"equals":"<string>"}}}` (the `equals` operator is documented; the exact JSON is inferred). <https://developers.notion.com/reference/filter-data-source-entries>
- Blocks: `paragraph` and `to_do` (`rich_text`, `checked`). <https://developers.notion.com/reference/block>. Capabilities: <https://developers.notion.com/reference/capabilities>. Limits/errors: <https://developers.notion.com/reference/request-limits>, <https://developers.notion.com/reference/status-codes>.
- `archived` was removed in favor of `in_trash` in 2026-03-11 (changes-by-version), hence `in_trash: true` for trashing.

## NOT verified
- **No real Notion call has been made.** All tests use a fake `fetch` modeled on the docs. Unconfirmed against the live API: that `2026-03-11` accepts `parent.data_source_id` on create (docs sample uses `2026-12-01`), the parent object of a created/updated page containing `database_id` (the delete guard and update check depend on it; if it is absent, archiving is skipped and updates report "not in the configured database"), the `rich_text equals` filter JSON, the 2000-char text limit mapping, the `in_trash` write.
- 375 px rendering and the Activities UI in a real browser.
- Cloudflare secrets/redeploy flow, behavior against the Workers subrequest limit in production, and `workNotion` writes against the real `app_settings` table (tests use the fake Supabase).
