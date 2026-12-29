/**
 * Tool tulis MCP. Tiap tool hanya memetakan argumen ke satu route /api/v1, jadi validasi dan aturan datanya
 * sama persis dengan aplikasi web. Hapus/batal: mcp-remove.ts. Kolom yang boleh diubah token OAuth dibatasi database
 * (supabase/migrations/20261230000000_mcp_oauth_full.sql): tool baru yang mengubah kolom baru perlu migrasi.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { isUuid } from "../uuid";
import { todayInJakarta } from "../domain/time";
import { InvalidInputError, RepoError, UnavailableError } from "../repositories/errors";
import { handleApi, type ApiContext } from "./router";

/** Tanpa pola regex di skema (z.uuid() menambah ±200 karakter per kolom ke daftar tool); nilainya tetap diperiksa. */
export const id = z.string().refine(isUuid, "Use the record's id.").meta({ format: "uuid" });
const text = z.string();
const int = z.number().int();
const date = text.describe("YYYY-MM-DD");
const dateOrEmpty = text.describe('YYYY-MM-DD, or "" for none');
const rupiah = int.describe("Whole Indonesian rupiah");
const opId = id.optional().describe("Optional idempotency key: a new UUID per record; resend the same one only when retrying.");
const today = () => date.default(() => todayInJakarta());

const txKind = z.enum(["income", "expense", "transfer"]);
const accountType = z.enum(["Bank", "Cash", "E-wallet", "Savings", "Investment"]);
const purpose = z.enum(["spendable", "emergency", "other"]);
const frequency = z.enum(["One-time", "Monthly", "Quarterly", "Yearly"]);
const taskStatus = z.enum(["Not started", "In progress", "Done"]);
const priority = z.enum(["High", "Medium", "Low"]);
const recur = z.strictObject({ freq: z.enum(["daily", "weekly", "monthly"]), interval: int, days: z.array(int).optional().describe("0=Sunday .. 6=Saturday"), until: date.optional() });
const habitKind = z.enum(["bangun", "kurangi"]).describe('"bangun" = build a habit, "kurangi" = reduce one');
const habitDays = z.array(int).describe("Days of week, 0=Sunday .. 6=Saturday");
const goalStatus = z.enum(["Planned", "Active", "Paused", "Done", "Cancelled"]);
const goalMethod = z.enum(["milestone", "nilai"]).describe('"milestone" = steps, "nilai" = a measured number (needs target)');
const pairs = z.array(z.tuple([text, text]));

/** Semua kolom opsional (untuk PATCH); tanpa nilai bawaan agar kolom yang tidak dikirim tidak berubah. */
const changes = (shape: z.ZodRawShape) => z.strictObject({ id, ...z.object(shape).partial().shape });

type Args = Record<string, unknown>;
interface WriteTool {
  name: string;
  description: string;
  input: z.ZodType;
  method: "POST" | "PATCH" | "PUT";
  path: (a: Args) => string;
  body?: (a: Args, ctx: ApiContext) => unknown;
  overwrites?: boolean;
}

const without = (key: string) => (a: Args): Args => Object.fromEntries(Object.entries(a).filter(([k]) => k !== key));
const rest = without("id");
const at = (prefix: string, suffix = "") => (a: Args) => `${prefix}/${encodeURIComponent(String(a.id))}${suffix}`;
const create = (name: string, path: string, description: string, shape: z.ZodRawShape, extra: Args = {}): WriteTool =>
  ({ name, description, input: z.strictObject(shape), method: "POST", path: () => path, body: (a) => ({ ...extra, ...a }) });
const update = (name: string, path: string, description: string, shape: z.ZodRawShape): WriteTool =>
  ({ name, description, input: changes(shape), method: "PATCH", path: at(path), body: rest, overwrites: true });

async function goalOf(ctx: ApiContext, goalId: unknown) {
  const goal = (await ctx.life.goals.list()).find((g) => g.id === goalId);
  if (!goal) throw new InvalidInputError("Goal not found. Use list_records with type goals.");
  return goal;
}

