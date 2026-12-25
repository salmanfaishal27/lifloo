/**
 * Server MCP baca-saja (Streamable HTTP, stateless) untuk Claude. Autentikasi: access token OAuth 2.1
 * Supabase (Bearer). Semua query memakai token pengguna itu (RLS aktif; TANPA service_role).
 * Lihat docs/MCP.md. JANGAN menambah tool tulis di sini tanpa membuka kebijakan migrasi 20261225.
 */
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSupabaseActivities, createSupabaseFinance } from "../adapters/supabase";
import { UNCATEGORIZED } from "../domain/category-rules";
import { RepoError, UnavailableError } from "../repositories/errors";

export const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

export interface McpDeps {
  /** Klien Supabase yang semua permintaannya membawa `token` pengguna. */
  clientFor(token: string): SupabaseClient;
  /** Origin publik aplikasi, tanpa garis miring di akhir. */
  baseUrl: string;
}

function deny(status: 401 | 403 | 503, message: string, challenge?: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store, private", ...(challenge ? { "WWW-Authenticate": challenge } : {}) } },
  );
}

async function run(fn: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await fn()) }] };
  } catch (e) {
    // Hanya pesan RepoError (teks tetap) yang diteruskan; selain itu jangan bocorkan detail internal.
    const text = e instanceof RepoError ? e.message : new UnavailableError().message;
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

function buildServer(db: SupabaseClient): McpServer {
  const finance = createSupabaseFinance(db);
  const { tasks } = createSupabaseActivities(db);
  const server = new McpServer({ name: "lifloo", version: "0.1.0" });
  const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  const limit = (max: number, def: number) => z.number().int().min(1).max(max).default(def);
  const activeAccounts = async () => (await finance.accounts.list()).filter((a) => !a.archived);

  server.registerTool("list_accounts",
    { description: "List the user's active money accounts.", inputSchema: z.object({}), annotations: readOnly },
    () => run(async () => (await activeAccounts()).map(({ id, name, type, purpose }) => ({ id, name, type, purpose }))));

  server.registerTool("list_categories",
    { description: "List income and expense categories with their subcategories.", inputSchema: z.object({}), annotations: readOnly },
    () => run(async () => (await finance.categories.list()).map(({ name, kind, subcategories }) => ({ name, kind, subcategories }))));

  server.registerTool("list_transactions",
    {
      description: `List the most recent transactions, newest first. Amounts are whole Indonesian rupiah. Set uncategorized=true to list only those in "${UNCATEGORIZED}".`,
      inputSchema: z.object({ limit: limit(100, 20), uncategorized: z.boolean().default(false) }),
      annotations: readOnly,
    },
    (a) => run(async () => {
      const [page, accounts] = await Promise.all([
        finance.transactions.page({ limit: a.limit, ...(a.uncategorized ? { category: UNCATEGORIZED } : {}) }),
        finance.accounts.list(),
      ]);
      const name = new Map(accounts.map((x) => [x.id, x.name]));
      return {
        hasMore: page.nextCursor !== null,
        transactions: page.items.map((t) => ({
          id: t.id, date: t.date, kind: t.kind, amount: t.amount, account: name.get(t.accountId),
          ...(t.toAccountId ? { toAccount: name.get(t.toAccountId) } : {}),
          category: t.category, subcategory: t.subcategory, note: t.note,
        })),
      };
    }));

  server.registerTool("list_open_tasks",
    { description: "List tasks that are not done yet, earliest deadline first.", inputSchema: z.object({ limit: limit(200, 50) }), annotations: readOnly },
    (a) => run(async () => {
      const all = await tasks.list();
      if (tasks.available?.() === false) throw new UnavailableError();
      const open = all.filter((t) => t.status !== "Done");
      return {
        hasMore: open.length > a.limit,
        tasks: open.slice(0, a.limit).map((t) => ({
          id: t.id, title: t.title, status: t.status, priority: t.priority, area: t.area, dueDate: t.dueDate,
          openSubtasks: (t.subtasks ?? []).filter((s) => !s.done).map((s) => s.title),
        })),
      };
    }));

  return server;
}

export async function handleMcp(req: Request, deps: McpDeps): Promise<Response> {
  const challenge = `Bearer resource_metadata="${deps.baseUrl}${RESOURCE_METADATA_PATH}"`;
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return deny(401, "Authentication required.", challenge);
  const invalid = () => deny(401, "Invalid or expired token.", `${challenge}, error="invalid_token"`);

  const db = deps.clientFor(token);
  try {
    const { data, error } = await db.auth.getClaims(token);
    const c = data?.claims;
    // `client_id` hanya ada pada token OAuth: token sesi web biasa tidak diterima di sini.
    if (error || !c?.sub || c.role !== "authenticated" || !c.client_id) return invalid();
  } catch {
    return invalid();
  }
  // Fungsi ini dibuat migrasi yang sama dengan pemblokiran tulis: tanpa migrasi itu MCP tetap tertutup.
  const owner = await db.rpc("is_owner");
  if (owner.error) return deny(503, "MCP is not set up yet (database migration missing or unavailable).");
  if (owner.data !== true) return deny(403, "This account is not allowed.");

  return createMcpHandler(() => buildServer(db), { responseMode: "json" }).fetch(req);
}
