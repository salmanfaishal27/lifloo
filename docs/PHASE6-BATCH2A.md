# PHASE 6 — Batch 2A: Debts and Savings (UI + API + adapters)

Status: **coded and tested with unit tests, adapter contract tests (memory / fake Supabase / HTTP→API→fake Supabase) and the existing PGlite suite. NOT tested in a real browser, against real Supabase, on Cloudflare, or with production data.** Decisions are the recommended defaults of `docs/PHASE6-PLAN.md` (installments stay as bills; debts = loans the owner owes only; savings without withdrawals).

**No migration.** The tables `debts`, `savings_goals`, the views `v_debt_progress` / `v_savings_progress`, the constraints (`tx_debt_only_expense`, `tx_savings_only_transfer_in`), the trigger `tx_links_validate` and `record_transfer(..., p_savings_goal_id)` already exist (migrations 2, 4, 10, 13). Deploy order: **merge to main is enough**.

## 1. What was built

### Domain (`lib/domain/debts.ts`)
- Types `Debt`, `DebtWithProgress` (adds `paid`), `SavingsGoal`, `SavingsWithProgress` (adds `saved`).
- `debtProgress` (paid, remaining ≥ 0, overpaid, pct 0–100 rounded down, cleared), `outstandingDebt`, `totalOutstandingDebt`, `paymentsLeft`, `savingsProgress`.
- `Transaction` gains optional `debtId` (expense) and `savingsGoalId` (transfer).
- `computeNetWorth` gains `debts`: `debtsTotal`, `debtCount`, `netWorth` (accounts − debts), `netWorthWithAssets`. `accountsTotal` and the trend are unchanged (accounts only).

### Debts
- Fields (existing columns): name, original amount (`principal`), monthly payment (`installment_amount`), number of installments, due day, start date, status (`paid_off` ⇒ "settled"). Only `direction = 'owed_by_me'` rows are read or written.
- Create / edit / archive (soft, `archived_at`). Archived debts disappear from the list and from net worth; their payments stay as normal expenses.
- **Remaining balance** = amount owed − payments; the payment total comes from the DB view `v_debt_progress` (not recomputed from the windowed snapshot); the display rules (no negative, overpayment, percent) are in the domain. Overpayment shows a warning and remaining 0.
- **Payment** = a normal expense with `debt_id` (button "Record payment": account, category, date, amount; default amount = monthly payment; idempotent `opId`). The adapter checks the debt exists and is not archived and that the transaction is an expense.
- **Link existing expenses** (for the historical Rp 1.7M series): Debts › *Link existing* → filter by category/dates → *Find expenses* (only unlinked expenses, newest first, up to 500) → tick rows (or "select first 200") → *Review and link* shows the count and total in a confirm dialog → `POST /debts/:id/link {ids}`. Max **200 ids per call** (API validator + adapter + UI). Only the `debt_id` column is written, and only on active expenses that are unlinked (`type=expense`, `debt_id is null`, `archived_at is null`; RLS limits it to the owner). Ids that do not qualify are **skipped and counted** (`{linked, skipped}`), never errors that leak existence. No automatic/mass link; each batch needs the confirm. **Unlink** per payment (confirm; the expense is kept).
- Payments list per debt (`GET /debts/:id/payments`).

### Savings goals
- Fields: name, target amount, target date (optional), linked account (optional).
- Create / edit / archive. Progress = saved ÷ target (`v_savings_progress`), "reached" and "over target" handled.
- **Contribution** = a **transfer** into the goal's linked account (K2 of migration 13): `record_transfer(..., p_savings_goal_id)`; only the "in" leg carries `savings_goal_id`. The UI only offers source accounts ≠ the goal's account, and the adapter checks the destination equals the goal's account (the DB trigger enforces it again). A goal without an account cannot take contributions (button disabled with the reason).
- **No withdrawals**: stated in the tab. Money taken out of the savings account is not subtracted from the goal. To undo a contribution, cancel the transfer in Transactions (both legs are archived, the view drops it).

