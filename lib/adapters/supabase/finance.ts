/**
 * Adapter Supabase (SERVER) untuk modul Finance. Berjalan di atas klien Supabase per-request
 * (kunci publishable + cookie sesi pengguna), jadi RLS owner-only tetap penjaga utama.
 * TIDAK memakai service_role dan tidak mengisi owner_id (default `auth.uid()` di database).
 *
 * Pemetaan domain <-> baris:
 *  - Account.type  : Bank|Cash|E-wallet|Savings|Investment <-> bank|cash|ewallet|savings|investment|other
 *  - Transfer      : SATU Transaction domain (id = transfer_group_id, accountId=asal, toAccountId=tujuan)
 *                    <-> DUA baris (out/in). Dibuat lewat RPC record_transfer, dibatalkan lewat archive_transfer.
 *  - Kategori      : nama (+ subkategori) <-> baris parent/child (parent_id); transaksi memakai id anak bila ada subkategori.
 *  - Hapus         : selalu arsip (archived_at); hak DELETE memang dicabut untuk tabel keuangan.
 *  - Nominal       : bigint -> number hanya bila <= 2^53-1 (toSafeInt), selain itu DataIntegrityError.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Account, AccountType, Bill, Budget, Category, Transaction } from "../../domain/types";
import { historyMeta, rebaseAccounts } from "../../domain/history";
import { isValidDate as isDate, todayInJakarta } from "../../domain/time";
import { RECATEGORIZE_MAX, TX_PAGE_MAX, type FinanceRepositories } from "../../repositories";
import { UNCATEGORIZED } from "../../domain/category-rules";
import {
  ConflictError, InvalidInputError, NotConnectedError, NotFoundError, UnavailableError,
} from "../../repositories/errors";
import { isUuid, newUuid } from "../../uuid";
import { createSupabaseDebtsSavings } from "./debts";
import { assertDate, assertRupiah, fetchAll, toRepoError, toSafeInt, unwrap, type PgError } from "./db";

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const nowIso = () => new Date().toISOString();

const ACCOUNT_TYPE_TO_DB: Record<AccountType, string> = {
  Bank: "bank", Cash: "cash", "E-wallet": "ewallet", Savings: "savings", Investment: "investment",
};
const ACCOUNT_TYPE_FROM_DB: Record<string, AccountType> = {
  bank: "Bank", cash: "Cash", ewallet: "E-wallet", savings: "Savings", investment: "Investment", other: "Bank",
};
const FREQ_TO_DB: Record<Bill["frequency"], string> = { "One-time": "once", Monthly: "monthly", Quarterly: "quarterly", Yearly: "yearly" };
const FREQ_FROM_DB: Record<string, Bill["frequency"]> = { once: "One-time", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

function accountOf(r: Row): Account {
  const a: Account = {
    id: str(r.id), name: str(r.name), type: ACCOUNT_TYPE_FROM_DB[str(r.type)] ?? "Bank",
    purpose: (["spendable", "emergency", "other"].includes(str(r.purpose)) ? str(r.purpose) : "other") as Account["purpose"],
    openingBalance: toSafeInt(r.opening_balance, "accounts.opening_balance"),
  };
  if (r.archived_at) a.archived = true;
  return a;
}

interface CatIndex {
  rows: Row[];
  byId: Map<string, Row>;
  active: Row[];
}
function indexCategories(rows: Row[]): CatIndex {
  return { rows, byId: new Map(rows.map((r) => [str(r.id), r])), active: rows.filter((r) => !r.archived_at) };
}
function categoryOf(parent: Row, idx: CatIndex): Category {
  const subs = idx.active.filter((c) => c.parent_id === parent.id).map((c) => str(c.name));
  return {
    name: str(parent.name), kind: parent.kind === "income" ? "income" : "expense", subcategories: subs,
    essential: parent.is_essential === true, fixed: parent.is_fixed === true, debt: parent.is_debt === true,
  };
}
function namesOfCategoryId(id: unknown, idx: CatIndex): { category: string; subcategory: string } {
  const c = id ? idx.byId.get(str(id)) : undefined;
  if (!c) return { category: "", subcategory: "" };
  const p = c.parent_id ? idx.byId.get(str(c.parent_id)) : undefined;
  return p ? { category: str(p.name), subcategory: str(c.name) } : { category: str(c.name), subcategory: "" };
}

function txOf(r: Row, idx: CatIndex): Transaction {
  const { category, subcategory } = namesOfCategoryId(r.category_id, idx);
  return {
    id: str(r.id), date: str(r.tx_date), kind: r.type === "income" ? "income" : "expense",
    amount: toSafeInt(r.amount, "transactions.amount"), accountId: str(r.account_id), category, subcategory, note: str(r.note),
    ...(r.debt_id ? { debtId: str(r.debt_id) } : {}),
  };
}
function transferOf(out: Row, inn: Row): Transaction {
  return {
    id: str(out.transfer_group_id), date: str(out.tx_date), kind: "transfer", amount: toSafeInt(out.amount, "transactions.amount"),
    accountId: str(out.account_id), toAccountId: str(inn.account_id), category: "", subcategory: "", note: str(out.note),
    ...(inn.savings_goal_id ? { savingsGoalId: str(inn.savings_goal_id) } : {}),
  };
}

/** Error RPC pay_bill/unpay_bill -> RepoError dengan pesan yang bisa ditindaklanjuti. */
function billRpcError(err: PgError, kind: "pay" | "unpay"): Error {
  const c = err.code ?? "";
  if (c === "PGRST202" || c === "42883") return new NotConnectedError("Bill payments are not set up in the database yet. Nothing was saved.");
  if (c === "23503") return new InvalidInputError(kind === "pay" ? "The bill or the account was not found." : "That bill was not found.");
  if (c === "55000") return new ConflictError(kind === "pay" ? "This bill is already paid or archived, or that payment was cancelled. Reload and try again." : "This bill is archived.");
  if (c === "23505") return new ConflictError("That request key was already used for a different payment. Reload and try again.");
  if (c === "23514") return new InvalidInputError("This bill needs an expense category before it can be paid (edit the bill), and the account and category must not be archived.");
  return toRepoError(err, `rpc.${kind}_bill`);
}

