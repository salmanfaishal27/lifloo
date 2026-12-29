/**
 * Klien Supabase PALSU untuk tes (bukan PostgREST asli). Meniru bagian kecil yang dipakai adapter:
 * select/insert/update dengan eq/neq/is/in/order/range/limit/single/maybeSingle, rpc(record_transfer,
 * archive_transfer), default kolom, batas 1000 baris PostgREST, dan beberapa constraint database
 * (unik, CHECK, validasi lintas tabel) beserta kode error Postgres.
 *
 * YANG TIDAK DIBUKTIKAN OLEH FAKE INI (harus diuji di Supabase nyata): RLS dengan JWT nyata, grants,
 * perilaku PostgREST/RPC sebenarnya, trigger/constraint selain yang ditiru di sini, performa.
 * Perilaku SQL yang sebenarnya diuji di supabase/tests (PGlite).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { billNextDue, taskNextDue } from "../domain/tasks";
import type { Bill, Recurrence } from "../domain/types";

type Row = Record<string, unknown>;
type Err = { code: string; message: string } | null;
type Result = { data: unknown; error: Err };

export interface FakeOptions {
  /** Paksa error pada operasi tertentu, mis. { "transactions.insert": { code: "XX000", message: "boom relation x" } } */
  failOn?: Record<string, { code: string; message: string }>;
  /** "Hari ini" (Asia/Jakarta) untuk RPC tiruan (complete_task, pay_bill). Default 2026-12-13. */
  today?: string;
  /** Nama tabel yang dianggap BELUM ADA (migrasi belum diterapkan): select/insert/update memberi PGRST205, rpc memberi PGRST202. */
  missingTables?: string[];
  /** Kolom yang dianggap BELUM ADA per tabel (migrasi belum diterapkan), mis. { habits: ["goal_id"] }: insert/update yang menyentuhnya memberi PGRST204. */
  missingColumns?: Record<string, string[]>;
}
export const FAKE_USER = "11111111-1111-4111-8111-111111111111";

