# PHASE 6 — Batch 1: reconcile, net worth, recategorize Uncategorized

Status: **coded and tested with unit tests + PGlite + fake Supabase client. NOT tested against real Supabase, a real browser, or production data.** The owner's decisions are the recommended defaults of `docs/PHASE6-PLAN.md` §4.

## 1. What was built

### 1.1 Account reconciliation (no migration)
- Finance › Accounts › **Reconcile** (active accounts only; archived accounts have no button and the domain function throws).
- The owner enters the real bank balance. The dialog shows the app balance and the difference live. If it is 0: "balances match", nothing is created.
- Otherwise a **separate confirm step** states: one transaction, its kind (income if bank > app, expense if bank < app), amount, account, date (today, Jakarta) and category. A warning is added above Rp 1,000,000 difference. Nothing is saved before this confirm; **Back** returns to the input.
- Idempotent: the confirm step creates an `opId` (UUID); a retry after a failure re-uses it (server replays the same row). Reviewing again with a different number creates a new key.
- Categories: **expense `Balance adjustment`**, **income `Balance adjustment (income)`**. Two names on purpose: category lookup and `PATCH/DELETE /categories/:name` are keyed by name only and the adapter refuses ambiguous names across kinds. The category is created (non-essential/fixed/debt = false) at confirm time if it does not exist.
- The existing Rp 10,000 BCA adjustment in production is not touched.
- Code: `lib/domain/reconcile.ts`, `useFinanceDialogs().reconcileDialog` in `components/features/finance/dialogs.tsx`.

### 1.2 Net worth card (no migration)
- Component `NetWorthCard` on **Finance › Summary** and as Overview widget **Net worth** (id `networth`; on by default; can be hidden in Layout). Overview layouts saved earlier in localStorage get the new widget appended (existing `mergeLayout` behaviour).
- Headline = sum of all **active** accounts (incl. Savings/Investment) = `totalBalance`. Archived accounts are excluded (so a transfer to an archived account lowers net worth, by design, same as the total balance).
- Trend: month-end balances for about the last 5 months + a "today" point, computed client-side from the 150-day windowed snapshot. Uses the **rebased** `openingBalance` (= balance before `windowStart`), never `trueOpeningBalance` (which would be wrong because older transactions are not loaded). Points before `windowStart − 1 day` are dropped and the card says the trend covers only the available months. Tests prove each windowed point equals the full-history figure.
- Assets: separate line "Estimated assets (current value only)" + "Accounts + estimated assets"; text says asset history is not available and the trend is accounts only. Shown only when assets exist.
- Debts: **omitted** (no Debts module yet); the card says nothing is subtracted.
- Empty states: no active accounts → "Add an account…"; fewer than 2 trend points → "Not enough history for a trend yet."
- Code: `lib/domain/networth.ts`, `components/features/finance/net-worth-card.tsx`.

### 1.3 Recategorize Uncategorized with rules
- Finance › **Clean-up** tab.
- Rules: "note contains `<text>`" (2–60 chars, case-insensitive substring, no regex) → category (+ optional subcategory), first matching rule wins, reorder/delete, max 30. **Stored in `app_settings` key `categoryRules`** (the same mechanism as `top3/links/focusRefs`; validated on write and on read; **no new table**). In `memory` (sample) mode they live only in memory.
- Flow: **Load and preview** (pages `GET /transactions?category=Uncategorized&kind=expense&limit=500`, sequential, 300 ms apart, progress text, clear failure) → preview (counts: in Uncategorized / matched / no match, per rule up to 5 sample rows) → **Review and apply** confirm dialog (count + per-rule breakdown) → apply in steps of **≤ 200 ids per call**, with "step x of y" progress. A failing step stops the run; the message says how many were moved before the failure. No automatic undo (edit a transaction to change its category again; see §4).
- Only rows currently in the **top-level Uncategorized expense category** are considered (not transfers, income, other categories, or subcategories of Uncategorized).
- API: `POST /api/v1/transactions/recategorize` `{category, subcategory?, ids[≤200]}` → `{moved}`; `transactions.recategorize()` on the repository (memory, Supabase, HTTP).
- **Degrades gracefully** if the function is missing (PostgREST `PGRST202` / Postgres `42883`): `NotConnectedError("Bulk recategorize is not set up in the database yet (migration 20261216000000 has not been applied). Nothing was changed.")` → API 501 `not_connected` → red banner in the tab; Apply is disabled until reload; no write happens. (Same pattern as Activities missing tables in `lib/adapters/supabase/db.ts`.)
- Code: `lib/domain/category-rules.ts`, `components/features/finance/cleanup-tab.tsx`, `lib/adapters/supabase/finance.ts`, `lib/api/router.ts`.

## 2. Migration impact report (for the owner BEFORE applying)

File: **`supabase/migrations/20261216000000_recategorize_transactions.sql`**

