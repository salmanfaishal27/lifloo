# Lifloo

A personal finance and life-tracking app built on a tested PostgreSQL data layer. This README focuses on the data engineering: schema design, integrity rules, ingestion, and backup and restore.

![CI](https://github.com/salmanfaishal27/lifloo/actions/workflows/deploy.yml/badge.svg)

![Overview page with sample data](docs/images/overview.png)

_Overview page in demo mode. All figures are sample data._

## Problem

Personal finance data is spread across bank apps, notes and spreadsheets, and small errors such as a double-counted transfer make every report wrong. Lifloo keeps one source of truth and enforces the rules in the database, so every client gets the same correct numbers.

## Architecture

```mermaid
flowchart LR
  Web[Web app / PWA] --> API[Next.js API on Cloudflare Workers]
  MCP[AI assistant via MCP] --> API
  Phone[iPhone Shortcut] -->|capture_transaction RPC| DB
  API --> DB[(PostgreSQL on Supabase)]
  DB --> Views[SQL views: balances, cash flow, budgets]
  Views --> API
  API -->|one-way task sync| Notion[Notion]
  DB -->|weekly job| Backup[Encrypted backup]
  Backup -->|checksum and row-count checks| Restore[Restore job]
```

## Data engineering highlights

- **Schema:** 26 tables, 6 views and 17 ordered SQL migrations.
- **Integrity:** composite foreign keys prevent links between different owners. Triggers and constraints reject invalid amounts and categories.
- **Idempotent writes:** `record_transfer` uses an idempotency key and an advisory lock, so a retried request never creates a second transfer.
- **Access control:** row-level security on user data. The phone client can call only one insert-only function.
- **Backup:** a scheduled job reads the tables in pages, checks referential integrity, and writes a manifest with row counts and SHA-256 checksums. The bundle is encrypted with `age`.
- **Restore:** dry run by default, with a guard that refuses a production target.
- **CI:** lint, type check, unit tests, database tests and a build must pass before deployment.

## Tech stack

PostgreSQL (Supabase), SQL and PL/pgSQL, TypeScript, Next.js 15, Cloudflare Workers, GitHub Actions, Vitest, PGlite.

## Run locally

Requires Node.js 22. Demo mode uses sample data and needs no account or keys.

```bash
git clone https://github.com/salmanfaishal27/lifloo.git
cd lifloo
npm install
cp .env.example .env.local
npm run dev            # http://localhost:3000
```

Test the data layer without a database server:

```bash
npm test               # unit tests
npm run test:db        # runs migrations and checks rules in PGlite
npm run backup:demo    # builds a sample backup and verifies it
```

## Sample output

`npm run backup:demo`, shortened:

```text
== backup --dry-run ==
288 rows read from 22 tables (22 pages)
Bundle: lifloo-backup-20261225-091319-manual.json.gz, 14442 bytes

accounts          6
transactions     25
budgets           6
habit_checkins  139
```

The original output is in Indonesian. On 25 December 2026, all 994 unit tests and 573 database checks passed.

## Project structure

```text
supabase/migrations/   SQL schema, views, functions and security policies
supabase/tests/        database tests
lib/jobs/backup/       export, manifest, encryption and retention
lib/jobs/restore/      restore and verification
lib/repositories/      data access interfaces
lib/adapters/          Supabase, HTTP and in-memory implementations
app/  components/      Next.js routes and UI
docs/                  design documents (Indonesian)
```

## Limitations

- Built for a single user.
- PGlite does not cover OAuth login or concurrent connections, so those need a staging database.

More detail: [data architecture](docs/DATA-ARCHITECTURE.md) · [backup](docs/BACKUP.md) · [deployment](docs/DEPLOYMENT.md)
