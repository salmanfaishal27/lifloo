/**
 * Route /api/v1/work/notion: EKSPOR SATU ARAH tugas LIFLOO -> database Notion milik pemilik.
 *  GET  /work/notion/status -> { configured, schemaOk, missingProps[], lastSyncAt, areas, tasks:{id: synced|stale|failed|pending} }
 *  POST /work/notion/sync   { taskIds?: uuid[<=50] } -> { results:[{taskId,status:created|updated|unchanged|failed,message?}], remaining }
 * Tidak ada rute yang membaca data Notion lain. Sesi/origin ditegakkan router. Kunci hanya dari rahasia Cloudflare.
 */
import { notionStatus, syncTasks } from "../notion/sync";
import { fail, json } from "./http";
import type { Route } from "./router";
import { arr, object, uuid } from "./validate";

const ok = (data: unknown) => json(200, { data });
const syncV = object({}, { taskIds: arr(uuid, 50) });

export const workRoutes: Route[] = [
  { method: "GET", re: /^work\/notion\/status$/, handle: async (c, a) => {
    if ([...a.query.keys()].length) return fail(400, "invalid_input", "This endpoint takes no parameters.");
    return ok(await notionStatus(c));
  } },
  { method: "POST", re: /^work\/notion\/sync$/, body: syncV, handle: async (c, a) => {
    const { taskIds } = a.body as { taskIds?: string[] };
    const r = await syncTasks(c, taskIds);
    if ("notConfigured" in r) return fail(503, "work_not_configured", "Notion is not configured. The owner needs to add the NOTION_API_KEY and NOTION_DATABASE_ID secrets.");
    return ok(r);
  } },
];
