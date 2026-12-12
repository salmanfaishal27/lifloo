/**
 * Adapter Supabase (SERVER) untuk Goals. Satu Goal domain = baris `goals` + `milestones` + `goal_logs`.
 *  - Status   : Planned|Active|Paused|Done|Cancelled <-> planned|active|paused|done|cancelled; method nilai <-> value.
 *  - Milestone: dibandingkan per id pada update(); id baru/bukan-UUID -> baris baru; yang hilang dari daftar -> DIARSIPKAN.
 *               done <-> done_at (tanggal selesai = doneOn, zona Jakarta); urutan = sort_order.
 *  - Riwayat  : goal_logs hanya ditambah (tidak pernah diubah/dihapus). Dibaca 200 terbaru per goal (terbaru dulu).
 *  - Hapus    : goal diarsipkan (milestone & riwayat tetap di database).
 *  - Tugas    : tautan ke tugas HANYA lewat goal_task_links (notion_page_id) -- belum dipakai UI (adapter tugas = Notion, menyusul).
 *  - Penulisan goal+anak bukan satu transaksi (PostgREST); pada create yang gagal di tengah, goal setengah jadi diarsipkan.
 * Progres goal dihitung di lib/domain/goals.ts, bukan disimpan.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { addedEntries } from "../../domain/diff";
import { todayInJakarta } from "../../domain/time";
import type { Goal, GoalStatus, Milestone } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { isUuid } from "../../uuid";
import {
  archiveRow, assertDate, assertText, asStr, fetchAll, insertIdempotent, jakartaIso, jakartaParts, toNum, toRepoError, updateRow, type Row,
} from "./db";

export const LOG_WINDOW = 200;
export const MAX_MILESTONES = 100;
const STATUS_TO_DB: Record<GoalStatus, string> = { Planned: "planned", Active: "active", Paused: "paused", Done: "done", Cancelled: "cancelled" };
const STATUS_FROM_DB: Record<string, GoalStatus> = { planned: "Planned", active: "Active", paused: "Paused", done: "Done", cancelled: "Cancelled" };
const METHOD_TO_DB = { milestone: "milestone", nilai: "value" } as const;
const MAX_VALUE = 1_000_000_000_000;

function milestoneOf(r: Row): Milestone {
  const m: Milestone = { id: asStr(r.id), title: asStr(r.title), dueDate: asStr(r.due_date), done: !!r.done_at };
  const doneOn = jakartaParts(r.done_at)?.date;
  if (doneOn) m.doneOn = doneOn;
  return m;
}
function goalOf(r: Row, ms: Row[], logs: Row[]): Goal {
  const g: Goal = {
    id: asStr(r.id), name: asStr(r.name), description: asStr(r.description), category: asStr(r.category),
    status: STATUS_FROM_DB[asStr(r.status)] ?? "Planned", dueDate: asStr(r.due_date), method: r.method === "value" ? "nilai" : "milestone",
    milestones: ms.map(milestoneOf), log: logs.map((l): [string, string] => [asStr(l.log_date), asStr(l.text)]),
  };
  const target = toNum(r.target_value, "goals.target_value");
  const current = toNum(r.current_value, "goals.current_value");
  if (target !== undefined) g.target = target;
  if (current !== undefined) g.current = current;
  if (asStr(r.unit)) g.unit = asStr(r.unit);
  if (r.linked_account_id) g.linkedAccountId = asStr(r.linked_account_id);
  return g;
}

function assertNum(v: unknown, field: string, min: number, positive = false): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > MAX_VALUE || (positive && v <= 0)) {
    throw new InvalidInputError(`${field} must be a number ${positive ? "greater than 0" : `of ${min} or more`} (at most ${MAX_VALUE}).`);
  }
  return Math.round(v * 100) / 100;
}
function assertStatus(v: unknown): string {
  const s = typeof v === "string" ? STATUS_TO_DB[v as GoalStatus] : undefined;
  if (!s) throw new InvalidInputError("Status must be Planned, Active, Paused, Done or Cancelled.");
  return s;
}
function assertMethod(v: unknown): string {
  const m = typeof v === "string" ? (METHOD_TO_DB as Record<string, string>)[v] : undefined;
  if (!m) throw new InvalidInputError("Method must be milestone or nilai.");
  return m;
}
function assertLog(v: unknown, today: string): [string, string][] {
  if (!Array.isArray(v) || v.length > LOG_WINDOW + 50) throw new InvalidInputError("Change history is too long.");
  return v.map((e): [string, string] => {
    if (!Array.isArray(e) || e.length !== 2) throw new InvalidInputError("Each history entry must be [date, text].");
    return [assertDate(e[0], "History date", { max: today }) as string, assertText(e[1], "History text", { min: 1, max: 300 })];
  });
}
function assertMilestones(v: unknown): Milestone[] {
  if (!Array.isArray(v) || v.length > MAX_MILESTONES) throw new InvalidInputError(`A goal can have at most ${MAX_MILESTONES} milestones.`);
  return v.map((m: Milestone) => {
    if (!m || typeof m !== "object") throw new InvalidInputError("Invalid milestone.");
    return {
      id: String(m.id ?? ""), title: assertText(m.title, "Milestone name", { min: 1, max: 200 }),
      dueDate: assertDate(m.dueDate ?? "", "Milestone date", { allowEmpty: true }) ?? "", done: !!m.done,
      ...(m.doneOn ? { doneOn: assertDate(m.doneOn, "Done date") as string } : {}),
    };
  });
}

export interface GoalDeps { today?: () => string }

export function createSupabaseGoals(db: SupabaseClient, deps: GoalDeps = {}): Pick<Repositories, "goals"> {
  const today = deps.today ?? (() => todayInJakarta());

  async function children(goalIds: string[] | null): Promise<{ ms: Map<string, Row[]>; logs: Map<string, Row[]> }> {
    const ms = new Map<string, Row[]>(), logs = new Map<string, Row[]>();
    if (goalIds && !goalIds.length) return { ms, logs };
    const [mr, lr] = await Promise.all([
      fetchAll<Row>((a, b) => {
        const q = db.from("milestones").select("*").is("archived_at", null);
        return (goalIds ? q.in("goal_id", goalIds) : q).order("sort_order").order("created_at").order("id").range(a, b);
      }, "milestones.list"),
      fetchAll<Row>((a, b) => {
        const q = db.from("goal_logs").select("*").is("archived_at", null);
        return (goalIds ? q.in("goal_id", goalIds) : q).order("log_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b);
      }, "goal_logs.list"),
    ]);
    for (const r of mr) { const k = asStr(r.goal_id); (ms.get(k) ?? ms.set(k, []).get(k)!).push(r); }
    for (const r of lr) {
      const k = asStr(r.goal_id);
      const l = logs.get(k) ?? logs.set(k, []).get(k)!;
      if (l.length < LOG_WINDOW) l.push(r);
    }
    return { ms, logs };
  }

  async function one(id: string): Promise<Goal> {
    if (!isUuid(id)) throw new NotFoundError("Goal");
    const g = await db.from("goals").select("*").eq("id", id).is("archived_at", null).maybeSingle();
    if (g.error) throw toRepoError(g.error, "goals.get");
    if (!g.data) throw new NotFoundError("Goal");
    const c = await children([id]);
    return goalOf(g.data as Row, c.ms.get(id) ?? [], c.logs.get(id) ?? []);
  }

  function scalarRow(src: Partial<Goal>, full: boolean): Row {
    const set: Row = {};
    if (src.name !== undefined) set.name = assertText(src.name, "Goal name", { min: 1, max: 160 });
    if (src.description !== undefined) set.description = assertText(src.description, "Description", { max: 2000 });
    if (src.category !== undefined) set.category = assertText(src.category, "Category", { max: 80 });
    if (src.status !== undefined) set.status = assertStatus(src.status);
    if (src.dueDate !== undefined) set.due_date = assertDate(src.dueDate, "Target date", { allowEmpty: true });
    if (src.method !== undefined) set.method = assertMethod(src.method);
    if (src.target !== undefined) set.target_value = assertNum(src.target, "Target", 0, true);
    if (src.current !== undefined) set.current_value = assertNum(src.current, "Current value", 0);
    if (src.unit !== undefined) set.unit = assertText(src.unit, "Unit", { max: 20 });
    if (src.linkedAccountId !== undefined) {
      if (src.linkedAccountId !== null && !isUuid(src.linkedAccountId)) throw new InvalidInputError("The linked account was not found.");
      set.linked_account_id = src.linkedAccountId ?? null;
    }
    if (full && (set.name === undefined || set.method === undefined)) throw new InvalidInputError("Goal name and method are required.");
    if (set.method === "value" && set.target_value === undefined && full) throw new InvalidInputError("A measured goal needs a target value.");
    return set;
  }

  async function syncMilestones(goalId: string, incoming: Milestone[]): Promise<void> {
    const cur = await fetchAll<Row>((a, b) =>
      db.from("milestones").select("*").eq("goal_id", goalId).is("archived_at", null).order("sort_order").order("created_at").order("id").range(a, b), "milestones.sync");
    const byId = new Map(cur.map((r) => [asStr(r.id), r]));
    const keep = new Set<string>();
    const inserts: Row[] = [];
    for (const [i, m] of incoming.entries()) {
      const doneAt = m.done ? jakartaIso(m.doneOn ?? today()) : null;
      const ex = isUuid(m.id) ? byId.get(m.id) : undefined;
      if (!ex) { inserts.push({ goal_id: goalId, title: m.title, due_date: m.dueDate || null, done_at: doneAt, sort_order: i }); continue; }
      keep.add(m.id);
      const set: Row = {};
      if (ex.title !== m.title) set.title = m.title;
      if ((ex.due_date ?? "") !== m.dueDate) set.due_date = m.dueDate || null;
      if (ex.sort_order !== i) set.sort_order = i;
      const exDone = jakartaParts(ex.done_at)?.date;
      if (!m.done) { if (ex.done_at) set.done_at = null; }
      else {
        const want = m.doneOn ?? exDone ?? today();
        if (!ex.done_at || exDone !== want) set.done_at = jakartaIso(want);
      }
      if (Object.keys(set).length) {
        const r = await db.from("milestones").update(set).eq("id", m.id).select("id");
        if (r.error) throw toRepoError(r.error, "milestones.update");
      }
    }
    for (const [id] of byId) if (!keep.has(id)) await archiveRow(db, "milestones", id);
    if (inserts.length) {
      const r = await db.from("milestones").insert(inserts);
      if (r.error) throw toRepoError(r.error, "milestones.insert");
    }
  }

  async function appendLog(goalId: string, incoming: [string, string][]): Promise<void> {
    const cur = await db.from("goal_logs").select("log_date,text").eq("goal_id", goalId).is("archived_at", null)
      .order("log_date", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(LOG_WINDOW);
    if (cur.error) throw toRepoError(cur.error, "goal_logs.list");
    const old = ((cur.data as Row[] | null) ?? []).map((r): [string, string] => [asStr(r.log_date), asStr(r.text)]);
    const added = addedEntries(old, incoming.slice(0, LOG_WINDOW));
    if (!added.length) return;
    // Entri paling lama diinsert lebih dulu agar urutan created_at benar (terbaru tampil di atas).
    const rows = [...added].reverse().map(([d, t]) => ({ goal_id: goalId, log_date: d, text: t }));
    const r = await db.from("goal_logs").insert(rows);
    if (r.error) throw toRepoError(r.error, "goal_logs.insert");
  }

  const goals: Repositories["goals"] = {
    async list() {
      const rows = await fetchAll<Row>((a, b) => db.from("goals").select("*").is("archived_at", null).order("created_at").order("id").range(a, b), "goals.list");
      const c = await children(rows.length ? rows.map((r) => asStr(r.id)) : []);
      return rows.map((r) => goalOf(r, c.ms.get(asStr(r.id)) ?? [], c.logs.get(asStr(r.id)) ?? []));
    },
    async create(input) {
      const row = scalarRow(input, true);
      const ms = assertMilestones(input.milestones ?? []);
      const log = assertLog(input.log ?? [], today());
      const sameGoal = (ex: Row) => ex.name === row.name && ex.method === row.method;
      const created = await insertIdempotent(db, "goals", row, input.opId, sameGoal);
      const id = asStr(created.id);
      try {
        // Replay idempoten: goal sudah ada dan lengkap -> jangan mengisi anak lagi.
        const existing = await children([id]);
        if (!(existing.ms.get(id)?.length) && !(existing.logs.get(id)?.length)) {
          if (ms.length) await syncMilestones(id, ms);
          if (log.length) await appendLog(id, log);
        }
      } catch (e) {
        await archiveRow(db, "goals", id);
        throw e;
      }
      return one(id);
    },
    async update(id, patch) {
      if (!isUuid(id)) throw new NotFoundError("Goal");
      const set = scalarRow(patch, false);
      const ms = patch.milestones !== undefined ? assertMilestones(patch.milestones) : undefined;
      const log = patch.log !== undefined ? assertLog(patch.log, today()) : undefined;
      await updateRow(db, "goals", id, set, "Goal");
      if (ms) await syncMilestones(id, ms);
      if (log) await appendLog(id, log);
      return one(id);
    },
    async remove(id) {
      await archiveRow(db, "goals", id);
    },
  };
  return { goals };
}
