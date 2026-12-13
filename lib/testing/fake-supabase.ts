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

type Row = Record<string, unknown>;
type Err = { code: string; message: string } | null;
type Result = { data: unknown; error: Err };

export interface FakeOptions {
  /** Paksa error pada operasi tertentu, mis. { "transactions.insert": { code: "XX000", message: "boom relation x" } } */
  failOn?: Record<string, { code: string; message: string }>;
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
    transactions: () => ({ note: "", category_id: null, transfer_group_id: null, transfer_direction: null }),
    budgets: () => ({}),
    app_settings: () => ({}),
    habits: () => ({ target: "", days: [0, 1, 2, 3, 4, 5, 6], kind: "build" }),
    habit_checkins: () => ({ note: "", checked_at: new Date(clock).toISOString() }),
    goals: () => ({ description: "", category: "", status: "planned", due_date: null, target_value: null, current_value: null, unit: "", linked_account_id: null }),
    milestones: () => ({ due_date: null, done_at: null, sort_order: 0 }),
    goal_logs: () => ({}),
    journal_entries: () => ({ title: "", mood: 0, tags: [] }),
    assets: () => ({ bought_on: null, price: null, warranty_until: null, next_service_date: null, next_service_title: "", estimated_value: null }),
    health_logs: () => ({ unit: "", label: "" }),
  };

  /** Constraint & trigger yang ditiru. Mengembalikan error Postgres atau null. */
  function checkInsert(table: string, row: Row, selfIndex: number): Err {
    const others = tbl(table).filter((_, i) => i !== selfIndex);
    if (others.some((o) => o.id === row.id)) return err("23505", `duplicate key ${table}_pkey`);
    if (table === "habits") {
      const days = row.days as number[];
      if (!row.name || String(row.name).trim().length < 1 || String(row.name).length > 120) return err("23514", "check habits name");
      if (!Array.isArray(days) || days.length < 1 || days.length > 7 || days.some((d) => d < 0 || d > 6)) return err("23514", "check habits days");
      if (row.kind !== "build" && row.kind !== "reduce") return err("23514", "check habits kind");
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
      if (row.type === "transfer") {
        if (others.some((o) => o.transfer_group_id === row.transfer_group_id && o.transfer_direction === row.transfer_direction)) return err("23505", "duplicate key tx_transfer_leg");
      } else {
        const c = tbl("categories").find((x) => x.id === row.category_id);
        if (!c || c.kind !== row.type) return err("23514", "category kind");
      }
    }
    if (table === "bills") {
      if (!(Number(row.amount) > 0)) return err("23514", "check amount");
      if (Boolean(row.paid) !== Boolean(row.paid_on)) return err("23514", "bills_paid_consistent");
    }
    if (table === "app_settings") {
      if (others.some((o) => o.owner_id === row.owner_id && o.key === row.key)) return err("23505", "duplicate key app_settings");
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
    lte(c: string, v: unknown) { this.filters.push((r) => (r[c] as string | number) <= (v as string | number)); return this; }
    /** Hanya bentuk "col.is.null,col.eq.val" (daftar OR sederhana). */
    or(expr: string) {
      const conds = expr.split(",").map((p) => {
        const [c, op, ...v] = p.split(".");
        const val = v.join(".");
        return (r: Row) => (op === "is" && val === "null" ? (r[c] ?? null) === null : op === "eq" ? String(r[c]) === val : false);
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
      if (this.op !== "select") writes.push({ table: this.table, op: this.op, payload: this.payload });
      const visible = (r: Row) => r.owner_id === FAKE_USER && this.filters.every((f) => f(r));
      if (this.op === "select") {
        let rows = (this.table === "v_account_balances" ? balanceView() : tbl(this.table)).filter(visible);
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
            id: uuid(), owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), updated_at: "", archived_at: null,
            ...defaults[this.table]?.(), ...p,
          };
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
        Object.assign(r, patch);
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
        if (out.account_id === a.p_from && inn?.account_id === a.p_to && out.amount === a.p_amount) return Promise.resolve({ data: g, error: null });
        return Promise.resolve({ data: null, error: err("23505", "key reused") });
      }
      if (!(Number(a.p_amount) > 0) || a.p_from === a.p_to || !a.p_from || !a.p_to) return Promise.resolve({ data: null, error: err("23514", "bad transfer") });
      if (!a.p_date) return Promise.resolve({ data: null, error: err("22004", "date") });
      const base = { type: "transfer", amount: a.p_amount, tx_date: a.p_date, note: (a.p_note as string) ?? "", transfer_group_id: g };
      const before = tx.length;
      for (const [dir, acc] of [["out", a.p_from], ["in", a.p_to]] as const) {
        const row: Row = { id: uuid(), owner_id: FAKE_USER, created_at: new Date((clock += 1000)).toISOString(), archived_at: null, ...defaults.transactions(), ...base, account_id: acc, transfer_direction: dir };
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
    return Promise.resolve({ data: null, error: err("42883", "no such function") });
  }

  const client = { from: (t: string) => new Q(t), rpc } as unknown as SupabaseClient;
  return { client, tables, calls, writes, tbl };
}
