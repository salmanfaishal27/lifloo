/**
 * Adapter Supabase (SERVER) untuk Utang (`debts`, hanya direction='owed_by_me') dan Target tabungan (`savings_goals`).
 * Sama dengan finance.ts: klien per-request (RLS), tanpa service_role, owner_id tidak pernah dikirim, hapus = arsip.
 * Total dibaca dari view `v_debt_progress` / `v_savings_progress` (agregasi di database; sisa dihitung di domain/debts.ts).
 * Tautan pembayaran hanya mengisi `transactions.debt_id` pada pengeluaran milik sendiri yang aktif dan belum tertaut.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEBT_LINK_MAX, type DebtWithProgress, type SavingsWithProgress } from "../../domain/debts";
import { isValidDate } from "../../domain/time";
import type { Transaction } from "../../domain/types";
import { TX_PAGE_MAX, type FinanceRepositories } from "../../repositories";
import { InvalidInputError, NotFoundError } from "../../repositories/errors";
import { isUuid } from "../../uuid";
import { archiveRow, assertDate, assertRupiah, assertText, fetchAll, toRepoError, toSafeInt, unwrap, updateRow, type PgError, type Row } from "./db";

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export interface DebtSavingsHelpers<I> {
  loadCategories(): Promise<I>;
  txOf(r: Row, idx: I): Transaction;
  assemble(rows: Row[], idx: I): Transaction[];
  /** id kategori (induk + anak) untuk satu nama kategori induk. */
  categoryIds(idx: I, name: string): string[];
}

const debtOf = (r: Row, paid: number): DebtWithProgress => ({
  id: str(r.id), name: str(r.name), principal: toSafeInt(r.principal, "debts.principal"), settled: r.status === "paid_off", paid,
  ...(r.installment_amount != null ? { monthlyPayment: toSafeInt(r.installment_amount, "debts.installment_amount") } : {}),
  ...(r.installment_count != null ? { installmentCount: Number(r.installment_count) } : {}),
  ...(r.due_day != null ? { dueDay: Number(r.due_day) } : {}),
  ...(r.start_date ? { startDate: str(r.start_date) } : {}),
});
const goalOf = (r: Row, saved: number): SavingsWithProgress => ({
  id: str(r.id), name: str(r.name), targetAmount: toSafeInt(r.target_amount, "savings_goals.target_amount"), saved,
  ...(r.target_date ? { targetDate: str(r.target_date) } : {}),
  ...(r.account_id ? { accountId: str(r.account_id) } : {}),
});

function checkIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > DEBT_LINK_MAX || !ids.every(isUuid)) {
    throw new InvalidInputError(`Send between 1 and ${DEBT_LINK_MAX} valid transaction ids.`);
  }
  return [...new Set(ids as string[])];
}
function optInt(v: unknown, field: string, min: number, max: number): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new InvalidInputError(`${field} must be a whole number between ${min} and ${max}.`);
  return v;
}

