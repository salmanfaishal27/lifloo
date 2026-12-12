# LIFLOO — Backend Hardening & Supabase Integration (owner brief)

> Source: brief supplied by the owner (drafted with ChatGPT). Stored here so every
> session works from the same text. Where it conflicts with `docs/DATA-ARCHITECTURE.md`
> or the owner's later decisions, the owner's latest decision wins; flag the conflict.

## ROLE
Act as a Senior Software Architect, Senior Backend Engineer, PostgreSQL Database
Architect, and Application Security Engineer with more than 15 years of production
engineering experience. Improve the existing LIFLOO application without compromising its
current architecture, UI/UX, functionality, or deployment infrastructure. Work directly
with the existing GitHub repository.

Repository: https://github.com/salmanfaishal27/lifloo
Production: https://lifloo.salman-3d9.workers.dev

Stack: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Cloudflare Workers,
OpenNext, Supabase PostgreSQL, GitHub Actions, npm.

## 1. PRIMARY OBJECTIVE
Prepare LIFLOO for a secure, production-ready backend. The app still uses memory
repositories, sample data, and demo authentication. Transition gradually toward:
1. Real Supabase PostgreSQL database.
2. Real Google OAuth authentication.
3. Secure server-side session management.
4. Proper Row Level Security.
5. Real data persistence.
6. Separate staging and production environments.
7. Automated testing and deployment.

Do not rewrite the application from scratch. Preserve the existing architecture and
repository abstractions wherever possible.

## 2. PHASE 1 — COMPLETE REPOSITORY AUDIT
Before modifying any files, inspect the entire repository. Pay special attention to:
`lib/container.ts`, `lib/repositories/`, `lib/adapters/memory/`, `lib/auth/`, `app/`,
`components/features/`, `supabase/migrations/`, `supabase/tests/`, `supabase/config.toml`,
`supabase/seed.sql`, `.github/workflows/`, `wrangler.jsonc`, `package.json`.

Identify: existing architectural patterns; repository interfaces; data models and
relationships; authentication implementation; database migration dependencies; existing
security mechanisms; missing implementation; potential regressions.
Produce a concise audit report before starting implementation.

## 3. PHASE 2 — DATABASE SECURITY HARDENING
Audit all existing SQL migrations. Do not assume documented tests guarantee production
safety.

A. Referential integrity — check ownership consistency between parent and child records.
Review at least: habit_checkins → habits; milestones → goals; goal_logs → goals;
goal_task_links → goals and milestones; goals → accounts; savings_goals → accounts;
transactions → accounts, categories, bills, debts, savings_goals; budgets → categories.
A child record must never reference a parent record belonging to another owner. Use
composite foreign keys, constraints, or triggers where necessary. Do not duplicate
existing protections.

B. Financial integrity — review income, expense, transfers, debt payments, savings
contributions, account balances, budget calculations, Financial Health calculations.
Ensure: amounts cannot be zero/negative where prohibited; transfer debit and credit stay
consistent; duplicate transfers are prevented; cross-owner references are rejected;
calculations are mathematically correct; archiving transactions does not corrupt
historical calculations.

C. Row Level Security — review every public table. Enable RLS on all private tables;
enforce owner-only access; prevent cross-owner reads/writes; prevent owner_id
modification; restrict anonymous access; ensure views and RPC functions do not bypass
security; ensure service_role is never exposed to the browser.

D. Security functions — review `hook_before_user_created()`, `keepalive()`,
`set_updated_at()`, `jakarta_today()`, `record_transfer()`, `archive_transfer()`.
Pay special attention to SECURITY DEFINER, search_path, execute permissions, and input
validation. Only change functions when there is a demonstrable security or correctness
issue.

## 4. PHASE 3 — DATABASE TESTING
Existing: `supabase/tests/prelude_pglite.sql`, `supabase/tests/run-pglite.mjs`.
Review and EXECUTE them. All existing tests must pass. Add tests for newly discovered
issues: cross-owner FK violations; RLS read/write isolation; transaction integrity;
duplicate transfer prevention; migration idempotency; anonymous access restrictions;
function and RPC permissions. Never report tests as passing without executing them. If
PGlite cannot reproduce a Supabase behaviour, state the limitation and which test must be
done against a real Supabase staging project.