function billOf(r: Row, idx: CatIndex): Bill {
  const b: Bill = {
    id: str(r.id), name: str(r.name), amount: toSafeInt(r.amount, "bills.amount"), dueDate: str(r.due_date),
    frequency: FREQ_FROM_DB[str(r.frequency)] ?? "One-time", paid: r.paid === true, subscription: r.is_subscription === true,
  };
  if (r.paid_on) b.paidOn = str(r.paid_on);
  const name = namesOfCategoryId(r.category_id, idx).category || (r.category_id ? namesOfCategoryId(r.category_id, idx).subcategory : "");
  if (name) b.category = name;
  return b;
}

/** Baris transaksi (urut sumber) -> domain; dua baris transfer menjadi satu `Transaction` di posisi baris pertama. */
function assembleTx(rows: Row[], idx: CatIndex): Transaction[] {
  const out: Transaction[] = [];
  const groups = new Map<string, { out?: Row; inn?: Row; at: number }>();
  for (const r of rows) {
    if (r.type !== "transfer") { out.push(txOf(r, idx)); continue; }
    const g = str(r.transfer_group_id);
    const e = groups.get(g) ?? { at: out.length };
    if (r.transfer_direction === "out") e.out = r; else e.inn = r;
    if (!groups.has(g)) { groups.set(g, e); out.push(undefined as unknown as Transaction); }
  }
  // Transfer: isi slot posisi pertama; sisi tak lengkap (tak seharusnya terjadi) dibuang.
  for (const e of groups.values()) {
    out[e.at] = e.out && e.inn ? transferOf(e.out, e.inn) : (undefined as unknown as Transaction);
  }
  return out.filter(Boolean);
}

const MAX = 1_000_000_000_000;

export interface SupabaseFinanceDeps {
  newId?: () => string;
  today?: () => string;
}

