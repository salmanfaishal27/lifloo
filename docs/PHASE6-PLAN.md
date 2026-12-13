# PHASE 6 — Cross-module integration and product improvements: implementation plan

Status: **PLAN ONLY.** No feature code, no migration applied, nothing pushed to `main`. Written 2026-12-13 against `develop` @ `9a75e6d`.
Method: every "exists / missing" claim below was checked in the code (file named next to it). Anything that lives only in production data (4,406 transactions, ~1,580 Uncategorized, the Rp 10,000 BCA adjustment) is **not visible in the repo** and is marked *unverified*.

Hard rules carried over: no secrets; no destructive SQL; new migrations only, idempotent, tested in PGlite, rollback prepared, impact reported to the owner BEFORE anything touches production (owner applies SQL in the Supabase SQL Editor); no `service_role` in the browser; no feature claimed that is not built and tested; UI in English; keep requests small (Worker Error 1102; snapshot window = 150 days, `lib/domain/history.ts`).

---

## 1. Current state per candidate feature

| # | Feature | What exists (verified) | What is missing | Migration? |
|---|---|---|---|---|
| A | **Net worth (over time)** | `totalBalance()` = sum of active accounts (`lib/domain/finance.ts`), shown as "Total balance" in Finance › Summary and Overview. Accounts can be type Savings/Investment. `assets` (estimated value) are summed on the Assets page only (`components/features/phase2/assets-view.tsx`). Snapshot carries 150 days of transactions with rebased opening balances (`rebaseAccounts`), so month-end balances for the last ~5 months are computable client-side. | No net-worth number (accounts + assets − debts), no history/trend, no chart. Assets have **one** current value, no value history. Debts have no repository, so they cannot be subtracted yet. | **No** for "now" + ~5-month trend (accounts only). Optional later for longer history (§3.4). |
| B | **Account reconciliation** vs bank balance | Balance is computed, never stored (`accountBalance`; DB view `v_account_balances` feeds the rebased opening balance). Transactions can be created/edited through `POST/PATCH /api/v1/transactions`. | No reconciliation helper, UI, or "last reconciled" record. No dedicated adjustment category. The existing **Rp 10,000 BCA adjustment tx is not in the repo or docs** (grep: nothing) — it is production data (*unverified*). | **No** (adjustment = normal transaction; "last reconciled" in `app_settings` JSON, which needs only a code whitelist change in `lib/adapters/supabase/settings.ts` `SETTINGS_KEYS`). |
| C | **Recurring transactions / auto-bills** | Recurring **bills**: `pay_bill` creates the expense and the next period's bill; `unpay_bill`; `v_bill_reminders`; header reminders (`lib/domain/tasks.ts` `deriveReminders`, `components/shell/header.tsx`). Recurring **tasks** (`complete_task`). | No recurring *transactions* (e.g. salary income, fixed transfers). No generator. Bills still need a manual "Pay" click; there is deliberately no cron/scheduler (Phase 3A decision 4). | **Yes** for true recurring rules (§3.3). Not needed for recurring *expenses* (use bills). |
| D | **Weekly / monthly review** | `components/features/insights/insights-view.tsx`: period summaries (income, expense, net, tasks, habits, goals) for presets/custom range; Financial Health (rules, no AI). Journal persists to Supabase (`journal_entries`). | No review flow (a fixed Mon–Sun / calendar-month wrap-up with "what happened + what next"), no saved reflection, no comparison with previous period in one screen. Task data limits: done tasks only for 60 days (`TASK_DONE_WINDOW_DAYS`), transactions 150 days. | **No** (derive from loaded data; save the owner's reflection as a journal entry tagged `review`). |
| E | **Debts + savings goals UI** | DB: tables `debts`, `savings_goals`, views `v_debt_progress` / `v_savings_progress`, constraints `tx_debt_only_expense`, `tx_savings_only_transfer_in`, trigger `tx_links_validate`, `record_transfer(..., p_savings_goal_id)` — all in migrations 2/4/10 and tested in PGlite. Both tables are in the backup list (`lib/jobs/tables.ts`). Finance › Summary has a "Savings & debt" widget but it only shows the first Active **Goal** linked to an account (`finance-view.tsx`). | **No domain types, repository, adapter, API route, or UI for `debts` / `savings_goals`.** `txShape` in `lib/api/router.ts` has no `debtId`/`savingsGoalId`. Two known schema gaps (PHASE3-SCHEMA §6): `owed_to_me` debts cannot record repayment; withdrawing from savings does not reduce `saved`. Concept overlap: `Goal.linkedAccountId` (value goal tied to an account) vs `savings_goals.account_id`; installments also exist as **bills** (seed: "Phone installment 7/12"). | **No** for `owed_by_me` debts + savings deposits. Yes (later) to close the two gaps. |
| F | **Agenda persistence** | Table `agenda_items` (date, time nullable, title, done) + RLS/grants (migration 5 list) + in backup. Domain `AgendaItem`; Overview widgets already read `data.agenda`. | `AgendaRepository` is **read-only** (`list`), the Supabase mode returns `[]` and rejects writes (`lib/adapters/not-connected.ts`); no API route, no create/edit UI; Activities › Calendar tab is `disabled` ("Should"). Overview says "Agenda is not saved to the database yet". | **No.** |
| G | **Categorize ~1,580 "Uncategorized" expenses** | `Uncategorized` is the fallback category of phone capture (`docs/CAPTURE-HP.md`). Single-tx category change works (`PATCH /transactions/:id`, trigger `tx_validate` re-checks kind/archived). `GET /transactions?category=...&limit=500&cursor=` pages by category (verified in `lib/adapters/supabase/finance.ts`), already used by Export. Categories carry essential/fixed/debt flags used by Financial Health. | No rules engine, no preview, no bulk update (only 1 tx per PATCH → 1,580 requests). The count (~1,580 ≈ 36% of 4,406) comes from the owner; *unverified here*. | **Optional, small additive** (one bulk RPC, §3.1). A no-migration fallback exists (chunked PATCH) but is slow and non-atomic. |
| H | **Cross-links** | **goal ↔ task: exists** (`tasks.goal_id` composite FK; goal card lists linked tasks; task dialog picks a real goal; deleting a goal unlinks tasks — `goals-view.tsx`). **finance → reminders: bills exist** (overdue/today/soon in header and Commitments). | **goal ↔ habit: none** (no column, no UI; legacy `goal_task_links` is unused by design). finance → task (e.g. "budget exceeded → create task", "pay bill → task") not built. Goals↔savings goal: see E. | Goal↔habit: **small additive** (`habits.goal_id`). Others: no. |

Platform facts that constrain everything: the Worker fails with Error 1102 on heavy requests (`docs/PERF-REPORT.md`); not proven fixed on real Cloudflare for every route. Today the transaction window is 150 days, tasks active ≤500 + done 60 days, inbox 14 days.

---

## 2. Prioritized shortlist

Scale: value for a personal-finance owner · risk · effort (S ≈ ½–1 day, M ≈ 2–3 days, L ≈ 4+ days, my estimates).

| Rank | Feature | Value | Risk | Effort | DB change |
|---|---|---|---|---|---|
| 1 | G. Categorize Uncategorized (rules, preview, bulk apply) | **High**: ~36% of spend is invisible to budgets and Financial Health flags (essential/fixed/debt) | Low–Med (mass edit of real data → needs preview, guard, undo) | M | optional 1 function |
| 2 | B. Account reconciliation | **High**: trust in balances; closes the Rp 10,000 BCA question properly | Low | S–M | none |
| 3 | A. Net worth + 5-month trend | Med–High; cheap | Low (assets have no history; say so) | S | none |
| 4 | E. Debts + savings UI | Med–High, but needs full vertical slice and an overlap decision | Med (overlap with bills/goals; 2 schema gaps) | M–L | none for core |
| 5 | D. Weekly/monthly review | Med | Low | M | none |
| 6 | F. Agenda persistence | Low–Med for finance, but it is the last "not connected" planner piece | Low | S–M | none |
| 7 | C. Recurring transactions | Med; mainly salary/fixed transfers | **Med–High** (software creating money records) | M–L | new table + RPC |
| 8 | H. goal↔habit link; finance→task | Low | Low | S each | small |

### Recommended first batch (3 features)

1. **B + A together as "Accounts: reconcile and net worth"** counted as two items: reconciliation dialog per account and a Net worth card with trend. **No migration.** They share the same balance maths and make the numbers trustworthy before anything else is built on them.
2. **G. Uncategorized cleanup** with **one small additive migration** (a bulk-recategorize function, no new tables). Highest data-quality payoff. The owner can apply the SQL while B/A are being built; until then the UI uses a clearly labelled slow fallback or stays disabled (same resilience pattern as Phase 3B: if the function is missing, say so honestly).

Why this batch: all three act on data that is already live in production, none adds a new table, two need no SQL at all, and fixing categories + balances first makes Financial Health, budgets, review and net worth correct for everything that follows. E (debts/savings) is the next batch because it is a full vertical slice and needs an owner decision on overlap (Q4). C (recurring) last because it automates money records.

Batch 2 suggestion: E, D, F (all no-migration). Batch 3: C, H.

---

## 3. Migration-needing items (drafts only; nothing applied)

Conventions for all drafts: file name next in sequence after `20261215000000_activities_agenda.sql` (e.g. `20261216000000_*.sql`); `create ... if not exists` / `create or replace`; no `DROP`/`TRUNCATE`/`DELETE` on existing objects; `security invoker`, `set search_path = ''`; `revoke execute ... from public, anon`, `grant ... to authenticated`; new tables: `owner_id uuid not null default auth.uid()`, RLS on, owner-only select/insert/update, **no DELETE grant** (archive via `archived_at`), `set_updated_at` and `forbid_owner_change` triggers, composite FKs `(col, owner_id)` to parents where a parent exists. Migration 5's hard-coded table list does not cover new tables: each migration enables RLS/grants for its own tables (as migration 13 did). Add new tables to `lib/jobs/tables.ts` (backup/restore + test) and to the export datasets.

### 3.1 G — `recategorize_transactions` (recommended, first batch)

- **Objects:** one function, **no table, no column**.
  `public.recategorize_transactions(p_from_category uuid, p_to_category uuid, p_ids uuid[]) returns int`
- **Behaviour:** `security invoker` (RLS = owner only). Rejects `cardinality(p_ids) > 200` (error `22023`). `UPDATE transactions SET category_id = p_to_category WHERE id = any(p_ids) AND category_id = p_from_category AND type in ('income','expense') AND archived_at IS NULL`. The existing `tx_validate` trigger still enforces same owner, kind match and non-archived target. Returns rows changed. **Naturally idempotent:** a replay changes 0 rows because the `category_id = p_from_category` guard no longer matches. Only rows currently in the source category can move, so a wrong id list cannot touch correctly categorized data.
- **Undo:** call the same function with from/to swapped and the same id list (the client keeps the list of the run; also offered as a downloadable `.csv` of ids before applying).
- **RLS:** none new (existing `transactions` policies apply); grant execute to `authenticated` only; verify `anon` has no EXECUTE (same check as Phase 3A risk 9).
- **Rollback:** `drop function if exists public.recategorize_transactions(uuid, uuid, uuid[]);` — zero data impact (it creates no objects other than itself). Data already moved is restored with the undo call or by editing categories.
- **Risks:** mass edit of real data (mitigated by preview, the from-category guard, 200-id batches, undo list); an `updated_at` bump on ~1,580 rows (harmless); rules wrong → fix by undo.
- **1102 impact:** each call touches ≤200 rows in one PostgREST RPC request — small. Reading the Uncategorized set uses the existing paged `GET /transactions?category=Uncategorized&limit=500` (≈4 requests, sequential, 300 ms apart like Export). Rules live in `app_settings` key `categoryRules` (small JSON, validated by the API; whitelist change in `SETTINGS_KEYS`). **No change to the snapshot size.**
- **No-migration fallback:** chunked `PATCH /transactions/:id` (1 request each). Works, but ~1,580 sequential requests, not atomic, slow. Acceptable only as a degraded mode.

### 3.2 E — closing the two debt/savings gaps (NOT in first batch; core E needs no SQL)

Draft only, to be decided later (Q4 in §4): relax `tx_debt_only_expense` so `owed_to_me` repayments can be income; extend `v_savings_progress` to subtract outbound transfers from the savings account (view change = `DROP VIEW` then create, per AUDIT INFO-005 — a migration touching an existing view needs extra care and a PGlite regression test). Rollback: restore the previous constraint/view text from migration 10. Risk: changes existing objects, unlike everything else in this plan. Data volume tiny; no 1102 impact.

### 3.3 C — recurring transactions (batch 3)

- **Table** `recurring_rules`: `id`, `owner_id`, `name` (1–120), `kind` (`income`|`expense`), `amount` (>0, bigint), `account_id` + `category_id` (composite owner-safe FKs), `note` (≤500), `frequency` (`weekly`|`monthly`|`yearly`), `day_of_month`/`weekday` (checked), `start_date`, `end_date` (nullable), `next_run date not null`, `paused boolean`, timestamps, `archived_at`. Index `(owner_id, next_run) where archived_at is null and not paused`.
- **RPC** `post_recurring(p_rule_id uuid, p_run_date date) returns jsonb`: advisory lock per rule; creates the transaction with a **derived deterministic id** `md5('lifloo:rec:'||rule||run_date)::uuid` and `ON CONFLICT (id) DO NOTHING` (same trick as `pay_bill`), then advances `next_run` (monthly clamps to end of month like `bill_next_due`). Missed runs are **not** back-filled silently: UI lists "due" runs and the owner confirms (no cron, consistent with Phase 3A decision). Transfers and `bill`-like expenses are out of scope (use bills).
- **RLS/rollback:** as conventions; rollback = drop function, drop table, only safe while empty (check count first, like Phase 3A §8). Created transactions are ordinary rows and stay.
- **Risks:** duplicate/phantom money if the id derivation or date logic is wrong (needs the heaviest PGlite tests: double-click, replay, month-end, leap day, paused, end_date); overlap with bills (rule: expenses → bills; rules → income/fixed transfers); timezone (use `jakarta_today`).
- **1102 impact:** rules list is a handful of rows; "due" list computed from rules, a few KB in the snapshot. One RPC per confirmation.

### 3.4 A (optional, later) — longer net-worth history

Only if the owner wants more than ~5 months: a **read-only view** `v_account_month_end` (per account, per month: running balance via window function over `transactions`, `security_invoker`), queried through a small endpoint returning ≤ (accounts × 24) rows. No table, rollback = `drop view`. Alternative, **not recommended**: a `net_worth_snapshots` table written monthly — gives asset-value history but needs a writer and can go stale. Perf: the aggregation runs in the DB over ~4.4k rows; the response is tiny.

### 3.5 H — goal↔habit link (batch 3)

`alter table habits add column if not exists goal_id uuid` with an owner-safe composite FK to `goals` (needs `unique (id, owner_id)` on `goals`; **to verify** whether it exists before writing the migration). Nullable, additive; rollback = drop the column (only if unused). No 1102 impact.

---

## 4. Open questions for the owner (max 5, each with a recommended default)

1. **How should a reconciliation difference be recorded?** (a) a normal adjustment transaction dated today in a dedicated category "Balance adjustment", or (b) edit the account's opening balance. *Default: (a)*. It keeps history auditable; downside: the adjustment counts in income/expense (a Rp 10,000 difference is negligible, a large one would distort Financial Health, so the dialog warns above a threshold). The existing Rp 10,000 BCA adjustment is left untouched.
2. **What counts as net worth?** *Default:* headline = all active accounts (including Savings/Investment) ; Assets' estimated value shown as a separate, optional line (toggle), because it is a single hand-entered number with no history; debts subtracted only once the Debts feature exists.
3. **Auto-categorization rules:** *Default:* rules are simple, case-insensitive "note contains" (optionally + expense kind + amount range, first match wins; no regex), apply **only** to transactions currently Uncategorized, always after a preview with counts and samples and an explicit confirm; never applied silently at capture time.
4. **Installments and loans: bills or debts?** The phone installment is a bill today. *Default:* keep fixed installments as bills; use Debts only for loans with a principal that you owe (`owed_by_me`); no `owed_to_me` and no savings withdrawals until you ask (those need the §3.2 migration). Also confirm that `savings_goals` coexists with Goals linked to an account (default: yes, no merge now).
5. **Recurring transactions:** *Default:* suggest-and-confirm (a "due" list you approve), never fully automatic; start with income (salary) and fixed transfers, expenses keep using bills.

---

## 5. Test strategy and what cannot be verified

**Per feature (same gates as previous phases: `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, plus `npm run test:db` for any SQL):**

- *Domain (pure, Vitest):* reconciliation maths (difference sign, as-of-date within the window, future-dated tx, archived accounts, transfers); month-end balance series equals `accountBalance` for every month end (property test like the existing window-vs-full test); net worth with/without assets; rule matcher (first match, case, kind/amount filters, transfers excluded, only Uncategorized, empty/huge note); review period boundaries (Mon–Sun, month ends, Jakarta date).
- *Adapters/API:* contract tests across memory, fake-Supabase and HTTP adapters (`lib/repositories/*.contract.test.ts` pattern); API tests for 401, strict validation, `no-store`, batch size caps, idempotent replay.
- *Migrations (PGlite, `npm run test:db`):* applies twice with no change to old objects; owner isolation with a second user; `anon` has no EXECUTE and no table privileges; function guards (wrong from-category moves 0 rows; >200 ids rejected; kind mismatch rejected; replay = 0); rollback script restores the previous catalog; data hash of existing tables unchanged.
- *Resilience:* "function/table missing" path shows an honest message and never claims success (as in Phase 3B). Backup tables list + export datasets extended for any new table, with tests.
- *Perf:* extend `lib/perf/snapshot-perf.test.ts` so the snapshot stays < 150 KB after additions (debts/savings/agenda/rules are tiny, but assert it).
- *UI:* component-level checks where the repo already has them; otherwise manual smoke tests documented per feature (like `docs/SMOKE-TEST-*.md`).

**Cannot be verified from this checkout (be explicit in each phase report):**
- Production figures: 4,406 transactions, ~1,580 Uncategorized, the Rp 10,000 BCA adjustment, actual account balances. Before G, the owner (or a read-only API call) should confirm the count; a read-only check is `select count(*) from public.transactions t join public.categories c on c.id = t.category_id where c.name = 'Uncategorized' and t.archived_at is null;` (SELECT only).
- Behaviour against real PostgREST/Supabase (RPC argument arrays, RLS with real JWT claims, default ACLs) and the real Cloudflare Worker (CPU/memory, Error 1102 under the new requests). PGlite + fake client do not prove these.
- Visual quality in a real browser, mobile layout, and opening exports in Excel (still unverified from Phase 5).
- Concurrency of new advisory locks across real connections.
- Whether `goals` has `unique (id, owner_id)` for the habit FK (§3.5) and whether category names may repeat across income/expense in the adapter's name-keyed lookups (relevant if a "Balance adjustment" category is needed for both kinds): to verify when implementing B; fallback is two distinct names.
- Effort figures are my estimates, not measured.

## 6. Deploy order for each migration-bearing item (unchanged policy)
1. Owner approves this plan and the impact report for the specific migration. 2. Migration merged to `develop` only (never applied by us). 3. Owner pastes the SQL in the Supabase SQL Editor (idempotent, safe to repeat) and runs the post-checks (anon cannot execute, owner can). 4. Only then the dependent code is deployed. Code deployed earlier must degrade gracefully (feature disabled with an honest message).
