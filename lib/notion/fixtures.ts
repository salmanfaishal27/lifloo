/** Fixture & fake fetch Notion untuk pengujian (tanpa jaringan, tanpa data nyata). */
export const DB = "11111111-2222-3333-4444-555555555555";
export const DS = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
export const KEY = "secret_FAKE_notion_key_9999";

export const statusSchema = {
  Name: { id: "t", name: "Name", type: "title", title: {} },
  Status: { id: "s", name: "Status", type: "status", status: {
    options: [{ id: "o1", name: "Not started" }, { id: "o2", name: "Working on it" }, { id: "o3", name: "Finished" }],
    groups: [{ name: "To-do", option_ids: ["o1"] }, { name: "In progress", option_ids: ["o2"] }, { name: "Complete", option_ids: ["o3"] }],
  } },
  Created: { id: "d0", name: "Created", type: "date", date: {} },
  Deadline: { id: "d1", name: "Deadline", type: "date", date: {} },
  Priority: { id: "p", name: "Priority", type: "select", select: { options: [{ name: "High" }, { name: "Low" }] } },
  Owner: { id: "w", name: "Owner", type: "people", people: {} },
};

export function page(i: number, o: { title?: string; status?: string; due?: string | null; prio?: string; url?: string; trash?: boolean; statusType?: "status" | "select" } = {}) {
  return {
    object: "page", id: `pg-${i}`, url: o.url ?? `https://www.notion.so/Task-${i}`, last_edited_time: `2026-12-${String(10 + (i % 15)).padStart(2, "0")}T08:00:00.000Z`, in_trash: !!o.trash,
    properties: {
      Name: { type: "title", title: [{ plain_text: o.title ?? `Task ${i}` }] },
      Status: { type: o.statusType ?? "status", [o.statusType ?? "status"]: o.status ? { name: o.status } : null },
      Deadline: { type: "date", date: o.due === null ? null : { start: o.due ?? "2026-12-20" } },
      Priority: { type: "select", select: o.prio ? { name: o.prio } : null },
    },
  };
}

export interface Call { method: string; url: string; headers: Record<string, string>; body?: string }
export function fakeNotion(o: { schema?: Record<string, unknown>; pages?: unknown[]; pageSize?: number; script?: (n: number, c: Call) => Response | undefined } = {}) {
  const calls: Call[] = [];
  const pages = o.pages ?? [];
  const size = o.pageSize ?? 100;
  const f = (async (url: string, init: RequestInit) => {
    const c: Call = { method: init.method ?? "GET", url, headers: init.headers as Record<string, string>, body: init.body as string | undefined };
    calls.push(c);
    const s = o.script?.(calls.length, c);
    if (s) return s;
    const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (c.method === "GET" && url.endsWith(`/v1/databases/${DB}`)) return j({ object: "database", id: DB, data_sources: [{ id: DS, name: "Tasks" }] });
    if (c.method === "GET" && url.endsWith(`/v1/data_sources/${DS}`)) return j({ object: "data_source", properties: o.schema ?? statusSchema });
    if (c.method === "POST" && url.includes(`/v1/data_sources/${DS}/query`)) {
      const b = JSON.parse(c.body ?? "{}");
      const start = b.start_cursor ? Number(b.start_cursor) : 0;
      const slice = pages.slice(start, start + size);
      const more = start + size < pages.length;
      return j({ object: "list", results: slice, has_more: more, next_cursor: more ? String(start + size) : null });
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
