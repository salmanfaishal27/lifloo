/**
 * Adapter HTTP (KLIEN) untuk Activities: Tugas (+subtugas), Inbox -> /api/v1. Satu snapshot dibagi
 * (`GET /activities/snapshot`): `tasks.list()` dan `inbox.list()` serentak = SATU request.
 * Penulisan yang bisa diulang membawa `opId` (dibuat sekali per pemanggilan); percobaan ulang otomatis hanya untuk kegagalan
 * JARINGAN dan memakai kunci yang sama -> tidak menggandakan.
 */
import type { AgendaItem, InboxItem, Task } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { createCaller, stripUndefined, type HttpOptions } from "./call";

type ActivityRepos = Pick<Repositories, "tasks" | "inbox" | "agenda">;
interface ActivitiesData { tasks: Task[]; inbox: InboxItem[]; available: boolean }

export function createHttpActivities(opts: HttpOptions = {}): { repos: ActivityRepos; invalidate(): void } {
  const { call, newId, enc } = createCaller(opts);
  let inflight: Promise<ActivitiesData> | null = null;
  let available = true;
  let agendaAvailable = true;
  const agendaRead = async (path: string): Promise<AgendaItem[]> => {
    const d = await call<{ items: AgendaItem[]; available?: boolean }>("GET", path);
    agendaAvailable = d.available !== false;
    return d.items;
  };
  const snapshot = (): Promise<ActivitiesData> => {
    if (!inflight) inflight = call<ActivitiesData>("GET", "/activities/snapshot").then((d) => { available = d.available !== false; return d; }).finally(() => { inflight = null; });
    return inflight;
  };
  const invalidate = () => { inflight = null; };
  const withKey = <T extends { opId?: string }>(i: T): T => ({ ...stripUndefined(i), opId: i.opId ?? newId() });
  /** Kunci yang boleh dikosongkan lewat PATCH: `undefined` bermakna "kosongkan" -> kirim `null` (JSON membuang undefined). */
  const clearable = (p: Partial<Task>): Record<string, unknown> => {
    const out: Record<string, unknown> = stripUndefined({ ...p });
    for (const k of ["goalId", "recur"] as const) if (k in p && p[k] === undefined) out[k] = null;
    delete out.subtasks; delete out.opId; delete out.doneOn; delete out.id; delete out.recurSourceId; delete out.repeat;
    return out;
  };

  const repos: ActivityRepos = {
    tasks: {
      available: () => available,
      list: async () => (await snapshot()).tasks,
      create: (i) => {
        const { subtasks, doneOn: _d, recurSourceId: _r, repeat: _p, ...rest } = i;
        void _d; void _r; void _p;
        return call("POST", "/tasks", { ...withKey(rest), ...(subtasks?.length ? { subtasks: subtasks.map((s) => ({ title: s.title })) } : {}) }, true);
      },
      update: (id, p) => call("PATCH", `/tasks/${enc(id)}`, clearable(p)),
      remove: async (id) => { await call("DELETE", `/tasks/${enc(id)}`); },
      complete: (id, opId) => call("POST", `/tasks/${enc(id)}/complete`, { opId: opId ?? newId() }, true),
      addSubtask: (taskId, title, opId) => call("POST", `/tasks/${enc(taskId)}/subtasks`, { title, opId: opId ?? newId() }, true),
      updateSubtask: (id, p) => call("PATCH", `/subtasks/${enc(id)}`, stripUndefined(p)),
      moveSubtask: async (id, dir) => { await call("POST", `/subtasks/${enc(id)}/move`, { dir: dir === -1 ? "up" : "down" }); },
      removeSubtask: async (id) => { await call("DELETE", `/subtasks/${enc(id)}`); },
    },
    inbox: {
      list: async () => (await snapshot()).inbox,
      create: (i) => call("POST", "/inbox", { title: i.title, opId: i.opId ?? newId() }, true),
      update: (id, p) => call("PATCH", `/inbox/${enc(id)}`, stripUndefined({ title: p.title, done: p.done })),
      remove: async (id) => { await call("DELETE", `/inbox/${enc(id)}`); },
      process: (id, o = {}) => call("POST", `/inbox/${enc(id)}/process`, { ...stripUndefined(o), opId: o.opId ?? newId() }, true),
    },
    // Agenda tidak ikut snapshot (payload kecil): GET /agenda (jendela default) dan GET /agenda?from&to -> { items, available }.
    agenda: {
      available: () => agendaAvailable,
      list: () => agendaRead("/agenda"),
      range: (from, to) => agendaRead(`/agenda?from=${enc(from)}&to=${enc(to)}`),
      create: (i) => call("POST", "/agenda", { ...withKey(i) }, true),
      update: (id, p) => call("PATCH", `/agenda/${enc(id)}`, stripUndefined({ date: p.date, time: p.time, title: p.title, done: p.done })),
      remove: async (id) => { await call("DELETE", `/agenda/${enc(id)}`); },
    },
  };
  return { repos, invalidate };
}