export function createSupabaseFinance(client: SupabaseClient, deps: SupabaseFinanceDeps = {}): FinanceRepositories {
  const newId = deps.newId ?? newUuid;
  const today = deps.today ?? (() => todayInJakarta());
  const db = client;

  const loadCategories = async (): Promise<CatIndex> =>
    indexCategories(await fetchAll<Row>((a, b) =>
      db.from("categories").select("*").order("sort_order").order("created_at").order("id").range(a, b), "categories.list"));

  /** id kategori aktif dari nama (+ subkategori). */
  function resolveCategoryId(idx: CatIndex, kind: "income" | "expense", category: string, sub: string): string {
    const parent = idx.active.find((c) => !c.parent_id && c.kind === kind && c.name === category);
    if (!parent) throw new InvalidInputError(`Category "${category}" was not found for ${kind}.`);
    if (!sub) return str(parent.id);
    const child = idx.active.find((c) => c.parent_id === parent.id && c.name === sub);
    if (!child) throw new InvalidInputError(`Subcategory "${sub}" was not found under "${category}".`);
    return str(child.id);
  }
  const isUncategorized = (name: string) => name.trim().toLowerCase() === UNCATEGORIZED.toLowerCase();
  const uncategorizedOf = (idx: CatIndex, kind: "income" | "expense") => idx.active.find((c) => !c.parent_id && c.kind === kind && isUncategorized(str(c.name)));
  /** Transaksi tanpa kategori disimpan sebagai "Uncategorized" (dibuat bila belum ada) untuk dikelompokkan belakangan. */
  async function categoriesFor(kind: "income" | "expense", category: string): Promise<{ idx: CatIndex; category: string }> {
    let idx = await loadCategories();
    if (category && !isUncategorized(category)) return { idx, category };
    if (!uncategorizedOf(idx, kind)) {
      const ins = await db.from("categories").insert({ name: UNCATEGORIZED, kind, sort_order: 10000 });
      if (ins.error && ins.error.code !== "23505") throw toRepoError(ins.error, "categories.create");
      idx = await loadCategories();
    }
    return { idx, category: str(uncategorizedOf(idx, kind)?.name) };
  }
  function parentsByName(idx: CatIndex, name: string): Row[] {
    return idx.active.filter((c) => !c.parent_id && c.name === name);
  }
  function uniqueParent(idx: CatIndex, name: string): Row | undefined {
    const ps = parentsByName(idx, name);
    if (ps.length > 1) throw new ConflictError(`More than one category is named "${name}" (income and expense). Rename one first.`);
    return ps[0];
  }

  /* ---------------- accounts ---------------- */
  const accounts: FinanceRepositories["accounts"] = {
    async list() {
      const rows = await fetchAll<Row>((a, b) => db.from("accounts").select("*").order("sort_order").order("created_at").order("id").range(a, b), "accounts.list");
      return rows.map(accountOf);
    },
    async create(input) {
      const res = await db.from("accounts").insert({
        name: input.name.trim(), type: ACCOUNT_TYPE_TO_DB[input.type], purpose: input.purpose,
        opening_balance: assertRupiah(input.openingBalance, "Opening balance", { min: -MAX, max: MAX }),
        ...(input.archived ? { archived_at: nowIso() } : {}),
      }).select("*").single();
      return accountOf(unwrap(res as { data: Row | null; error: PgError | null }, "accounts.create"));
    },
    async update(id, patch) {
      const set: Row = {};
      if (patch.name !== undefined) set.name = patch.name.trim();
      if (patch.type !== undefined) set.type = ACCOUNT_TYPE_TO_DB[patch.type];
      if (patch.purpose !== undefined) set.purpose = patch.purpose;
      if (patch.openingBalance !== undefined) set.opening_balance = assertRupiah(patch.openingBalance, "Opening balance", { min: -MAX, max: MAX });
      if (patch.archived !== undefined) set.archived_at = patch.archived ? nowIso() : null;
      return accountOf(await updateOne("accounts", id, set, "Account"));
    },
    async remove(id) {
      await archiveRows("accounts", id);
    },
  };
  async function updateOne(table: string, id: string, set: Row, what: string): Promise<Row> {
    if (!isUuid(id)) throw new NotFoundError(what);
    if (Object.keys(set).length === 0) {
      const cur = await db.from(table).select("*").eq("id", id).maybeSingle();
      const row = unwrap({ data: cur.data ?? null, error: cur.error }, `${table}.get`);
      return row as Row;
    }
    const res = await db.from(table).update(set).eq("id", id).select("*").maybeSingle();
    if (res.error) throw toRepoError(res.error, `${table}.update`);
    if (!res.data) throw new NotFoundError(what);
    return res.data as Row;
  }
  async function archiveRows(table: string, id: string): Promise<void> {
    if (!isUuid(id)) return;
    const res = await db.from(table).update({ archived_at: nowIso() }).eq("id", id).is("archived_at", null);
    if (res.error) throw toRepoError(res.error, `${table}.archive`);
  }

  /* ---------------- transactions ---------------- */
  const TX_SAME = (ex: Row, kind: string, acc: string, amount: number, date: string, cat: string | null) =>
    ex.type === kind && ex.account_id === acc && Number(ex.amount) === amount && ex.tx_date === date && (ex.category_id ?? null) === cat;

  async function txRowById(id: string): Promise<Row | null> {
    if (!isUuid(id)) return null;
    const res = await db.from("transactions").select("*").eq("id", id).maybeSingle();
    if (res.error) throw toRepoError(res.error, "transactions.get");
    return (res.data as Row | null) ?? null;
  }
  async function transferLegs(group: string): Promise<{ out: Row; inn: Row } | null> {
    if (!isUuid(group)) return null;
    const res = await db.from("transactions").select("*").eq("transfer_group_id", group);
    const rows = unwrap(res as { data: Row[] | null; error: PgError | null }, "transactions.transfer");
    const out = rows.find((r) => r.transfer_direction === "out");
    const inn = rows.find((r) => r.transfer_direction === "in");
    return out && inn && !out.archived_at ? { out, inn } : null;
  }

  async function createTransfer(input: Omit<Transaction, "id">): Promise<Transaction> {
    if (!input.toAccountId) throw new InvalidInputError("Select a destination account.");
    if (input.opId !== undefined && !isUuid(input.opId)) throw new InvalidInputError("Invalid request key.");
    const amount = assertRupiah(input.amount, "Amount", { min: 1 });
    const opId = input.opId ?? newId();
    if (input.savingsGoalId !== undefined) {
      // Setoran tabungan hanya ke akun yang ditautkan ke target (dijaga juga trigger database); cek di sini agar pesannya jelas.
      if (!isUuid(input.savingsGoalId)) throw new InvalidInputError("The savings goal was not found.");
      const g = await db.from("savings_goals").select("id,account_id").eq("id", input.savingsGoalId).is("archived_at", null).maybeSingle();
      if (g.error) throw toRepoError(g.error, "savings_goals.get");
      if (!g.data) throw new InvalidInputError("The savings goal was not found.");
      if ((g.data as Row).account_id !== input.toAccountId) throw new InvalidInputError("A contribution must go into the account linked to the savings goal.");
    }
    const res = await db.rpc("record_transfer", {
      p_op_id: opId, p_from: input.accountId, p_to: input.toAccountId, p_amount: amount, p_date: input.date, p_note: input.note ?? "",
      ...(input.savingsGoalId !== undefined ? { p_savings_goal_id: input.savingsGoalId } : {}),
    });
    if (res.error) throw toRepoError(res.error, "transactions.record_transfer");
    const legs = await transferLegs(opId);
    if (!legs) throw new UnavailableError();
    return transferOf(legs.out, legs.inn);
  }

  const transactions: FinanceRepositories["transactions"] = {
    async list() {
      const [idx, rows] = await Promise.all([
        loadCategories(),
        fetchAll<Row>((a, b) => db.from("transactions").select("*").is("archived_at", null)
          .order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b), "transactions.list"),
      ]);
      return assembleTx(rows, idx);
    },

    async window(from) {
      if (!isDate(from)) throw new InvalidInputError("Invalid history window.");
      const [idx, rows, accs, balRows, firstRes] = await Promise.all([
        loadCategories(),
        fetchAll<Row>((a, b) => db.from("transactions").select("*").is("archived_at", null).gte("tx_date", from)
          .order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b), "transactions.window"),
        accounts.list(),
        // Saldo sebenarnya dari view (agregasi di database) -> saldo awal terkoreksi; tanpa mengunduh riwayat lama.
        fetchAll<Row>((a, b) => db.from("v_account_balances").select("account_id,balance").order("account_id").range(a, b), "accounts.balances"),
        db.from("transactions").select("tx_date").is("archived_at", null).order("tx_date", { ascending: true }).limit(1),
      ]);
      if (firstRes.error) throw toRepoError(firstRes.error, "transactions.first");
      const txs = assembleTx(rows, idx);
      const balances = new Map(balRows.map((r) => [str(r.account_id), toSafeInt(r.balance, "v_account_balances.balance")]));
      const firstRow = (firstRes.data as Row[] | null)?.[0];
      return { accounts: rebaseAccounts(accs, balances, txs), transactions: txs, history: historyMeta(from, firstRow ? str(firstRow.tx_date) : null) };
    },

    async page(q) {
      if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > TX_PAGE_MAX) throw new InvalidInputError(`Limit must be between 1 and ${TX_PAGE_MAX}.`);
      if ((q.from && !isDate(q.from)) || (q.to && !isDate(q.to))) throw new InvalidInputError("Invalid date.");
      if (q.cursor !== undefined && !/^\d{1,7}$/.test(q.cursor)) throw new InvalidInputError("Invalid cursor.");
      if (q.id !== undefined && !isUuid(q.id)) throw new InvalidInputError("Invalid transaction.");
      const off = q.cursor ? Number(q.cursor) : 0;
      const idx = await loadCategories();
      let qb = db.from("transactions").select("*").is("archived_at", null);
      if (q.from) qb = qb.gte("tx_date", q.from);
      if (q.to) qb = qb.lte("tx_date", q.to);
      if (q.kind) qb = qb.eq("type", q.kind);
      if (q.text) qb = qb.ilike("note", `%${q.text.replace(/[\\%_]/g, "\\$&")}%`);
      if (q.id) qb = qb.or(`id.eq.${q.id},transfer_group_id.eq.${q.id}`);
      if (q.accountId) qb = qb.eq("account_id", q.accountId); // kedua sisi transfer cocok; pasangannya diambil di bawah
      else qb = qb.or("transfer_direction.is.null,transfer_direction.eq.out"); // satu baris per transfer
      if (q.category) {
        const ids = idx.active.filter((c) => (!c.parent_id && c.name === q.category) || (c.parent_id && idx.byId.get(str(c.parent_id))?.name === q.category)).map((c) => str(c.id));
        if (!ids.length) return { items: [], nextCursor: null };
        qb = qb.in("category_id", ids);
      }
      const res = await qb.order("tx_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(off, off + q.limit);
      const rows = unwrap(res as { data: Row[] | null; error: PgError | null }, "transactions.page");
      const hasMore = rows.length > q.limit;
      const pageRows = rows.slice(0, q.limit);
      // Lengkapi pasangan transfer yang hanya ditemukan satu sisinya (filter akun).
      const lone = new Map<string, Set<string>>();
      for (const r of pageRows) if (r.type === "transfer") {
        const g = str(r.transfer_group_id);
        (lone.get(g) ?? lone.set(g, new Set()).get(g)!).add(str(r.transfer_direction));
      }
      const missing = [...lone].filter(([, d]) => d.size < 2).map(([g]) => g);
      const partners: Row[] = [];
      for (let i = 0; i < missing.length; i += 100) {
        const pr = await db.from("transactions").select("*").is("archived_at", null).in("transfer_group_id", missing.slice(i, i + 100));
        partners.push(...unwrap(pr as { data: Row[] | null; error: PgError | null }, "transactions.partners"));
      }
      const seen = new Set(pageRows.map((r) => str(r.id)));
      const items = assembleTx([...pageRows, ...partners.filter((r) => !seen.has(str(r.id)))], idx);
      return { items, nextCursor: hasMore ? String(off + q.limit) : null };
    },

    async recategorize(o) {
      if (!Array.isArray(o.ids) || o.ids.length === 0 || o.ids.length > RECATEGORIZE_MAX || !o.ids.every(isUuid)) {
        throw new InvalidInputError(`Send between 1 and ${RECATEGORIZE_MAX} valid transaction ids.`);
      }
      if (o.category.trim().toLowerCase() === UNCATEGORIZED.toLowerCase()) throw new InvalidInputError("Choose a different category than Uncategorized.");
      const idx = await loadCategories();
      const kind = o.kind ?? "expense";
      const to = resolveCategoryId(idx, kind, o.category, o.subcategory ?? "");
      const from = uncategorizedOf(idx, kind);
      if (!from) throw new InvalidInputError(`There is no Uncategorized ${kind} category to move transactions from.`);
      const ids = [...new Set(o.ids)];
      // Pemasukan: RPC hanya untuk pengeluaran; satu UPDATE bersyarat sudah atomik dan idempoten.
      if (kind === "income") {
        const upd = await db.from("transactions").update({ category_id: to })
          .in("id", ids).eq("category_id", str(from.id)).eq("type", "income").is("archived_at", null).select("id");
        return { moved: unwrap(upd as { data: Row[] | null; error: PgError | null }, "transactions.recategorize").length };
      }
      const res = await db.rpc("recategorize_transactions", { p_from_category: str(from.id), p_to_category: to, p_ids: ids });
      if (res.error) throw toRepoError(res.error, "rpc.recategorize_transactions");
      return { moved: toSafeInt(res.data, "recategorize_transactions") };
    },

    async create(input) {
      if (input.kind === "transfer") return createTransfer(input);
      if (input.opId !== undefined && !isUuid(input.opId)) throw new InvalidInputError("Invalid request key.");
      const amount = assertRupiah(input.amount, "Amount", { min: 1 });
      const { idx, category } = await categoriesFor(input.kind, input.category);
      const categoryId = resolveCategoryId(idx, input.kind, category, input.subcategory);
      const replay = (ex: Row): Transaction => {
        if (!ex.archived_at && TX_SAME(ex, input.kind, input.accountId, amount, input.date, categoryId)) return txOf(ex, idx);
        throw new ConflictError("This request key was already used for a different transaction.");
      };
      if (input.opId) {
        const ex = await txRowById(input.opId);
        if (ex) return replay(ex);
      }
      if (input.savingsGoalId !== undefined) throw new InvalidInputError("Only a transfer can be a savings contribution.");
      if (input.debtId !== undefined) {
        if (input.kind !== "expense") throw new InvalidInputError("Only an expense can be a debt payment.");
        if (!isUuid(input.debtId)) throw new InvalidInputError("The debt was not found.");
        const d = await db.from("debts").select("id").eq("id", input.debtId).is("archived_at", null).maybeSingle();
        if (d.error) throw toRepoError(d.error, "debts.get");
        if (!d.data) throw new InvalidInputError("The debt was not found.");
      }
      const res = await db.from("transactions").insert({
        ...(input.opId ? { id: input.opId } : {}),
        tx_date: input.date, type: input.kind, account_id: input.accountId, category_id: categoryId, amount, note: input.note ?? "",
        ...(input.debtId !== undefined ? { debt_id: input.debtId } : {}),
      }).select("*").single();
      if (res.error) {
        if (res.error.code === "23505" && input.opId) {
          const ex = await txRowById(input.opId);
          if (ex) return replay(ex);
        }
        throw toRepoError(res.error, "transactions.create");
      }
      return txOf(res.data as Row, idx);
    },

    async update(id, patch) {
      const row = await txRowById(id);
      const active = row && !row.archived_at ? row : null;
      if (!active) {
        if (await transferLegs(id)) throw new ConflictError("A transfer cannot be edited. Cancel it and record a new transfer.");
        throw new NotFoundError("Transaction");
      }
      if (active.type === "transfer") throw new ConflictError("A transfer cannot be edited. Cancel it and record a new transfer.");
      const next = { ...txOf(active, await loadCategories()), ...patch };
      if (next.kind === "transfer") throw new InvalidInputError("A transaction cannot be converted into a transfer.");
      const amount = assertRupiah(next.amount, "Amount", { min: 1 });
      const { idx, category } = await categoriesFor(next.kind, next.category);
      const categoryId = resolveCategoryId(idx, next.kind, category, next.subcategory);
      const res = await db.from("transactions").update({
        tx_date: next.date, type: next.kind, account_id: next.accountId, category_id: categoryId, amount, note: next.note ?? "",
      }).eq("id", id).is("archived_at", null).select("*").maybeSingle();
      if (res.error) throw toRepoError(res.error, "transactions.update");
      if (!res.data) throw new NotFoundError("Transaction");
      return txOf(res.data as Row, idx);
    },

    async remove(id) {
      if (!isUuid(id)) return;
      const res = await db.from("transactions").update({ archived_at: nowIso() })
        .eq("id", id).neq("type", "transfer").is("archived_at", null).select("id");
      if (res.error) throw toRepoError(res.error, "transactions.archive");
      if ((res.data as Row[] | null)?.length) return;
      // Bukan transaksi biasa: mungkin id grup transfer. archive_transfer mengarsipkan KEDUA sisi sekaligus.
      const t = await db.rpc("archive_transfer", { p_group: id });
      if (t.error && t.error.code !== "P0002") throw toRepoError(t.error, "transactions.archive_transfer");
    },
  };

  /* ---------------- categories ---------------- */
  const nextSort = (rows: Row[]): number => rows.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0) + 10;

  const categories: FinanceRepositories["categories"] = {
    async list() {
      const idx = await loadCategories();
      return idx.active.filter((c) => !c.parent_id).map((p) => categoryOf(p, idx));
    },
    async create(input) {
      const name = input.name.trim();
      if (!name) throw new InvalidInputError("Category name is required.");
      const idx = await loadCategories();
      const ins = await db.from("categories").insert({
        name, kind: input.kind, sort_order: nextSort(idx.rows.filter((r) => !r.parent_id)),
        is_essential: input.kind === "expense" && input.essential, is_fixed: input.kind === "expense" && input.fixed, is_debt: input.kind === "expense" && input.debt,
      }).select("*").single();
      const parent = unwrap(ins as { data: Row | null; error: PgError | null }, "categories.create");
      const subs = [...new Set(input.subcategories.map((s) => s.trim()).filter(Boolean))];
      if (subs.length) {
        const r = await db.from("categories").insert(subs.map((s, i) => ({ name: s, kind: input.kind, parent_id: parent.id, sort_order: (i + 1) * 10 })));
        if (r.error) {
          await archiveRows("categories", str(parent.id));
          throw toRepoError(r.error, "categories.create.subs");
        }
      }
      const after = await loadCategories();
      return categoryOf(after.byId.get(str(parent.id)) ?? parent, after);
    },
    async addSubcategory(category, name) {
      const n = name.trim();
      if (!n) throw new InvalidInputError("Subcategory name is required.");
      const idx = await loadCategories();
      const parent = uniqueParent(idx, category);
      if (!parent) throw new NotFoundError(`Category ${category}`);
      const sibs = idx.rows.filter((r) => r.parent_id === parent.id);
      const r = await db.from("categories").insert({ name: n, kind: parent.kind, parent_id: parent.id, sort_order: nextSort(sibs) });
      if (r.error) throw toRepoError(r.error, "categories.addSubcategory");
    },
    async update(name, patch) {
      const idx = await loadCategories();
      const parent = uniqueParent(idx, name);
      if (!parent) throw new NotFoundError(`Category ${name}`);
      const set: Row = {};
      if (patch.essential !== undefined) set.is_essential = patch.essential;
      if (patch.fixed !== undefined) set.is_fixed = patch.fixed;
      if (patch.debt !== undefined) set.is_debt = patch.debt;
      const row = await updateOne("categories", str(parent.id), set, `Category ${name}`);
      return categoryOf(row, idx);
    },
    async remove(name) {
      const idx = await loadCategories();
      const parent = uniqueParent(idx, name);
      if (!parent) return;
      const ids = [str(parent.id), ...idx.active.filter((c) => c.parent_id === parent.id).map((c) => str(c.id))];
      const used = await db.from("transactions").select("id").in("category_id", ids).is("archived_at", null).limit(1);
      if (used.error) throw toRepoError(used.error, "categories.usage");
      if ((used.data as Row[] | null)?.length) throw new ConflictError(`Category "${name}" is used by transactions and cannot be deleted.`);
      const bills = await db.from("bills").select("id").in("category_id", ids).is("archived_at", null).limit(1);
      if (bills.error) throw toRepoError(bills.error, "categories.usage");
      if ((bills.data as Row[] | null)?.length) throw new ConflictError(`Category "${name}" is used by bills and cannot be deleted.`);
      // Anggaran kategori ini tidak berarti lagi tanpa kategorinya: diarsipkan bersama.
      const b = await db.from("budgets").update({ archived_at: nowIso() }).in("category_id", ids).is("archived_at", null);
      if (b.error) throw toRepoError(b.error, "categories.budgets");
      const r = await db.from("categories").update({ archived_at: nowIso() }).in("id", ids).is("archived_at", null);
      if (r.error) throw toRepoError(r.error, "categories.archive");
    },
  };

  /* ---------------- budgets ---------------- */
  const budgets: FinanceRepositories["budgets"] = {
    async list() {
      const [idx, rows] = await Promise.all([
        loadCategories(),
        fetchAll<Row>((a, b) => db.from("budgets").select("*").is("archived_at", null).order("period").order("created_at").order("id").range(a, b), "budgets.list"),
      ]);
      return rows.map((r): Budget => {
        const n = namesOfCategoryId(r.category_id, idx);
        return { month: str(r.period).slice(0, 7), category: n.subcategory || n.category, amount: toSafeInt(r.amount, "budgets.amount") };
      });
    },
    async upsert(b) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month)) throw new InvalidInputError("Budget month must look like 2026-12.");
      const amount = assertRupiah(b.amount, "Budget", { min: 0 });
      const idx = await loadCategories();
      const cat = idx.active.find((c) => !c.parent_id && c.kind === "expense" && c.name === b.category)
        ?? idx.active.find((c) => c.parent_id && c.kind === "expense" && c.name === b.category);
      if (!cat) throw new InvalidInputError(`Expense category "${b.category}" was not found.`);
      const period = `${b.month}-01`;
      const tryUpdate = async (): Promise<boolean> => {
        const r = await db.from("budgets").update({ amount }).eq("period", period).eq("category_id", cat.id).is("archived_at", null).select("id");
        if (r.error) throw toRepoError(r.error, "budgets.update");
        return ((r.data as Row[] | null)?.length ?? 0) > 0;
      };
      if (!(await tryUpdate())) {
        const ins = await db.from("budgets").insert({ period, category_id: cat.id, amount });
        if (ins.error) {
          // Balapan (klik ganda): baris sudah dibuat penulis lain -> perbarui nilainya.
          if (ins.error.code === "23505" && (await tryUpdate())) return { ...b, amount };
          throw toRepoError(ins.error, "budgets.insert");
        }
      }
      return { month: b.month, category: b.category, amount };
    },
  };

  /* ---------------- bills ---------------- */
  const billRow = (b: Omit<Bill, "id">, idx: CatIndex): Row => {
    const amount = assertRupiah(b.amount, "Amount", { min: 1 });
    const paid = !!b.paid;
    let category_id: string | null = null;
    if (b.category) {
      const c = idx.active.find((x) => x.kind === "expense" && x.name === b.category);
      if (!c) throw new InvalidInputError(`Expense category "${b.category}" was not found.`);
      category_id = str(c.id);
    }
    return {
      name: b.name.trim(), amount, due_date: b.dueDate, frequency: FREQ_TO_DB[b.frequency], is_subscription: !!b.subscription,
      paid, paid_on: paid ? (b.paidOn || today()) : null, category_id,
    };
  };
  const bills: FinanceRepositories["bills"] = {
    async list() {
      const [idx, rows] = await Promise.all([
        loadCategories(),
        fetchAll<Row>((a, b) => db.from("bills").select("*").is("archived_at", null).order("due_date").order("created_at").order("id").range(a, b), "bills.list"),
      ]);
      return rows.map((r) => billOf(r, idx));
    },
    async create(input) {
      const idx = await loadCategories();
      const res = await db.from("bills").insert(billRow(input, idx)).select("*").single();
      return billOf(unwrap(res as { data: Row | null; error: PgError | null }, "bills.create"), idx);
    },
    async update(id, patch) {
      if (!isUuid(id)) throw new NotFoundError("Bill");
      const [idx, cur] = await Promise.all([loadCategories(), db.from("bills").select("*").eq("id", id).is("archived_at", null).maybeSingle()]);
      if (cur.error) throw toRepoError(cur.error, "bills.get");
      if (!cur.data) throw new NotFoundError("Bill");
      const next = { ...billOf(cur.data as Row, idx), ...patch };
      const { id: _drop, ...rest } = next;
      void _drop;
      return billOf(await updateOne("bills", id, billRow(rest, idx), "Bill"), idx);
    },
    async remove(id) {
      await archiveRows("bills", id);
    },

    /** RPC `pay_bill` (migrasi 13): satu transaksi expense terhubung + lunas + penerus (bila berulang), atomik dan idempoten per `opId`. */
    async pay(id, o) {
      if (!isUuid(id)) throw new NotFoundError("Bill");
      if (!isUuid(o.accountId)) throw new InvalidInputError("Select the account the payment comes from.");
      if (o.opId !== undefined && !isUuid(o.opId)) throw new InvalidInputError("Invalid request key.");
      const paidOn = assertDate(o.paidOn ?? "", "Payment date", { allowEmpty: true, max: today() });
      const res = await db.rpc("pay_bill", { p_op_id: o.opId ?? newId(), p_bill_id: id, p_account_id: o.accountId, p_paid_on: paidOn });
      if (res.error) throw billRpcError(res.error as PgError, "pay");
      const d = (res.data ?? {}) as { bill_id?: unknown; transaction_id?: unknown; next_bill_id?: unknown; created?: unknown };
      if (typeof d.transaction_id !== "string") throw new UnavailableError();
      return { billId: id, transactionId: d.transaction_id, nextBillId: typeof d.next_bill_id === "string" ? d.next_bill_id : null, created: d.created === true };
    },

    /** RPC `unpay_bill`: arsipkan transaksi pembayaran, `paid=false`; periode berikutnya yang belum dipakai diarsipkan, yang sudah dipakai ditolak. */
    async unpay(id, opId) {
      if (!isUuid(id)) throw new NotFoundError("Bill");
      if (opId !== undefined && !isUuid(opId)) throw new InvalidInputError("Invalid request key.");
      const res = await db.rpc("unpay_bill", { p_op_id: opId ?? newId(), p_bill_id: id });
      if (res.error) throw billRpcError(res.error as PgError, "unpay");
      const d = (res.data ?? {}) as { transaction_id?: unknown; undone?: unknown; next_archived?: unknown };
      return { billId: id, transactionId: typeof d.transaction_id === "string" ? d.transaction_id : null, undone: d.undone === true, nextBillArchived: d.next_archived === true };
    },

    /** View `v_bill_reminders`. View belum ada (migrasi belum diterapkan) -> daftar kosong. */
    async reminders() {
      const res = await db.from("v_bill_reminders").select("*").order("due_date").order("bill_id").limit(200);
      if (res.error) {
        if (res.error.code === "PGRST205" || res.error.code === "42P01") return [];
        throw toRepoError(res.error as PgError, "bills.reminders");
      }
      return ((res.data ?? []) as Row[]).map((r) => ({
        billId: str(r.bill_id), name: str(r.name), amount: toSafeInt(r.amount, "bills.amount"), dueDate: str(r.due_date),
        frequency: FREQ_FROM_DB[str(r.frequency)] ?? "One-time", subscription: r.is_subscription === true,
        daysUntil: Number(r.days_until) || 0, state: (["overdue", "today", "soon", "upcoming"].includes(str(r.state)) ? str(r.state) : "upcoming") as "overdue",
      }));
    },
  };

  const { debts, savings } = createSupabaseDebtsSavings(db, {
    loadCategories, txOf, assemble: assembleTx,
    categoryIds: (idx, name) => idx.active.filter((c) => (!c.parent_id && c.name === name) || (c.parent_id && idx.byId.get(str(c.parent_id))?.name === name)).map((c) => str(c.id)),
  });
  return { accounts, transactions, categories, budgets, bills, debts, savings };
}
