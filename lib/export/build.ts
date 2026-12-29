import type { Cell } from "./csv";
import { toCsv } from "./csv";
import * as D from "./datasets";
import type { ExportData, Table } from "./datasets";
import { buildXlsx } from "./xlsx";
import { makeZip } from "./zip";

export type ExportScope = { kind: "all" } | { kind: "finance" } | { kind: "range"; from?: string; to?: string };
export type ExportFormat = "xlsx" | "csv";
export interface ExportFile { filename: string; mime: string; bytes: Uint8Array }

/** Modul yang di versi ini belum tersambung ke database; diekspor TIDAK, dan dinyatakan di sheet Summary. */
export const NOT_CONNECTED = ["Knowledge", "Growth"] as const;

const enc = new TextEncoder();
const iso = (d: Date) => d.toISOString();

export function scopeLabel(s: ExportScope): string {
  if (s.kind === "all") return "All data";
  if (s.kind === "finance") return "Finance only";
  return `Transactions ${s.from ?? "(start)"} to ${s.to ?? "(latest)"}`;
}

/** Tabel data (tanpa Summary) untuk satu cakupan. Hanya modul yang diminta dan tersambung. */
export function buildTables(data: ExportData, scope: ExportScope): Table[] {
  const t: Table[] = [D.transactionsTable(data.transactions, data.accounts)];
  if (scope.kind === "range") return t;
  t.push(D.accountsTable(data.accounts, data.transactions, true), D.categoriesTable(data.categories), D.budgetsTable(data.budgets), D.billsTable(data.bills));
  if (scope.kind === "finance") return t;
  if (data.activitiesAvailable !== false) t.push(D.tasksTable(data.tasks ?? []), D.subtasksTable(data.tasks ?? []), D.inboxTable(data.inbox ?? []));
  t.push(
    D.habitsTable(data.habits ?? []), D.checkinsTable(data.checkins ?? [], data.habits ?? []),
    D.goalsTable(data.goals ?? [], data.accounts), D.milestonesTable(data.goals ?? []), D.goalLogTable(data.goals ?? []),
    D.journalTable(data.journal ?? []), D.assetsTable(data.assets ?? []),
  );
  if (data.agendaAvailable !== false && data.agenda) t.push(D.agendaTable(data.agenda));
  if (data.health) t.push(D.healthTable(data.health));
  return t;
}

/** Sheet Summary: waktu, cakupan, rentang tanggal, jumlah baris, total per akun, dan modul yang tidak diekspor. */
export function buildSummary(data: ExportData, scope: ExportScope, tables: readonly Table[], generatedAt: Date): Table {
  const cols = ["item", "value", "opening_idr", "income_idr", "expense_idr", "transfer_in_idr", "transfer_out_idr"];
  const rows: Cell[][] = [];
  const kv = (item: string, value: Cell) => rows.push([item, value, "", "", "", "", ""]);
  const tot = D.transactionTotals(data.transactions);
  const full = scope.kind !== "range";
  kv("Generated at (UTC)", iso(generatedAt));
  kv("Scope", scopeLabel(scope));
  kv("Transactions: first date", tot.firstDate ?? "");
  kv("Transactions: last date", tot.lastDate ?? "");
  kv("Transactions: count", tot.count);
  kv("Transactions: total income (IDR)", tot.income);
  kv("Transactions: total expense (IDR)", tot.expense);
  if (tot.loans.given) kv("Transactions: loans given, not in total expense (IDR)", tot.loans.given);
  if (tot.loans.repaid) kv("Transactions: loans repaid, not in total income (IDR)", tot.loans.repaid);
  if (tot.loans.shared) kv("Transactions: shared costs repaid, already taken off total expense (IDR)", tot.loans.shared);
  kv("Transactions: transfers (count)", tot.transferCount);
  kv("Currency", "IDR (whole rupiah, numbers)");
  for (const t of tables) kv(`Rows: ${t.title}`, t.rows.length);
  if (scope.kind === "all") {
    for (const m of NOT_CONNECTED) kv(`Not exported: ${m}`, "module not connected to the database in this version");
    if (data.agendaAvailable === false) kv("Not exported: Agenda", "the agenda table is not available in the database");
    else if (data.agendaRange) kv("Agenda: events exported from/to", `${data.agendaRange.from} to ${data.agendaRange.to} (events outside this period are not included)${data.agendaTruncated ? "; WARNING: a period held 500+ events, so some may be missing" : ""}`);
    if (data.activitiesAvailable === false) kv("Not exported: Tasks, Subtasks, Inbox", "Activities tables are not set up in the database");
  }
  rows.push(["", "", "", "", "", "", ""]);
  rows.push([full ? "Account totals (closing = opening + income - expense + transfers in - transfers out)" : "Account movement within the selected range (no balances: opening/closing need full history)", "closing_idr", "", "", "", "", ""]);
  for (const a of D.accountTotals(data.accounts, data.transactions)) {
    rows.push([`Account: ${a.name}`, full ? a.closing : "", full ? a.opening : "", a.income, a.expense, a.transferIn, a.transferOut]);
  }
  return { key: "summary", title: "Summary", columns: cols, rows };
}

const ymd = (d: Date, tz = "Asia/Jakarta") => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function buildExportFile(data: ExportData, scope: ExportScope, format: ExportFormat, generatedAt: Date): ExportFile {
  const tables = buildTables(data, scope);
  const summary = buildSummary(data, scope, tables, generatedAt);
  const day = ymd(generatedAt);
  const suffix = scope.kind === "finance" ? "-finance" : scope.kind === "range" ? "-transactions" : "";
  if (format === "xlsx") {
    const sheets = [summary, ...tables].map((t) => ({ name: t.title, columns: t.columns, rows: t.rows }));
    return { filename: `lifloo-export-${day}${suffix}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes: buildXlsx(sheets, generatedAt) };
  }
  if (scope.kind === "range") {
    const t = tables[0];
    return { filename: `lifloo-export-${day}-transactions.csv`, mime: "text/csv;charset=utf-8", bytes: enc.encode(toCsv(t.columns, t.rows)) };
  }
  const files = [summary, ...tables].map((t) => ({ name: `${t.key}.csv`, data: enc.encode(toCsv(t.columns, t.rows)) }));
  return { filename: `lifloo-export-${day}${suffix}-csv.zip`, mime: "application/zip", bytes: makeZip(files, generatedAt) };
}