| Item | Value |
|---|---|
| Objects created | **one function** `public.recategorize_transactions(p_from_category uuid, p_to_category uuid, p_ids uuid[]) returns integer`. No table, column, view, trigger, policy. |
| Statement kinds | `create or replace function`, `revoke execute`, `grant execute`. No `DROP` / `DELETE` / `TRUNCATE` / `ALTER`. |
| Idempotent | Yes (`create or replace`); tests run it twice and the schema shape + a hash of all `transactions` rows is unchanged. |
| Security | `security invoker` (caller's RLS applies: only the owner's rows/categories), `set search_path = ''`. `execute` revoked from `public` and `anon`, granted to `authenticated` only (tested with `has_function_privilege`, and an `anon` call fails with 42501). |
| Guards | at most **200** ids (else error 22023); source category must be the caller's top-level expense category named "Uncategorized" (any other source → 22023, so the function cannot move rows out of other categories); target must exist for the caller (23503), be an active expense category (23514), and differ from the source. Only rows with `category_id = source`, `type = 'expense'`, `archived_at is null` and id in the list are updated; anything else is skipped silently. Existing trigger `tx_validate` still checks each updated row. |
| Atomic / idempotent | One `UPDATE` (all-or-nothing). A repeat call finds nothing left in Uncategorized for those ids and returns 0. |
| Data effect when called | `category_id` (and the `updated_at` trigger value) change only on rows moved by the owner's explicit confirm. Nothing changes by applying the migration itself. |
| Performance | ≤ 200 rows per call, indexed by primary key; one small RPC per step. No change to snapshot size (the rules JSON is tiny). |

### Tests (PGlite, `npm run test:db`, section "migrasi 14")
RLS isolation (another user can't move the owner's rows, can't use the owner's categories), 200 accepted / 201 rejected, rows in other categories/income/archived untouched, wrong source category rejected, income/archived/unknown target rejected, null args rejected, duplicate ids counted once, repeat call returns 0, subcategory target works, `anon` has no EXECUTE, function is `security invoker`, migration twice = no change, **rollback restores the previous catalog and data**, re-apply after rollback works.

### Rollback (single statement, no data impact)
```sql
drop function if exists public.recategorize_transactions(uuid, uuid, uuid[]);
```
Transactions that were already moved keep their new category (change them back by editing them). The app then shows the "not set up" banner and rejects the writes.

### Read-only checks for the owner (SELECT only)
Count of Uncategorized expenses (run before and after):
```sql
select count(*) as uncategorized_expenses
from public.transactions t
join public.categories c on c.id = t.category_id
where lower(c.name) = 'uncategorized' and c.kind = 'expense' and c.parent_id is null
  and t.type = 'expense' and t.archived_at is null;
```
Post-apply check that anon cannot run it and the owner role can:
```sql
select has_function_privilege('anon', 'public.recategorize_transactions(uuid,uuid,uuid[])', 'execute') as anon_can,
       has_function_privilege('authenticated', 'public.recategorize_transactions(uuid,uuid,uuid[])', 'execute') as authenticated_can;
-- expected: false, true
```

## 3. Deploy order
1. Owner reviews this report and the SQL.
2. **Owner applies `20261216000000_recategorize_transactions.sql` in the Supabase SQL Editor** and runs the checks above (optional but recommended). Not applied by us.
3. Merge/deploy the code. (If the code is deployed before the SQL, reconcile and net worth work; Clean-up shows the clear "not set up" message and writes nothing.)
4. First real use: run Clean-up with one narrow rule, check the count before/after, then widen.

## 4. Limits and honest caveats
- No automatic undo of a recategorize run (the plan's "swap from/to" undo is not possible because the function only moves rows **out of** Uncategorized, as required). Mitigation: preview + confirm + ≤ 200 per step; a wrong move is fixed by editing the transaction.
- Preview loads all Uncategorized expenses (about 1,580 → ~4 requests of 500, ~1.5 s of pauses). Each apply step is one small request. Not measured on the real Worker (Error 1102 not re-tested).
- Net worth trend is limited to about 5 months by the 150-day window; assets have no history; debts are not included (no module). A future-dated transaction is included in today's balance (same as `accountBalance`).
- The reconciliation adjustment is a normal transaction, so it counts in income/expense reports and Financial Health.
- Rules match on note text only (no amount/regex), and the note of phone-capture rows ends with "· HP".
- Category names `Balance adjustment` / `Balance adjustment (income)` must stay unique; if the owner already has a category with one of these names of the other kind, creation is refused with a clear error.
- Rules are shared across devices (account settings) but an owner can only hold 30.

## 5. Tests and what is NOT tested
Automated: Vitest (domain reconcile, net worth incl. windowed-vs-full equivalence, rules matcher/validation, repository contract for `recategorize` on memory / fake-Supabase / HTTP→API→fake, 501 mapping, missing-function path, `categoryRules` round trip) and PGlite DB tests (see above). Gates run: `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run test:db`, `npm run build`.

**Not tested:** a real browser (dialogs, the SVG chart, mobile layout, keyboard flow), real Supabase/PostgREST (RPC array arguments, real JWT/RLS, default ACLs), the real Cloudflare Worker (CPU/memory, Error 1102), production data (4,406 transactions, ~1,580 Uncategorized, account balances), the OpenNext build (`npm run build:cf` not run here). Fake client and PGlite do not prove these.