export function createFakeSupabase(opts: FakeOptions = {}) {
  const tables: Record<string, Row[]> = {};
  const calls: string[] = [];
  /** Isi mentah semua insert/update dari adapter (untuk memastikan owner_id tidak pernah dikirim klien). */
  const writes: { table: string; op: string; payload: unknown }[] = [];
  let counter = 0;
  let clock = Date.UTC(2026, 11, 1);
  const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
  const tbl = (n: string): Row[] => (tables[n] ??= []);
  const lc = (v: unknown) => String(v ?? "").toLowerCase();
  const err = (code: string, message: string): Err => ({ code, message });
  const active = (r: Row) => !r.archived_at;

  const defaults: Record<string, () => Row> = {
    accounts: () => ({ purpose: "other", opening_balance: 0, sort_order: 0 }),
    categories: () => ({ parent_id: null, sort_order: 0, is_essential: false, is_fixed: false, is_debt: false }),
    bills: () => ({ is_subscription: false, paid: false, paid_on: null, category_id: null }),
    transactions: () => ({ note: "", category_id: null, transfer_group_id: null, transfer_direction: null, debt_id: null, savings_goal_id: null }),
    budgets: () => ({}),
    debts: () => ({ direction: "owed_by_me", installment_amount: null, installment_count: null, due_day: null, start_date: null, status: "active" }),
    savings_goals: () => ({ target_date: null, account_id: null }),
    app_settings: () => ({}),
    habits: () => ({ target: "", days: [0, 1, 2, 3, 4, 5, 6], kind: "build" }),
    habit_checkins: () => ({ note: "", checked_at: new Date(clock).toISOString() }),
    goals: () => ({ description: "", category: "", status: "planned", due_date: null, target_value: null, current_value: null, unit: "", linked_account_id: null }),
    milestones: () => ({ due_date: null, done_at: null, sort_order: 0 }),
    goal_logs: () => ({}),
    journal_entries: () => ({ title: "", mood: 0, tags: [] }),
    assets: () => ({ bought_on: null, price: null, warranty_until: null, next_service_date: null, next_service_title: "", estimated_value: null }),
    health_logs: () => ({ unit: "", label: "" }),
    tasks: () => ({ description: "", status: "not_started", priority: "medium", area: "", start_date: null, due_date: null, goal_id: null, completed_at: null,
      recur_freq: "none", recur_interval: 1, recur_days: null, recur_until: null, recur_source_id: null }),
    task_subtasks: () => ({ done: false, sort_order: 0 }),
    inbox_items: () => ({ done: false, processed_task_id: null }),
    agenda_items: () => ({ item_time: null, done: false }),
  };
  const todayStr = opts.today ?? "2026-12-13";
  /** id penerus tagihan (di database: md5 turunan); di fake cukup id valid yang deterministik. */
  const nextBillIdOf = (id: string) => `bbbbbbbb${id.slice(8)}`;

  /** Trigger tasks_sync_status: completed_at mengikuti status. */
  function trigger(table: string, row: Row) {
    if (table === "tasks") row.completed_at = row.status === "done" ? (row.completed_at ?? `${todayStr}T05:00:00.000Z`) : null;
  }

  /** Constraint & trigger yang ditiru. Mengembalikan error Postgres atau null. */
  function checkInsert(table: string, row: Row, selfIndex: number): Err {
    const others = tbl(table).filter((_, i) => i !== selfIndex);
    if (others.some((o) => o.id === row.id)) return err("23505", `duplicate key ${table}_pkey`);
    if (table === "habits") {
      const days = row.days as number[];
      if (!row.name || String(row.name).trim().length < 1 || String(row.name).length > 120) return err("23514", "check habits name");
      if (!Array.isArray(days) || days.length < 1 || days.length > 7 || days.some((d) => d < 0 || d > 6)) return err("23514", "check habits days");
      if (row.kind !== "build" && row.kind !== "reduce") return err("23514", "check habits kind");
      if (row.goal_id && !tbl("goals").some((g) => g.id === row.goal_id && g.owner_id === row.owner_id)) return err("23503", "habits_goal_owner_fk");
    }
    if (table === "habit_checkins") {
      if (!tbl("habits").some((h) => h.id === row.habit_id)) return err("23503", "habit");
      if (String(row.note ?? "").length > 500) return err("23514", "check note");
      if (others.some((o) => o.habit_id === row.habit_id && o.checkin_date === row.checkin_date)) return err("23505", "duplicate key habit_checkin_unique");
    }
    if (table === "goals") {
      if (!row.name || String(row.name).trim().length < 1) return err("23514", "check goals name");
      if (!["planned", "active", "paused", "done", "cancelled"].includes(String(row.status))) return err("23514", "check goals status");
      if (row.method !== "milestone" && row.method !== "value") return err("23514", "check goals method");
      if (row.method === "value" && (row.target_value === null || row.target_value === undefined)) return err("23514", "goals_value_needs_target");
      if (row.target_value !== null && row.target_value !== undefined && !(Number(row.target_value) > 0)) return err("23514", "check target");
      if (row.current_value !== null && row.current_value !== undefined && Number(row.current_value) < 0) return err("23514", "check current");
      if (row.linked_account_id && !tbl("accounts").some((a) => a.id === row.linked_account_id)) return err("23503", "account");
    }
    if (table === "milestones" || table === "goal_logs") {
      if (!tbl("goals").some((g) => g.id === row.goal_id)) return err("23503", "goal");
      if (!String(table === "milestones" ? row.title : row.text ?? "").trim()) return err("23514", "check text");
    }
    if (table === "journal_entries") {
      if (!String(row.body ?? "").trim()) return err("23514", "check journal body");
      if (!(Number(row.mood) >= 0 && Number(row.mood) <= 5)) return err("23514", "check mood");
    }
    if (table === "assets") {
      if (!row.name || String(row.name).trim().length < 1) return err("23514", "check assets name");
      if ((row.price !== null && Number(row.price) < 0) || (row.estimated_value !== null && Number(row.estimated_value) < 0)) return err("23514", "check price");
    }
    if (table === "health_logs") {
      if (!["weight", "sleep", "water", "exercise"].includes(String(row.kind))) return err("23514", "check kind");
      if (!(Number(row.value) >= 0)) return err("23514", "check value");
    }
    if (table === "accounts") {
      if (!row.name || String(row.name).trim().length < 1 || String(row.name).length > 80) return err("23514", "check accounts name");
      if (active(row) && others.some((o) => active(o) && o.owner_id === row.owner_id && lc(o.name) === lc(row.name))) return err("23505", "duplicate key accounts_name_active");
    }
    if (table === "categories") {
      if (active(row) && others.some((o) => active(o) && o.owner_id === row.owner_id && o.kind === row.kind && lc(o.name) === lc(row.name) && (o.parent_id ?? null) === (row.parent_id ?? null))) return err("23505", "duplicate key categories_name_active");
      if (row.parent_id) {
        const p = tbl("categories").find((c) => c.id === row.parent_id);
        if (!p) return err("23503", "parent");
        if (p.parent_id) return err("23514", "one level");
        if (p.kind !== row.kind) return err("23514", "kind");
      }
    }
    if (table === "budgets") {
      if (Number(row.amount) < 0) return err("23514", "check amount");
      const c = tbl("categories").find((x) => x.id === row.category_id);
      if (!c || c.kind !== "expense") return err("23514", "expense only");
      if (active(row) && others.some((o) => active(o) && o.period === row.period && o.category_id === row.category_id)) return err("23505", "duplicate key budgets_unique_active");
    }
    if (table === "transactions") {
      if (!(Number(row.amount) > 0 && Number(row.amount) <= 1e12)) return err("23514", "check amount");
      if (others.some((o) => o.id === row.id)) return err("23505", "duplicate key transactions_pkey");
      const a = tbl("accounts").find((x) => x.id === row.account_id);
      if (!a) return err("23503", "account");
      if (a.archived_at && selfIndex < 0) return err("23514", "archived account");
      // tx_debt_only_expense, tx_savings_only_transfer_in + trigger tx_links_validate + FK lintas-owner (migrasi 3, 13)
      if (row.debt_id && (row.type !== "expense" || !tbl("debts").some((d) => d.id === row.debt_id && d.owner_id === row.owner_id))) return err(row.type !== "expense" ? "23514" : "23503", "debt link");
      if (row.savings_goal_id) {
        if (row.type !== "transfer" || row.transfer_direction !== "in") return err("23514", "tx_savings_only_transfer_in");
        const g = tbl("savings_goals").find((x) => x.id === row.savings_goal_id && x.owner_id === row.owner_id);
        if (!g) return err("23503", "savings goal");
        if (g.account_id !== row.account_id) return err("23514", "contribution must go to the linked account");
      }
      if (row.type === "transfer") {
        if (others.some((o) => o.transfer_group_id === row.transfer_group_id && o.transfer_direction === row.transfer_direction)) return err("23505", "duplicate key tx_transfer_leg");
      } else {
        const c = tbl("categories").find((x) => x.id === row.category_id);
        if (!c || c.kind !== row.type) return err("23514", "category kind");
      }
    }
    if (table === "debts") {
      if (!row.name || String(row.name).trim().length < 1 || String(row.name).length > 120) return err("23514", "check debts name");
      if (!(Number(row.principal) > 0)) return err("23514", "check debts principal");
      if (row.installment_amount !== null && !(Number(row.installment_amount) > 0)) return err("23514", "check installment_amount");
      if (row.installment_count !== null && !(Number(row.installment_count) > 0)) return err("23514", "check installment_count");
      if (row.due_day !== null && !(Number(row.due_day) >= 1 && Number(row.due_day) <= 31)) return err("23514", "check due_day");
      if (!["active", "paid_off"].includes(String(row.status))) return err("23514", "check status");
    }
    if (table === "savings_goals") {
      if (!row.name || String(row.name).trim().length < 1 || String(row.name).length > 120) return err("23514", "check savings name");
      if (!(Number(row.target_amount) > 0)) return err("23514", "check target_amount");
      if (row.account_id && !tbl("accounts").some((a) => a.id === row.account_id)) return err("23503", "account");
    }
    if (table === "bills") {
      if (!(Number(row.amount) > 0)) return err("23514", "check amount");
      if (Boolean(row.paid) !== Boolean(row.paid_on)) return err("23514", "bills_paid_consistent");
    }
    if (table === "app_settings") {
      if (others.some((o) => o.owner_id === row.owner_id && o.key === row.key)) return err("23505", "duplicate key app_settings");
    }
    if (table === "tasks") {
      const t = String(row.title ?? "").trim();
      if (t.length < 1 || String(row.title).length > 200) return err("23514", "check tasks title");
      if (!["not_started", "in_progress", "done"].includes(String(row.status))) return err("23514", "check tasks status");
      if (!["high", "medium", "low"].includes(String(row.priority))) return err("23514", "check tasks priority");
      if (String(row.description ?? "").length > 4000 || String(row.area ?? "").length > 60) return err("23514", "check tasks length");
      if (row.start_date && row.due_date && String(row.start_date) > String(row.due_date)) return err("23514", "tasks_dates_order");
      if (row.recur_freq !== "none" && !row.due_date) return err("23514", "tasks_recur_needs_due");
      if (!["none", "daily", "weekly", "monthly"].includes(String(row.recur_freq))) return err("23514", "check recur_freq");
      if (Number(row.recur_interval) < 1 || Number(row.recur_interval) > 365) return err("23514", "check recur_interval");
      if (row.recur_days && (row.recur_freq !== "weekly" || row.recur_interval !== 1)) return err("23514", "tasks_recur_days_weekly");
      if (row.recur_until && (row.recur_freq === "none" || String(row.recur_until) < String(row.due_date))) return err("23514", "tasks_recur_until_ok");
      if (row.goal_id && !tbl("goals").some((g) => g.id === row.goal_id)) return err("23503", "goal");
      if (row.recur_source_id && others.some((o) => o.recur_source_id === row.recur_source_id)) return err("23505", "duplicate key tasks_recur_source_unique");
    }
    if (table === "task_subtasks") {
      if (!tbl("tasks").some((x) => x.id === row.task_id)) return err("23503", "task");
      const t = String(row.title ?? "").trim();
      if (t.length < 1 || String(row.title).length > 200) return err("23514", "check subtask title");
    }
    if (table === "inbox_items") {
      const t = String(row.title ?? "").trim();
      if (t.length < 1 || String(row.title).length > 300) return err("23514", "check inbox title");
      if (row.processed_task_id && !row.done) return err("23514", "inbox_processed_implies_done");
    }
    return null;
  }

  /** Tiruan view v_account_balances: saldo awal + transaksi aktif (transfer in/out). */
  function balanceView(): Row[] {
    return tbl("accounts").map((a) => {
      let bal = Number(a.opening_balance ?? 0);
      for (const t of tbl("transactions")) {
        if (t.account_id !== a.id || t.archived_at) continue;
        const amt = Number(t.amount);
        if (t.type === "income" || (t.type === "transfer" && t.transfer_direction === "in")) bal += amt;
        else bal -= amt;
      }
      return { account_id: a.id, owner_id: a.owner_id, name: a.name, balance: bal };
    });
  }

  /** Tiruan v_debt_progress / v_savings_progress (hanya utang/target aktif; transaksi aktif sesuai jenis). */
  function debtView(): Row[] {
    return tbl("debts").filter((d) => !d.archived_at).map((d) => {
      const paid = tbl("transactions").filter((t) => t.debt_id === d.id && !t.archived_at && t.type === "expense").reduce((x, t) => x + Number(t.amount), 0);
      return { debt_id: d.id, owner_id: d.owner_id, name: d.name, principal: d.principal, paid, remaining: Number(d.principal) - paid };
    });
  }
  function savingsView(): Row[] {
    return tbl("savings_goals").filter((g) => !g.archived_at).map((g) => {
      const saved = tbl("transactions").filter((t) => t.savings_goal_id === g.id && !t.archived_at && t.type === "transfer" && t.transfer_direction === "in").reduce((x, t) => x + Number(t.amount), 0);
      return { savings_goal_id: g.id, owner_id: g.owner_id, name: g.name, target_amount: g.target_amount, saved };
    });
  }

  /** Tiruan view v_bill_reminders (hari menurut `today`). */
  function reminderView(): Row[] {
    return tbl("bills").filter((b) => !b.archived_at && !b.paid).map((b) => {
      const days = Math.round((Date.parse(String(b.due_date)) - Date.parse(todayStr)) / 864e5);
      return { bill_id: b.id, owner_id: b.owner_id, name: b.name, amount: b.amount, due_date: b.due_date, frequency: b.frequency, is_subscription: b.is_subscription,
        days_until: days, state: days < 0 ? "overdue" : days === 0 ? "today" : days <= 7 ? "soon" : "upcoming" };
    });
  }

  class Q implements PromiseLike<Result> {
    private op: "select" | "insert" | "update" | "delete" = "select";
    private filters: ((r: Row) => boolean)[] = [];
    private orders: { col: string; asc: boolean }[] = [];
    private rng: [number, number] | null = null;
    private lim: number | null = null;
    private payload: Row | Row[] | null = null;
    private returning = false;
    private mode: "many" | "single" | "maybe" = "many";
    constructor(private table: string) {}

    select() { if (this.op !== "select") this.returning = true; return this; }
    insert(p: Row | Row[]) { this.op = "insert"; this.payload = p; return this; }
    update(p: Row) { this.op = "update"; this.payload = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
    neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
    is(c: string, v: null) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
    gte(c: string, v: unknown) { this.filters.push((r) => (r[c] as string | number) >= (v as string | number)); return this; }
    gt(c: string, v: unknown) { this.filters.push((r) => (r[c] as string | number) > (v as string | number)); return this; }
    lt(c: string, v: unknown) { this.filters.push((r) => (r[c] as string | number) < (v as string | number)); return this; }
    lte(c: string, v: unknown) { this.filters.push((r) => (r[c] as string | number) <= (v as string | number)); return this; }
    /** Hanya pola "%teks%" dengan escape \\ (yang dipakai adapter). */
    ilike(c: string, p: string) { const s = lc(p.slice(1, -1).replace(/\\(.)/g, "$1")); this.filters.push((r) => lc(r[c]).includes(s)); return this; }
    /** Daftar OR sederhana "col.op.val,..." dengan op is/eq/neq/gt/gte/lt/lte. */
    or(expr: string) {
      const conds = expr.split(",").map((p) => {
        const [c, op, ...v] = p.split(".");
        const val = v.join(".");
        return (r: Row) => {
          const x = r[c];
          switch (op) {
            case "is": return val === "null" ? (x ?? null) === null : String(x) === val;
            case "eq": return String(x) === val;
            case "neq": return String(x) !== val;
            case "gte": return String(x ?? "") >= val;
            case "gt": return String(x ?? "") > val;
            case "lte": return String(x ?? "") <= val;
            case "lt": return String(x ?? "") < val;
            default: return false;
          }
        };
      });
      this.filters.push((r) => conds.some((f) => f(r)));
      return this;
    }
    in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
    order(col: string, o?: { ascending?: boolean }) { this.orders.push({ col, asc: o?.ascending !== false }); return this; }
    range(a: number, b: number) { this.rng = [a, b]; return this; }
    limit(n: number) { this.lim = n; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    then<T1 = Result, T2 = never>(f?: ((v: Result) => T1 | PromiseLike<T1>) | null, r?: ((e: unknown) => T2 | PromiseLike<T2>) | null) {
      return Promise.resolve().then(() => this.run()).then(f, r);
    }

    private shape(rows: Row[]): Result {
      const out = rows.map((r) => ({ ...r }));
      if (this.mode === "many") return { data: out, error: null };
      if (this.mode === "single") return out.length === 1 ? { data: out[0], error: null } : { data: null, error: err("PGRST116", "single row expected") };
      if (out.length > 1) return { data: null, error: err("PGRST116", "multiple rows") };
      return { data: out[0] ?? null, error: null };
    }

    private run(): Result {
      calls.push(`${this.table}.${this.op}`);
      const forced = opts.failOn?.[`${this.table}.${this.op}`];
      if (forced) return { data: null, error: forced };
      if (opts.missingTables?.includes(this.table)) return { data: null, error: err("PGRST205", `Could not find the table 'public.${this.table}' in the schema cache`) };
      if (this.op !== "select" && opts.missingColumns?.[this.table]) {
        const keys = (Array.isArray(this.payload) ? (this.payload as Row[]) : [this.payload as Row]).flatMap((p) => Object.keys(p ?? {}));
        const col = opts.missingColumns[this.table].find((c) => keys.includes(c));
        if (col) return { data: null, error: err("PGRST204", `Could not find the '${col}' column of '${this.table}' in the schema cache`) };
      }
      if (this.op !== "select") writes.push({ table: this.table, op: this.op, payload: this.payload });
      const visible = (r: Row) => r.owner_id === FAKE_USER && this.filters.every((f) => f(r));
      if (this.op === "select") {
        let rows = (this.table === "v_account_balances" ? balanceView() : this.table === "v_bill_reminders" ? reminderView() : this.table === "v_debt_progress" ? debtView() : this.table === "v_savings_progress" ? savingsView() : tbl(this.table)).filter(visible);
        for (const o of [...this.orders].reverse()) {
          rows = [...rows].sort((a, b) => {
            const x = a[o.col], y = b[o.col];
            const c = x === y ? 0 : (x as number | string) < (y as number | string) ? -1 : 1;
            return o.asc ? c : -c;
          });
        }
        const [from, to] = this.rng ?? [0, 999]; // max_rows PostgREST = 1000
        rows = rows.slice(from, Math.min(to, from + 999) + 1);
        if (this.lim !== null) rows = rows.slice(0, this.lim);
        return this.shape(rows);
      }
      if (this.op === "insert") {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
        const made: Row[] = [];
        // semua-atau-tidak-sama-sekali (satu pernyataan)
        const snapshot = tbl(this.table).length;
        for (const p of list) {
          const row: Row = {
            id: uuid(), owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), updated_at: `${todayStr}T05:00:00.000Z`, archived_at: null,
            ...defaults[this.table]?.(), ...p,
          };
          trigger(this.table, row);
          const e = checkInsert(this.table, row, -1);
          if (e) { tbl(this.table).length = snapshot; return { data: null, error: e }; }
          tbl(this.table).push(row);
          made.push(row);
        }
        return this.returning ? this.shape(made) : { data: null, error: null };
      }
      if (this.op === "delete") {
        const gone = tbl(this.table).filter(visible);
        tables[this.table] = tbl(this.table).filter((r) => !gone.includes(r));
        return { data: null, error: null };
      }
      // update
      const rows = tbl(this.table).filter(visible);
      const patch = this.payload as Row;
      const backup = rows.map((r) => ({ ...r }));
      for (const r of rows) {
        Object.assign(r, patch, { updated_at: `${todayStr}T05:00:00.000Z` });
        trigger(this.table, r);
        const e = checkInsert(this.table, r, tbl(this.table).indexOf(r));
        if (e) { rows.forEach((x, i) => Object.assign(x, backup[i])); return { data: null, error: e }; }
      }
      return this.returning ? this.shape(rows) : { data: null, error: null };
    }
  }

  function rpc(name: string, a: Row): Promise<Result> {
    calls.push(`rpc.${name}`);
    const forced = opts.failOn?.[`rpc.${name}`];
    if (forced) return Promise.resolve({ data: null, error: forced });
    const tx = tbl("transactions");
    if (name === "record_transfer") {
      const g = a.p_op_id as string;
      const out = tx.find((r) => r.transfer_group_id === g && r.transfer_direction === "out");
      if (out) {
        const inn = tx.find((r) => r.transfer_group_id === g && r.transfer_direction === "in");
        if (out.archived_at) return Promise.resolve({ data: null, error: err("55000", "archived") });
        if (out.account_id === a.p_from && inn?.account_id === a.p_to && out.amount === a.p_amount && (inn?.savings_goal_id ?? null) === (a.p_savings_goal_id ?? null)) return Promise.resolve({ data: g, error: null });
        return Promise.resolve({ data: null, error: err("23505", "key reused") });
      }
      if (!(Number(a.p_amount) > 0) || a.p_from === a.p_to || !a.p_from || !a.p_to) return Promise.resolve({ data: null, error: err("23514", "bad transfer") });
      if (!a.p_date) return Promise.resolve({ data: null, error: err("22004", "date") });
      const base = { type: "transfer", amount: a.p_amount, tx_date: a.p_date, note: (a.p_note as string) ?? "", transfer_group_id: g };
      const before = tx.length;
      for (const [dir, acc] of [["out", a.p_from], ["in", a.p_to]] as const) {
        const row: Row = { id: uuid(), owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), archived_at: null, ...defaults.transactions(), ...base, account_id: acc, transfer_direction: dir, ...(dir === "in" && a.p_savings_goal_id ? { savings_goal_id: a.p_savings_goal_id } : {}) };
        const e = checkInsert("transactions", row, -1);
        if (e) { tx.length = before; return Promise.resolve({ data: null, error: e }); }
        tx.push(row);
      }
      return Promise.resolve({ data: g, error: null });
    }
    if (name === "archive_transfer") {
      const rows = tx.filter((r) => r.transfer_group_id === a.p_group && !r.archived_at);
      if (!rows.length) return Promise.resolve({ data: null, error: err("P0002", "none") });
      rows.forEach((r) => (r.archived_at = new Date().toISOString()));
      return Promise.resolve({ data: rows.length, error: null });
    }
    const R = (data: unknown): Promise<Result> => Promise.resolve({ data, error: null });
    const E = (code: string, message: string): Promise<Result> => Promise.resolve({ data: null, error: err(code, message) });
    const mine = (r: Row) => r.owner_id === FAKE_USER;
    const missing = (opts.missingTables ?? []);
    if (["complete_task", "process_inbox_item"].includes(name) && (missing.includes("tasks") || missing.includes("inbox_items"))) return E("PGRST202", "Could not find the function in the schema cache");
    if (name === "recategorize_transactions") {
      // Tiruan fungsi migrasi 14 (perilaku SQL nyata diuji di supabase/tests lewat PGlite).
      if (missing.includes("__recategorize_rpc")) return E("PGRST202", "Could not find the function in the schema cache");
      const ids = a.p_ids as string[] | null;
      if (!a.p_from_category || !a.p_to_category || !ids) return E("22004", "null");
      if (ids.length > 200) return E("22023", "too many");
      if (a.p_from_category === a.p_to_category) return E("22023", "same");
      const cats = tbl("categories").filter(mine);
      const from = cats.find((c) => c.id === a.p_from_category);
      if (!from || from.kind !== "expense" || from.parent_id || lc(from.name).trim() !== "uncategorized") return E("22023", "from");
      const to = cats.find((c) => c.id === a.p_to_category);
      if (!to) return E("23503", "to");
      if (to.kind !== "expense" || to.archived_at) return E("23514", "to kind");
      let n = 0;
      for (const r of tx) if (ids.includes(String(r.id)) && mine(r) && r.category_id === from.id && r.type === "expense" && !r.archived_at) { r.category_id = to.id; n++; }
      return R(n);
    }
    if (["pay_bill", "unpay_bill"].includes(name) && missing.includes("__bill_rpc")) return E("PGRST202", "Could not find the function in the schema cache");

    /* Tiruan RPC migrasi 13. Perilaku SQL SEBENARNYA diuji di supabase/tests (PGlite); ini hanya agar adapter/API/UI-logic dapat diuji. */
    if (name === "complete_task") {
      const tasks = tbl("tasks");
      const t = tasks.find((r) => r.id === a.p_task_id && mine(r));
      if (!t) return E("23503", "task");
      if (t.archived_at) return E("55000", "archived");
      if (t.status !== "done") { t.status = "done"; trigger("tasks", t); }
      const had = tasks.find((r) => r.recur_source_id === t.id);
      if (had) return R({ task_id: t.id, completed: true, next_task_id: had.id, created: false });
      if (t.recur_freq === "none") return R({ task_id: t.id, completed: true, next_task_id: null, created: false });
      const rec: Recurrence = { freq: t.recur_freq as Recurrence["freq"], interval: Number(t.recur_interval), ...(t.recur_days ? { days: t.recur_days as number[] } : {}) };
      const due = taskNextDue(rec, String(t.due_date), todayStr);
      if (!due || (t.recur_until && due > String(t.recur_until))) return R({ task_id: t.id, completed: true, next_task_id: null, created: false });
      if (tasks.some((r) => r.id === a.p_op_id)) return E("23505", "key reused");
      const shift = Math.round((Date.parse(due) - Date.parse(String(t.due_date))) / 864e5);
      const start = t.start_date ? new Date(Date.parse(String(t.start_date)) + shift * 864e5).toISOString().slice(0, 10) : null;
      const row: Row = { id: a.p_op_id, owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), updated_at: `${todayStr}T05:00:00.000Z`, archived_at: null,
        ...defaults.tasks(), title: t.title, description: t.description, priority: t.priority, area: t.area, start_date: start, due_date: due, goal_id: t.goal_id,
        recur_freq: t.recur_freq, recur_interval: t.recur_interval, recur_days: t.recur_days, recur_until: t.recur_until, recur_source_id: t.id };
      tasks.push(row);
      tbl("task_subtasks").filter((x) => x.task_id === t.id && !x.archived_at).forEach((x) => tbl("task_subtasks").push({ ...x, id: uuid(), task_id: row.id, done: false }));
      return R({ task_id: t.id, completed: true, next_task_id: row.id, created: true });
    }
    if (name === "process_inbox_item") {
      const i = tbl("inbox_items").find((r) => r.id === a.p_inbox_id && mine(r));
      if (!i) return E("23503", "inbox");
      if (i.processed_task_id) return R({ inbox_id: i.id, task_id: i.processed_task_id, created: false });
      if (i.archived_at) return E("55000", "archived");
      if (tbl("tasks").some((r) => r.id === a.p_op_id)) return E("23505", "key reused");
      const row: Row = { id: a.p_op_id, owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), updated_at: `${todayStr}T05:00:00.000Z`, archived_at: null,
        ...defaults.tasks(), title: i.title, priority: a.p_priority ?? "medium", due_date: a.p_due_date ?? null, area: a.p_area ?? "" };
      const e = checkInsert("tasks", row, -1);
      if (e) return Promise.resolve({ data: null, error: e });
      tbl("tasks").push(row);
      i.done = true; i.processed_task_id = row.id;
      return R({ inbox_id: i.id, task_id: row.id, created: true });
    }
    if (name === "pay_bill") {
      const bills = tbl("bills");
      const b = bills.find((r) => r.id === a.p_bill_id && mine(r));
      if (!b) return E("23503", "bill");
      const nextId = nextBillIdOf(String(b.id));
      const ex = tx.find((r) => r.id === a.p_op_id);
      if (ex) {
        if (ex.bill_id !== a.p_bill_id || ex.account_id !== a.p_account_id) return E("23505", "key reused");
        if (ex.archived_at) return E("55000", "archived");
        return R({ bill_id: b.id, transaction_id: ex.id, created: false, next_bill_id: bills.find((r) => r.id === nextId)?.id ?? null });
      }
      if (b.archived_at || b.paid) return E("55000", "paid");
      if (!b.category_id) return E("23514", "no category");
      const paidOn = (a.p_paid_on as string | null) ?? todayStr;
      const row: Row = { id: a.p_op_id, owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), archived_at: null, ...defaults.transactions(),
        tx_date: paidOn, type: "expense", account_id: a.p_account_id, category_id: b.category_id, amount: b.amount, note: `Bill: ${b.name}`, bill_id: b.id };
      const e = checkInsert("transactions", row, -1);
      if (e) return Promise.resolve({ data: null, error: e });
      tx.push(row);
      b.paid = true; b.paid_on = paidOn;
      let next: string | null = null;
      const freq = ({ once: "One-time", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" } as Record<string, Bill["frequency"]>)[String(b.frequency)];
      const due = freq ? billNextDue(freq, String(b.due_date)) : null;
      if (due) {
        const ex2 = bills.find((r) => r.id === nextId);
        if (ex2) { if (ex2.archived_at && !ex2.paid) Object.assign(ex2, { archived_at: null, due_date: due, name: b.name, amount: b.amount }); }
        else bills.push({ id: nextId, owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), updated_at: `${todayStr}T05:00:00.000Z`, archived_at: null, ...defaults.bills(),
          name: b.name, amount: b.amount, due_date: due, frequency: b.frequency, is_subscription: b.is_subscription, paid: false, paid_on: null, category_id: b.category_id });
        next = nextId;
      }
      return R({ bill_id: b.id, transaction_id: a.p_op_id, created: true, next_bill_id: next });
    }
    if (name === "unpay_bill") {
      const bills = tbl("bills");
      const b = bills.find((r) => r.id === a.p_bill_id && mine(r));
      if (!b) return E("23503", "bill");
      if (b.archived_at) return E("55000", "archived");
      if (!b.paid) return R({ bill_id: b.id, transaction_id: null, undone: false, next_bill_id: null, next_archived: false });
      let archivedNext = false;
      const n = bills.find((r) => r.id === nextBillIdOf(String(b.id)));
      if (n && !n.archived_at) {
        const freq = ({ once: "One-time", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" } as Record<string, Bill["frequency"]>)[String(b.frequency)];
        if (n.paid || tx.some((r) => r.bill_id === n.id && !r.archived_at) || n.name !== b.name || n.amount !== b.amount || n.due_date !== billNextDue(freq, String(b.due_date))) return E("55006", "successor in use");
        n.archived_at = new Date().toISOString(); archivedNext = true;
      }
      const paidTx = tx.filter((r) => r.bill_id === b.id && !r.archived_at);
      paidTx.forEach((r) => (r.archived_at = new Date().toISOString()));
      b.paid = false; b.paid_on = null;
      return R({ bill_id: b.id, transaction_id: paidTx[0]?.id ?? null, undone: true, next_bill_id: archivedNext ? n!.id : null, next_archived: archivedNext });
    }
    return Promise.resolve({ data: null, error: err("42883", "no such function") });
  }

  const client = { from: (t: string) => new Q(t), rpc } as unknown as SupabaseClient;
  return { client, tables, calls, writes, tbl };
}