### UI
- Finance tabs **Debts** and **Savings** (separate; each with honest empty states and error banner if the module failed to load), dialogs via the existing `DialogProvider`/form components. Buttons use the same `.btn.sm` / `.ibtn` classes as Finance (same 36px+ targets); rows wrap (`flex-wrap`) so there is no horizontal overflow.
- Net worth card: when debts exist the headline is **"Net worth after debts"** (accounts − debts) with two lines (accounts total, "Debts still owed (n)") and the note that the trend is accounts-only (no debt history). No debts ⇒ same as before, with a hint to add one.
- Summary "Savings & debt" widget shows the first savings goal, total debt still owed and links to both tabs.

### API / adapters
- Routes in `lib/api/debts.ts`: `GET/POST /debts`, `PATCH/DELETE /debts/:id`, `GET /debts/candidates`, `GET /debts/:id/payments`, `POST /debts/:id/link`, `POST /debts/:id/unlink`, `GET/POST /savings`, `PATCH/DELETE /savings/:id`, `GET /savings/:id/contributions`. `POST /transactions` accepts optional `debtId` (expense only) and `savingsGoalId` (transfer only).
- Repositories `debts` and `savings` on `FinanceRepositories`: memory (`lib/adapters/memory/debts.ts`), Supabase (`lib/adapters/supabase/debts.ts`, uses the per-request client, never `service_role`, never sends `owner_id`), HTTP.
- **Snapshot:** debts and savings are small tables read by `loadSnapshot` through their own `list()` (SSR: Supabase adapter; client refresh: `GET /debts`, `GET /savings`). They are **not** added to `/finance/snapshot`, so that payload (Error 1102 risk) does not grow. If either list fails, the app still loads: `modules.debts = false`, lists are empty and the tabs/net worth card say so (net worth then does NOT subtract debts and says so).
- Backup: `debts` and `savings_goals` were already in `lib/jobs/tables.ts` (verified, FK order debts → savings_goals → transactions and FKs `transactions.debt_id`/`savings_goal_id` listed). No change needed.

## 2. What is NOT built / limits
- No "owed to me" debts, no interest or amortization schedule, no automatic payment reminders (bills remain the place for installments and reminders).
- Archived debts/goals cannot be restored in the UI (data is kept; restoring needs SQL).
- Optional fields can be cleared in the edit dialog (empty ⇒ 0 in the API ⇒ NULL); the status "paid off" is a manual flag.
- No savings withdrawals. A goal's saved amount counts only contributions made through the goal, not the account's total balance.
- Candidate search lists at most 500 unlinked expenses per search; link at most 200 per confirm.
- The net worth trend does not subtract debts (no debt balance history).
- No component-level (jsdom) UI tests exist in this repo; the UI logic is thin and the money rules are unit-tested in the domain and through the contract tests.
- Not tested: real browser (layout at 375px was designed with wrapping rows, not visually verified), real Supabase/PostgREST/RLS with a JWT, Cloudflare Worker, production data. The fake Supabase client mimics the DB constraints used here; the real SQL behaviour is covered by the pre-existing PGlite tests (migrations 2/4/10/13).

## 3. Decisions the owner should confirm
1. **Net worth headline** becomes accounts − debts when at least one debt with a remaining balance exists (estimated assets stay a separate line, also shown after debts).
2. A debt **marked paid off** counts as 0 owed even if payments do not add up.
3. **Archived** debts/goals are hidden and not counted; no restore in the UI.
4. Linking skips (counts) expenses that are already linked to another debt; they must be unlinked first.
5. Contribution = transfer from another account into the goal's linked account (never income/expense).

## 4. Rollback
No schema change. Revert the merge; `debt_id` / `savings_goal_id` values already written are plain nullable columns and stay valid (the existing constraints keep them consistent).

## 5. Smoke test after deploy (owner, real data)
1. Finance › Debts › Add debt "PT Sinar Digital Terdepan", amount owed (Rp 1.7M × months), monthly 1,700,000, due day.
2. *Link existing* → category "Debt & Installments" → Find → "Select first 200" → check the total → confirm. Expect the progress bar and remaining to change and the Payments list to show the series. Nothing in Transactions/account balances changes.
3. Summary › Net worth shows "Net worth after debts" with the debt line.
4. Savings › Add goal with a Savings account → Add contribution → the transfer appears in Transactions, goal progress rises; cancel that transfer → progress drops.
