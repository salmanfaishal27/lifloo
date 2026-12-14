/* eslint-disable @typescript-eslint/no-explicit-any -- fake Notion JSON in tests */
/** Notion palsu berstatus untuk pengujian (tanpa jaringan, tanpa data nyata). */
export const DB = "11111111-2222-3333-4444-555555555555";
export const DS = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
export const OTHER_DB = "99999999-2222-3333-4444-555555555555";
export const KEY = "secret_FAKEnotionkey99990000AAAA";

const opt = (id: string, name: string) => ({ id, name });
export const statusSchema = {
  Name: { id: "t", name: "Name", type: "title", title: {} },
  Status: { id: "s", name: "Status", type: "status", status: {
    options: [opt("o1", "Backlog"), opt("o2", "Working"), opt("o3", "Finished"), opt("o4", "Cancelled")],
    groups: [{ name: "To-do", option_ids: ["o1"] }, { name: "In progress", option_ids: ["o2"] }, { name: "Complete", option_ids: ["o3", "o4"] }],
  } },
  Due: { id: "d", name: "Due", type: "date", date: {} },
  Priority: { id: "p", name: "Priority", type: "select", select: { options: [{ name: "High" }, { name: "Low" }] } },
  "LIFLOO ID": { id: "l", name: "LIFLOO ID", type: "rich_text", rich_text: {} },
};
export const selectSchema = {
  ...statusSchema,
  Status: { id: "s", name: "Status", type: "select", select: { options: [{ name: "Backlog" }, { name: "Sedang berjalan" }, { name: "Selesai" }, { name: "Dibatalkan" }] } },
};

export interface Call { method: string; path: string; url: string; headers: Record<string, string>; body?: any; initKeys: string[]; redirect?: string }
interface FakePage { id: string; parentDb: string; props: Record<string, any>; trashed: boolean; children: unknown[] }

/** Notion palsu: skema, query equals pada rich_text, create, update, retrieve, trash. */
export function fakeNotion(o: { schema?: Record<string, unknown>; script?: (n: number, c: Call) => Response | undefined; pages?: FakePage[] } = {}) {
  const calls: Call[] = [];
  const pages: FakePage[] = o.pages ?? [];
  let seq = 0;
  const pageObj = (p: FakePage) => ({ object: "page", id: p.id, in_trash: p.trashed, url: `https://www.notion.so/${p.id}`, parent: { type: "data_source_id", data_source_id: DS, database_id: p.parentDb }, properties: p.props });
  const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  const f = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const c: Call = { method: init.method ?? "GET", path: u.pathname, url, headers: init.headers as Record<string, string>, initKeys: Object.keys(init), redirect: init.redirect, body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(c);
    const s = o.script?.(calls.length, c);
    if (s) return s;
    if (c.method === "GET" && c.path === `/v1/databases/${DB}`) return j({ object: "database", id: DB, data_sources: [{ id: DS, name: "Tasks" }] });
    if (c.method === "GET" && c.path === `/v1/data_sources/${DS}`) return j({ object: "data_source", properties: o.schema ?? statusSchema });
    if (c.method === "POST" && c.path === `/v1/data_sources/${DS}/query`) {
      const want = c.body?.filter?.rich_text?.equals;
      const prop = c.body?.filter?.property;
      return j({ object: "list", results: pages.filter((p) => p.props[prop]?.rich_text?.[0]?.text?.content === want || p.props[prop]?.rich_text?.[0]?.plain_text === want).map(pageObj), has_more: false, next_cursor: null });
    }
    if (c.method === "POST" && c.path === "/v1/pages") {
      const p: FakePage = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, parentDb: DB, trashed: false, children: c.body.children ?? [], props: {} };
      for (const [k, v] of Object.entries<any>(c.body.properties)) p.props[k] = k === "LIFLOO ID" ? { type: "rich_text", rich_text: [{ plain_text: v.rich_text[0].text.content, text: v.rich_text[0].text }] } : v;
      pages.push(p);
      return j(pageObj(p));
    }
    const m = /^\/v1\/pages\/([0-9a-f-]{36})$/.exec(c.path);
    const page = m ? pages.find((p) => p.id === m[1]) : undefined;
    if (m && !page) return j({ object: "error" }, 404);
    if (m && page && c.method === "GET") return j(pageObj(page));
    if (m && page && c.method === "PATCH") {
      if (c.body.in_trash) page.trashed = true;
      for (const [k, v] of Object.entries<any>(c.body.properties ?? {})) page.props[k] = k === "LIFLOO ID" ? { type: "rich_text", rich_text: [{ plain_text: v.rich_text[0].text.content }] } : v;
      return j(pageObj(page));
    }
    return j({ object: "error" }, 404);
  }) as unknown as typeof fetch;
  return { f, calls, pages };
}
export type { FakePage };