export const WRITE_TOOLS: WriteTool[] = [
  /* finance */
  create("add_transaction", "transactions", "Record an expense, income or transfer. Call list_accounts and list_categories first and fill the best matching category; leave category empty (saved as Uncategorized) only if nothing fits. Money lent = expense in \"Loans given\"; a loan paid back to the owner = income in \"Loans repaid\"; a friend paying back their share of a cost = income in \"Shared costs repaid\". Moving money between the owner's own accounts, including into an Investment account, is a transfer (toAccountId, no category), never an expense or income.",
    { kind: txKind, amount: rupiah, accountId: id, date: today(), category: text.default(""), subcategory: text.default(""), note: text.default(""), toAccountId: id.optional(), debtId: id.optional(), savingsGoalId: id.optional(), opId }),
  { ...update("update_transaction", "transactions", "Correct an income or expense: amount, date, account, category, subcategory, note, or kind (give a category of the new kind too). A transfer cannot be edited: remove it and record a new one.",
    { amount: rupiah, date, accountId: id, category: text, subcategory: text, note: text, kind: z.enum(["income", "expense"]) }),
    // Ganti kategori tanpa subkategori: subkategori lama milik induk lama, jadi dikosongkan.
    body: (a) => ({ ...(a.category === undefined ? {} : { subcategory: "" }), ...rest(a) }) },
  create("categorize_uncategorized", "transactions/recategorize", "Move transactions that are currently Uncategorized into a category (max 200 ids of one kind per call; kind=income for income). Find them with list_transactions uncategorized=true.",
    { ids: z.array(id), category: text, subcategory: text.optional(), kind: z.enum(["income", "expense"]).default("expense") }),
  create("create_account", "accounts", "Create a money account.", { name: text, type: accountType, purpose: purpose.default("other"), openingBalance: rupiah.default(0) }),
  update("update_account", "accounts", "Rename an account or change its type, purpose or opening balance. Changing the opening balance shifts the current balance by the same amount; to match a bank balance, record the difference with add_transaction (category \"Balance adjustment\" for an expense, \"Balance adjustment (income)\" for income).", { name: text, type: accountType, purpose, openingBalance: rupiah }),
  create("create_category", "categories", "Create a category.", { name: text, kind: z.enum(["income", "expense"]), subcategories: z.array(text).default([]), essential: z.boolean().default(false), fixed: z.boolean().default(false), debt: z.boolean().default(false) }),
  create("add_subcategory", "categories/subcategories", "Add a subcategory to a category.", { category: text, name: text }),
  { name: "update_category", description: "Change a category's essential / fixed / debt flags.", method: "PATCH", overwrites: true,
    input: z.strictObject({ name: text, essential: z.boolean().optional(), fixed: z.boolean().optional(), debt: z.boolean().optional() }),
    path: (a) => `categories/${encodeURIComponent(String(a.name))}`, body: without("name") },
  { name: "set_budget", description: "Set the monthly budget of an expense category.", method: "PUT", overwrites: true,
    input: z.strictObject({ month: text.describe("YYYY-MM"), category: text, amount: rupiah }), path: () => "budgets", body: (a) => a },
  create("create_bill", "bills", "Create a bill. Give it a category so it can be paid.", { name: text, amount: rupiah, dueDate: date, frequency, category: text.optional(), subscription: z.boolean().optional() }, { paid: false }),
  update("update_bill", "bills", "Change a bill.", { name: text, amount: rupiah, dueDate: date, frequency, category: text, subscription: z.boolean() }),
  { name: "pay_bill", description: "Pay a bill: records the expense, marks it paid and creates the next period.", method: "POST",
    input: z.strictObject({ id, accountId: id, paidOn: date.optional(), opId }), path: at("bills", "/pay"), body: rest },
  create("create_debt", "debts", "Create a debt the user owes.", { name: text, principal: rupiah, monthlyPayment: rupiah.optional(), installmentCount: int.optional(), dueDay: int.optional(), startDate: date.optional(), settled: z.boolean().optional() }),
  update("update_debt", "debts", "Change a debt. settled=true marks it paid off.", { name: text, principal: rupiah, monthlyPayment: rupiah, installmentCount: int, dueDay: int, startDate: dateOrEmpty, settled: z.boolean() }),
  { name: "link_debt_payments", description: "Link existing expenses to a debt as its payments.", method: "POST",
    input: z.strictObject({ id, ids: z.array(id) }), path: at("debts", "/link"), body: rest },
  { name: "unlink_debt_payments", description: "Unlink expenses from a debt. The expenses are kept.", method: "POST", overwrites: true,
    input: z.strictObject({ id, ids: z.array(id) }), path: at("debts", "/unlink"), body: rest },
  create("create_savings_target", "savings", "Create a savings target. Contributions are transfers with savingsGoalId.", { name: text, targetAmount: rupiah, targetDate: date.optional(), accountId: id.optional() }),
  update("update_savings_target", "savings", "Change a savings target.", { name: text, targetAmount: rupiah, targetDate: dateOrEmpty, accountId: text }),

  /* tasks, inbox, agenda */
  create("create_task", "tasks", "Create a task.", { title: text, description: text.optional(), status: taskStatus.optional(), priority: priority.optional(), area: text.optional(), startDate: dateOrEmpty.optional(), dueDate: dateOrEmpty.optional(), goalId: id.optional(), recur: recur.optional(), subtasks: z.array(z.strictObject({ title: text })).optional(), opId }),
  update("update_task", "tasks", "Change a task. Set status to reopen it; use complete_task to finish it.", { title: text, description: text, status: taskStatus, priority, area: text, startDate: dateOrEmpty, dueDate: dateOrEmpty, goalId: id.nullable(), recur: recur.nullable() }),
  { name: "complete_task", description: "Mark a task done (a recurring task gets its next occurrence).", method: "POST", overwrites: true,
    input: z.strictObject({ id, opId }), path: at("tasks", "/complete"), body: rest },
  { name: "add_subtask", description: "Add a subtask to a task (id = task id).", method: "POST",
    input: z.strictObject({ id, title: text, opId }), path: at("tasks", "/subtasks"), body: rest },
  update("update_subtask", "subtasks", "Rename a subtask or mark it done.", { title: text, done: z.boolean() }),
  { name: "move_subtask", description: "Move a subtask one position up or down.", method: "POST", overwrites: true,
    input: z.strictObject({ id, dir: z.enum(["up", "down"]) }), path: at("subtasks", "/move"), body: rest },
  create("add_inbox_item", "inbox", "Add a quick note to the inbox.", { title: text, opId }),
  update("update_inbox_item", "inbox", "Change an inbox note or mark it done.", { title: text, done: z.boolean() }),
  { name: "process_inbox_item", description: "Turn an inbox note into a task.", method: "POST", overwrites: true,
    input: z.strictObject({ id, priority: priority.optional(), dueDate: dateOrEmpty.optional(), area: text.optional(), opId }), path: at("inbox", "/process"), body: rest },
  create("create_agenda_item", "agenda", "Add a schedule entry.", { date, title: text, time: text.optional().describe('HH:MM (24-hour, Asia/Jakarta), or "" for all day'), opId }),
  update("update_agenda_item", "agenda", "Change a schedule entry or mark it done.", { date, title: text, time: text, done: z.boolean() }),

  /* habits and goals */
  create("create_habit", "habits", "Create a habit, optionally linked to a goal.", { name: text, target: text.default(""), kind: habitKind.default("bangun"), days: habitDays.default([0, 1, 2, 3, 4, 5, 6]), goalId: id.optional(), opId }),
  update("update_habit", "habits", "Change a habit. goalId links it to a goal; null unlinks.", { name: text, target: text, kind: habitKind, days: habitDays, goalId: id.nullable() }),
  create("check_in_habit", "checkins", "Record that a habit was done on a day.", { habitId: id, date: today(), note: text.optional(), time: text.optional().describe("HH:MM") }),
  create("create_goal", "goals", "Create a goal.", { name: text, method: goalMethod.default("milestone"), status: goalStatus.default("Active"), dueDate: dateOrEmpty.default(""), description: text.optional(), category: text.optional(), unit: text.optional(), target: z.number().optional(), current: z.number().optional(), linkedAccountId: id.optional(), opId }),
  update("update_goal", "goals", "Change a goal, including its current progress value.", { name: text, method: goalMethod, status: goalStatus, dueDate: dateOrEmpty, description: text, category: text, unit: text, target: z.number(), current: z.number(), linkedAccountId: id }),
  { name: "add_goal_milestone", description: "Add a milestone to a goal (id = goal id).", method: "PATCH",
    input: z.strictObject({ id, title: text, dueDate: dateOrEmpty.default("") }), path: at("goals"),
    body: async (a, ctx) => ({ milestones: [...(await goalOf(ctx, a.id)).milestones, { id: "new", title: a.title, dueDate: a.dueDate, done: false }] }) },
  { name: "update_goal_milestone", description: "Rename, reschedule or tick a milestone (id = goal id).", method: "PATCH", overwrites: true,
    input: z.strictObject({ id, milestoneId: id, title: text.optional(), dueDate: dateOrEmpty.optional(), done: z.boolean().optional() }), path: at("goals"),
    body: async ({ id: goalId, milestoneId, ...change }, ctx) => {
      const { milestones } = await goalOf(ctx, goalId);
      if (!milestones.some((m) => m.id === milestoneId)) throw new InvalidInputError("Milestone not found on that goal.");
      return { milestones: milestones.map((m) => (m.id === milestoneId ? { ...m, ...change } : m)) };
    } },
  { name: "add_goal_log", description: "Add a progress note to a goal (id = goal id).", method: "PATCH",
    input: z.strictObject({ id, text, date: today() }), path: at("goals"),
    body: async (a, ctx) => ({ log: [[a.date, a.text], ...(await goalOf(ctx, a.id)).log].slice(0, 250) }) },

  /* journal, assets, health, overview */
  create("create_journal_entry", "journal", "Write a journal entry. A period reflection is an entry titled like \"Weekly review 2026-W50\" or \"Monthly review 2026-11\" with tags [\"review\", \"weekly\" or \"monthly\"].", { text, date: today(), title: text.optional(), mood: int.optional().describe("0 (none) to 5"), tags: z.array(text).optional(), opId }),
  update("update_journal_entry", "journal", "Change a journal entry. The given text REPLACES the old text.", { text, date, title: text, mood: int, tags: z.array(text) }),
  create("create_asset", "assets", "Record an owned asset.", { name: text, boughtOn: dateOrEmpty.default(""), price: rupiah.default(0), warrantyUntil: dateOrEmpty.default(""), nextServiceDate: dateOrEmpty.default(""), nextServiceTitle: text.default(""), estimatedValue: rupiah.default(0), opId }),
  update("update_asset", "assets", "Change an asset.", { name: text, boughtOn: dateOrEmpty, price: rupiah, warrantyUntil: dateOrEmpty, nextServiceDate: dateOrEmpty, nextServiceTitle: text, estimatedValue: rupiah }),
  create("log_health", "health/apply", "Log weight (kg), sleep (hours) or exercise, and/or set today's water (litres).",
    { logs: z.array(z.strictObject({ kind: z.enum(["weight", "sleep", "exercise"]), value: z.number(), unit: text.default(""), label: text.default(""), date: date.optional(), opId: id.default(() => crypto.randomUUID()) })).default([]), water: z.number().optional() }),
  { name: "update_settings", description: "Set Top 3, quick links, focus, categorization rules or financial health thresholds. Each given key REPLACES the old value; read list_records type settings first.", method: "PATCH", overwrites: true,
    input: z.strictObject({
      top3: z.strictObject({ day: pairs, week: pairs }).optional().describe("Lists of [id, text], max 3 each"),
      links: pairs.optional().describe("[name, https url]"),
      focusRefs: z.array(text).optional(),
      categoryRules: z.array(z.record(text, z.unknown())).optional(),
      financeHealth: z.record(text, z.number()).optional(),
    }), path: () => "settings", body: (a) => a },
];