## 5. PHASE 4 — SUPABASE INTEGRATION
Replace the memory implementation gradually with Supabase-backed repositories. Preserve
the existing repository interfaces. Add `@supabase/supabase-js`; add `@supabase/ssr` only
if appropriate; server-side client; browser client only when necessary; repository
adapters; preserve UI components and domain models; avoid unnecessary component interface
changes.
Cloudflare Workers + OpenNext have runtime constraints: verify the chosen Supabase client
and cookie/session implementation work in the Workers runtime; do not assume Node.js APIs;
never expose service_role/secret keys to browser code; use the publishable key for
client-facing operations with properly configured RLS.

## 6. PHASE 5 — GOOGLE AUTHENTICATION
Replace demo authentication with real Google OAuth: Google Sign-In; single-owner
allowlist; secure login/logout; secure session handling; protected routes; unauthorized
redirects; session persistence; expiration handling; callback handling. Use the existing
`owner_allowlist` and `hook_before_user_created` architecture. Do not hardcode the owner's
email in source. No public registration flow. Document the first-owner bootstrap process
securely.

## 7. PHASE 6 — DATA PERSISTENCE
Connect to their repositories: Overview, Finance, Activities, Habits, Goals, Journal,
Health, Growth, Knowledge, Commitments, Assets, Insights, Settings.
Architecture rule: Tasks and task management remain in NOTION. Do not create duplicate
task tables in Supabase. Implement gradually; do not remove memory adapters until the
corresponding Supabase adapters are tested; keep sample-data functionality for development
and tests.

## 8. PHASE 7 — ENVIRONMENT MANAGEMENT
Development: branch `develop`, Cloudflare Worker `lifloo-staging`, Supabase staging
project. Production: branch `main`, Worker `lifloo`, Supabase `lifloo-prod`.
Do not connect development data to production. Do not run migrations against production
during implementation. Use environment-specific secrets. Never commit database passwords,
Supabase secret keys, Google OAuth client secrets, Cloudflare API tokens, service-role keys.

## 9. PHASE 8 — GITHUB ACTIONS
Review `.github/workflows/ci.yml` and `deploy.yml`. Required: ESLint; TypeScript checks;
unit tests; database tests; OpenNext build; Cloudflare dry-run; separate staging and
production deployments; no production deployment when required checks fail. Deployment must
not silently skip due to missing secrets while reporting a misleading successful release.
Do not break the currently working production deployment.

## 10. PHASE 9 — DOCUMENTATION
Update: Supabase setup guide; database migration guide; authentication setup guide;
environment variable reference; Cloudflare deployment guide; staging and production
procedures; database backup and recovery; security architecture; troubleshooting guide.
Document all required env variables WITHOUT values.

## 11. STRICT DEVELOPMENT RULES
1. Never rewrite the entire application.
2. Never redesign the current UI.
3. Never remove existing functionality without justification.
4. Never delete existing migrations.
5. Never run destructive SQL against production.
6. Never expose private credentials.
7. Never bypass RLS to simplify application development.
8. Never introduce unnecessary dependencies.
9. Never silently change the existing architecture.
10. Never claim a test passed without executing it.

Before every significant change: explain the problem, the proposed solution, the affected
files, and possible regressions. Keep changes small, testable, reversible.

## 12. EXECUTION STRATEGY
Phases: audit → prioritized plan, risks and dependencies. Then implement in order:
1. Database security hardening. 2. Database tests. 3. Supabase staging configuration.
4. Authentication. 5. Supabase repository adapters. 6. Module integration.
7. CI/CD improvements. 8. Documentation. 9. Production readiness review.
Do not proceed to production deployment automatically. Require explicit owner approval
before any production database migration or deployment.

## 13. FINAL DELIVERABLE
Executive summary; issues discovered; vulnerabilities fixed; files created/modified;
database changes; test results with actual execution evidence; remaining limitations;
required manual Supabase configuration; required Cloudflare configuration; deployment
instructions; production readiness assessment. Distinguish clearly: Completed / Tested /
Requires manual configuration / Not yet implemented.
