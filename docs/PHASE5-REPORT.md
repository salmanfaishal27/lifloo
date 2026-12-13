# PHASE 5: Data Export (Excel + CSV)

Status: coded and unit-tested. **Not yet verified in a real browser against production** (see "Not tested").

## What is built
Settings › Data › **Export data** (replaces the "coming later" text).

- **Scope picker:** All data / Finance only / Transactions by date range (from/to, either optional).
- **Format:** Excel workbook (`.xlsx`, one sheet per dataset plus a **Summary** sheet) or CSV (one file per dataset inside a `.zip`; a single `.csv` for the date-range scope).
- **Filenames:** `lifloo-export-YYYY-MM-DD.xlsx` (Jakarta date); suffixes `-finance`, `-transactions`, `-csv.zip`.
- **Datasets:** transactions (full history), accounts (true opening balance + current balance), categories, budgets, bills/commitments, tasks, subtasks, inbox, habits, habit check-ins, goals (+ milestones, + log), journal, assets, health. Summary sheet: generated-at (UTC), scope, first/last transaction date, counts per sheet, total income/expense, per-account opening/income/expense/transfers in/out/closing, and the modules **not** exported.
- **Honest gaps:** Agenda, Knowledge and Growth are not connected to the database, so they are not exported (named in Summary). If the Activities tables are not set up, Tasks/Subtasks/Inbox are skipped and the Summary says so.
- **Progress / errors:** step text and "page N, X transactions so far", a Cancel button, a clear error alert; no partial file is ever downloaded after a failure.
- **Privacy:** built entirely in the browser; the file is saved through a local Blob download. No upload, no token, no `service_role`, no new server endpoint, no DB migration.

## How it avoids Worker overload (Error 1102)
Transactions are fetched via the existing `GET /api/v1/transactions?limit=500&cursor=`, strictly one page at a time with 300 ms between pages. Other data uses the existing snapshot endpoints (`/finance/snapshot` default window, `/activities/snapshot`, `/life/snapshot`), each a separate small request. A failed page is retried twice (800 ms, 1600 ms backoff); input/auth errors are not retried. Safety stops: repeating cursor, 2000-page cap.

## Code
- `lib/export/csv.ts` RFC 4180 + BOM + formula guard (`= + - @ TAB CR` get a leading `'`; numbers are never altered).
- `lib/export/datasets.ts` pure row mapping + totals (account totals reconcile with `accountBalance`, using `trueOpeningBalance`, because the snapshot window corrects `openingBalance`).
- `lib/export/xlsx.ts`, `zip.ts` dependency-free xlsx writer (inline strings, numeric/boolean cells, bold frozen header, no compression). No new npm package was added; no `eval`, CSP-friendly.
- `lib/export/paginate.ts` sequential pagination with dedupe, retry, cancel. `collect.ts` gathers data by scope. `build.ts` assembles files.
- `components/features/settings/export-panel.tsx` UI; export code is loaded with dynamic `import()` and ships in a separate chunk (verified in `next build` output; the Settings page chunk is ~5.5 kB).

## Tests (Vitest, `lib/export/export.test.ts`, 25 tests)
CSV escaping and BOM; injection guard; CRC32 vs Node; xlsx structure (zip parsed back, CRC checked, numbers as numbers, XML escaping, control chars stripped); row mapping; totals reconcile with `accountBalance`; scopes; summary names unconnected modules; pagination (1203 rows over 3 pages, no duplicates, empty, overlap, throttle, retry then success, retry exhausted = clear error with no partial result, no retry for input errors, repeating cursor, page cap, cancel); collector request paths per scope.

## NOT done / not tested
- No real browser download was run; the `.xlsx` was **not opened in Excel, LibreOffice or Google Sheets** (only parsed by our own test reader). Open the first export and check that sheets, counts and amounts look right.
- No test with the real 4,406 transactions on production, and no large-file performance/memory test (4.4k rows is small; hundreds of thousands untested).
- Timing of a real full export (about 9 pages of transactions plus 3 snapshot calls) was not measured.
- Date cells are ISO **text** (not Excel dates), so they sort correctly but do not pick up date formatting.
- Health: sleep and water are stored without dates, so they are exported undated.
- Goal `current` for account-linked goals is the stored value, not the live balance.
- AI Finance is not built (deferred). Notion is untouched.

## It is a manual backup, not an automatic one
An export is a point-in-time copy that only exists if the owner clicks the button and keeps the file. It does not run on a schedule and does not protect against forgetting. The scheduled backup job (`lib/jobs/backup`) remains disabled.

## Restoring from an export (in principle)
There is **no import feature**. The files are meant for reading, spreadsheets and as a human-checkable record. To rebuild: create accounts first (use `opening_balance_idr`, the true opening balance), then categories, then transactions (`transactions` sheet, amounts in whole IDR, `kind` income/expense/transfer, `to_account` for transfers), then bills, budgets and the rest. Cells that start with `'` were text beginning with `= + - @`; strip the leading `'` when re-importing. IDs in the files are the original UUIDs, so a future importer could preserve them. The machine-oriented backup/restore tooling (`lib/jobs/backup`, `scripts/restore`) is the proper restore path, not this export.