/** Panggilan dalam proses (bukan jaringan) ke router yang sama dengan aplikasi web. Gagal = RepoError berisi error route (aman ditampilkan). */
export async function callRoute(ctx: ApiContext, baseUrl: string, method: string, path: string, body?: unknown): Promise<unknown> {
  const res = await handleApi(new Request(`${baseUrl}/api/v1/${path}`, {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { getContext: async () => ctx });
  const out = (await res.json()) as { data?: unknown; error?: unknown };
  if (!res.ok) throw new RepoError("invalid", JSON.stringify(out.error));
  return out.data;
}

export async function run(fn: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await fn()) }] };
  } catch (e) {
    // Hanya pesan RepoError (teks tetap) yang diteruskan; selain itu jangan bocorkan detail internal.
    const text = e instanceof RepoError ? e.message : new UnavailableError().message;
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

export function registerWriteTools(server: McpServer, ctx: ApiContext, baseUrl: string): void {
  for (const tool of WRITE_TOOLS) {
    server.registerTool(tool.name, {
      description: tool.description,
      inputSchema: tool.input as z.ZodType<Args>,
      annotations: { readOnlyHint: false, destructiveHint: tool.overwrites ?? false, openWorldHint: false },
    }, (args: Args) => run(async () => callRoute(ctx, baseUrl, tool.method, tool.path(args), await (tool.body ?? rest)(args, ctx))));
  }
}