export function createSupabaseDebtsSavings<I>(db: SupabaseClient, h: DebtSavingsHelpers<I>): Pick<FinanceRepositories, "debts" | "savings"> {
  const progress = async (view: string, idCol: string, valCol: string): Promise<Map<string, number>> => {
    const rows = await fetchAll<Row>((a, b) => db.from(view).select("*").order(idCol).range(a, b), `${view}.list`);
    return new Map(rows.map((r) => [str(r[idCol]), toSafeInt(r[valCol], `${view}.${valCol}`)]));
  };

  async function requireDebt(id: string): Promise<void> {
    if (!isUuid(id)) throw new NotFoundError("Debt");
    const r = await db.from("debts").select("id").eq("id", id).eq("direction", "owed_by_me").is("archived_at", null).maybeSingle();
    if (r.error) throw toRepoError(r.error, "debts.get");
    if (!r.data) throw new NotFoundError("Debt");
  }

  function debtColumns(i: Partial<Omit<DebtWithProgress, "id" | "paid">>, creating: boolean): Row {
    const set: Row = {};
    if (creating || i.name !== undefined) set.name = assertText(i.name, "Name", { min: 1, max: 120 });
    if (creating || i.principal !== undefined) set.principal = assertRupiah(i.principal, "Amount owed", { min: 1 });
    // 0 = kosongkan kolom opsional (null).
    if (i.monthlyPayment !== undefined) set.installment_amount = i.monthlyPayment === 0 ? null : assertRupiah(i.monthlyPayment, "Monthly payment", { min: 1 });
    if (i.installmentCount !== undefined) set.installment_count = i.installmentCount === 0 ? null : optInt(i.installmentCount, "Number of installments", 1, 1200);
    if (i.dueDay !== undefined) set.due_day = i.dueDay === 0 ? null : optInt(i.dueDay, "Due day", 1, 31);
    if (i.startDate !== undefined) set.start_date = assertDate(i.startDate, "Start date", { allowEmpty: true });
    if (i.settled !== undefined) set.status = i.settled ? "paid_off" : "active";
    return set;
  }

  const debts: FinanceRepositories["debts"] = {
    async list() {
      const [rows, paid] = await Promise.all([
        fetchAll<Row>((a, b) => db.from("debts").select("*").eq("direction", "owed_by_me").is("archived_at", null).order("created_at").order("id").range(a, b), "debts.list"),
        progress("v_debt_progress", "debt_id", "paid"),
      ]);
      return rows.map((r) => debtOf(r, paid.get(str(r.id)) ?? 0));
    },
    async create(input) {
      const res = await db.from("debts").insert({ ...debtColumns(input, true), direction: "owed_by_me" }).select("*").single();
      return debtOf(unwrap(res as { data: Row | null; error: PgError | null }, "debts.create"), 0);
    },
    async update(id, patch) {
      const row = await updateRow(db, "debts", id, debtColumns(patch, false), "Debt");
      if (row.archived_at) throw new NotFoundError("Debt");
      const paid = await progress("v_debt_progress", "debt_id", "paid");
      return debtOf(row, paid.get(str(row.id)) ?? 0);
    },
    async remove(id) { await archiveRow(db, "debts", id); },

    async payments(id) {
      await requireDebt(id);
      const [idx, rows] = await Promise.all([
        h.loadCategories(),
        fetchAll<Row>((a, b) => db.from("transactions").select("*").eq("debt_id", id).eq("type", "expense").is("archived_at", null)
          .order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b), "debts.payments"),
      ]);
      return rows.map((r) => h.txOf(r, idx));
    },
    async candidates(q) {
      if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > TX_PAGE_MAX) throw new InvalidInputError(`Limit must be between 1 and ${TX_PAGE_MAX}.`);
      if ((q.from && !isValidDate(q.from)) || (q.to && !isValidDate(q.to))) throw new InvalidInputError("Invalid date.");
      const idx = await h.loadCategories();
      let qb = db.from("transactions").select("*").eq("type", "expense").is("debt_id", null).is("archived_at", null);
      if (q.from) qb = qb.gte("tx_date", q.from);
      if (q.to) qb = qb.lte("tx_date", q.to);
      if (q.category) {
        const ids = h.categoryIds(idx, q.category);
        if (!ids.length) return [];
        qb = qb.in("category_id", ids);
      }
      const res = await qb.order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(0, q.limit - 1);
      return unwrap(res as { data: Row[] | null; error: PgError | null }, "debts.candidates").map((r) => h.txOf(r, idx));
    },
    async link(id, ids) {
      const want = checkIds(ids);
      await requireDebt(id);
      // Hanya pengeluaran aktif milik sendiri (RLS) yang belum tertaut; yang lain tidak terpilih sama sekali.
      const res = await db.from("transactions").update({ debt_id: id }).in("id", want)
        .eq("type", "expense").is("debt_id", null).is("archived_at", null).select("id");
      if (res.error) throw toRepoError(res.error, "debts.link");
      const linked = (res.data as Row[] | null)?.length ?? 0;
      return { linked, skipped: want.length - linked };
    },
    async unlink(id, ids) {
      const want = checkIds(ids);
      await requireDebt(id);
      const res = await db.from("transactions").update({ debt_id: null }).in("id", want).eq("debt_id", id).is("archived_at", null).select("id");
      if (res.error) throw toRepoError(res.error, "debts.unlink");
      const unlinked = (res.data as Row[] | null)?.length ?? 0;
      return { unlinked, skipped: want.length - unlinked };
    },
  };

  async function requireAccount(id: string): Promise<void> {
    if (!isUuid(id)) throw new InvalidInputError("The account was not found.");
    const r = await db.from("accounts").select("id").eq("id", id).is("archived_at", null).maybeSingle();
    if (r.error) throw toRepoError(r.error, "accounts.get");
    if (!r.data) throw new InvalidInputError("The account was not found.");
  }
  async function goalColumns(i: Partial<Omit<SavingsWithProgress, "id" | "saved">>, creating: boolean): Promise<Row> {
    const set: Row = {};
    if (creating || i.name !== undefined) set.name = assertText(i.name, "Name", { min: 1, max: 120 });
    if (creating || i.targetAmount !== undefined) set.target_amount = assertRupiah(i.targetAmount, "Target", { min: 1 });
    if (i.targetDate !== undefined) set.target_date = assertDate(i.targetDate, "Target date", { allowEmpty: true });
    if (i.accountId !== undefined) {
      if (i.accountId) await requireAccount(i.accountId);
      set.account_id = i.accountId || null;
    }
    return set;
  }

  const savings: FinanceRepositories["savings"] = {
    async list() {
      const [rows, saved] = await Promise.all([
        fetchAll<Row>((a, b) => db.from("savings_goals").select("*").is("archived_at", null).order("created_at").order("id").range(a, b), "savings.list"),
        progress("v_savings_progress", "savings_goal_id", "saved"),
      ]);
      return rows.map((r) => goalOf(r, saved.get(str(r.id)) ?? 0));
    },
    async create(input) {
      const res = await db.from("savings_goals").insert(await goalColumns(input, true)).select("*").single();
      return goalOf(unwrap(res as { data: Row | null; error: PgError | null }, "savings.create"), 0);
    },
    async update(id, patch) {
      const row = await updateRow(db, "savings_goals", id, await goalColumns(patch, false), "Savings goal");
      if (row.archived_at) throw new NotFoundError("Savings goal");
      const saved = await progress("v_savings_progress", "savings_goal_id", "saved");
      return goalOf(row, saved.get(str(row.id)) ?? 0);
    },
    async remove(id) { await archiveRow(db, "savings_goals", id); },
    async contributions(id) {
      if (!isUuid(id)) throw new NotFoundError("Savings goal");
      const g = await db.from("savings_goals").select("id").eq("id", id).is("archived_at", null).maybeSingle();
      if (g.error) throw toRepoError(g.error, "savings.get");
      if (!g.data) throw new NotFoundError("Savings goal");
      const [idx, inRows] = await Promise.all([
        h.loadCategories(),
        fetchAll<Row>((a, b) => db.from("transactions").select("*").eq("savings_goal_id", id).eq("type", "transfer").eq("transfer_direction", "in").is("archived_at", null)
          .order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b), "savings.contributions"),
      ]);
      // Sisi keluar tiap transfer (akun asal): per 100 grup.
      const groups = inRows.map((r) => str(r.transfer_group_id));
      const outs: Row[] = [];
      for (let i = 0; i < groups.length; i += 100) {
        const pr = await db.from("transactions").select("*").eq("transfer_direction", "out").is("archived_at", null).in("transfer_group_id", groups.slice(i, i + 100));
        outs.push(...unwrap(pr as { data: Row[] | null; error: PgError | null }, "savings.sources"));
      }
      return h.assemble([...inRows, ...outs], idx);
    },
  };
  return { debts, savings };
}
