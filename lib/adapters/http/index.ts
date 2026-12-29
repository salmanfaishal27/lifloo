/**
 * Adapter HTTP untuk komponen KLIEN: implementasi repository yang memanggil /api/v1 (server memegang
 * akses tabel dengan sesi pengguna + RLS; browser tidak pernah memegang akses tabel). Antarmuka
 * repository dan UI tidak berubah.
 *
 * - Satu snapshot Finance dibagi: `loadSnapshot` memanggil 6 `list()` serentak; semuanya memakai SATU request.
 * - Kunci idempotensi: setiap create transaksi membawa `opId` (dari form, atau dibuat di sini). Percobaan ulang
 *   otomatis hanya untuk kegagalan JARINGAN dan memakai kunci yang sama -> tidak menggandakan.
 * - Galat jelas: tidak pernah mengembalikan "sukses" bila server gagal.
 */
import { historyMeta } from "../../domain/history";
import type { Account, Bill, Budget, Category, HistoryMeta, Transaction } from "../../domain/types";
import type { BillPayResult, BillReminder, BillUnpayResult, FinanceRepositories, TxPage } from "../../repositories";
import { UnauthenticatedError, UnavailableError } from "../../repositories/errors";
import { createCaller, stripUndefined, type HttpOptions } from "./call";
import type { PersistedSettingsSource } from "../hybrid-workspace";
import type { PersistedSettings } from "../supabase/settings";

export type { HttpOptions };
export { createHttpActivities } from "./activities";
export { createHttpLife } from "./life";

interface FinanceData {
  accounts: Account[]; transactions: Transaction[]; categories: Category[]; budgets: Budget[]; bills: Bill[]; history?: HistoryMeta;
  settings: Partial<PersistedSettings>;
}

/** Riwayat penuh harus diminta eksplisit; server tanpa `since` hanya memberi jendela default. */
const FULL_HISTORY_SINCE = "2000-01-01";

export interface HttpFinanceOptions extends HttpOptions {
  /** Snapshot berjendela: transaksi hanya sejak tanggal ini (akun dikembalikan dengan saldo awal terkoreksi). Kosong = riwayat penuh. */
  windowStart?: string;
}

export function createHttpFinance(opts: HttpFinanceOptions = {}): { repos: FinanceRepositories; settings: PersistedSettingsSource; invalidate(): void } {
  const { call, newId, enc } = createCaller(opts);

  let since = opts.windowStart;
  let inflight: Promise<FinanceData> | null = null;
  const snapshot = (): Promise<FinanceData> => {
    if (!inflight) {
      inflight = call<FinanceData>("GET", `/finance/snapshot?since=${since ?? FULL_HISTORY_SINCE}`).finally(() => { inflight = null; });
    }
    return inflight;
  };
  const invalidate = () => { inflight = null; };

  const repos: FinanceRepositories = {
    accounts: {
      list: async () => (await snapshot()).accounts,
      create: (i) => call("POST", "/accounts", i),
      update: (id, p) => call("PATCH", `/accounts/${enc(id)}`, p),
      remove: async (id) => { await call("DELETE", `/accounts/${enc(id)}`); },
    },
    transactions: {
      list: async () => (await snapshot()).transactions,
      window: async (from) => {
        if (from !== since) { since = from; inflight = null; }
        const d = await snapshot();
        return { accounts: d.accounts, transactions: d.transactions, history: d.history ?? historyMeta(from, null) };
      },
      page: (q) => {
        const p = new URLSearchParams();
        for (const k of ["from", "to", "accountId", "kind", "category", "text", "id", "cursor"] as const) if (q[k]) p.set(k, q[k]!);
        p.set("limit", String(q.limit));
        return call<TxPage>("GET", `/transactions?${p.toString()}`);
      },
      recategorize: (o) => call<{ moved: number }>("POST", "/transactions/recategorize", stripUndefined(o)),
      // Kunci dibuat SEKALI per pemanggilan; retry jaringan memakai kunci yang sama.
      create: (i) => call("POST", "/transactions", { ...i, opId: i.opId ?? newId() }, true),
      update: (id, p) => call("PATCH", `/transactions/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/transactions/${enc(id)}`); },
    },
    categories: {
      list: async () => (await snapshot()).categories,
      create: (i) => call("POST", "/categories", i),
      addSubcategory: async (category, name) => { await call("POST", "/categories/subcategories", { category, name }); },
      update: (name, p) => call("PATCH", `/categories/${enc(name)}`, p),
      remove: async (name) => { await call("DELETE", `/categories/${enc(name)}`); },
    },
    budgets: {
      list: async () => (await snapshot()).budgets,
      upsert: (b) => call("PUT", "/budgets", b),
    },
    // Utang/tabungan: tabel kecil, diminta terpisah dari snapshot (payload snapshot tetap kecil).
    debts: {
      list: () => call("GET", "/debts"),
      create: (i) => call("POST", "/debts", stripUndefined(i)),
      update: (id, p) => call("PATCH", `/debts/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/debts/${enc(id)}`); },
      payments: (id) => call("GET", `/debts/${enc(id)}/payments`),
      candidates: (q) => {
        const p = new URLSearchParams();
        for (const k of ["category", "from", "to"] as const) if (q[k]) p.set(k, q[k]!);
        p.set("limit", String(q.limit));
        return call("GET", `/debts/candidates?${p.toString()}`);
      },
      link: (id, ids) => call("POST", `/debts/${enc(id)}/link`, { ids }),
      unlink: (id, ids) => call("POST", `/debts/${enc(id)}/unlink`, { ids }),
    },
    savings: {
      list: () => call("GET", "/savings"),
      create: (i) => call("POST", "/savings", stripUndefined(i)),
      update: (id, p) => call("PATCH", `/savings/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/savings/${enc(id)}`); },
      contributions: (id) => call("GET", `/savings/${enc(id)}/contributions`),
    },
    bills: {
      list: async () => (await snapshot()).bills,
      create: (i) => call("POST", "/bills", stripUndefined(i)),
      update: (id, p) => call("PATCH", `/bills/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/bills/${enc(id)}`); },
      // Kunci dibuat SEKALI per pemanggilan; retry jaringan memakai kunci yang sama -> pembayaran tidak ganda.
      pay: (id, o) => call<BillPayResult>("POST", `/bills/${enc(id)}/pay`, stripUndefined({ accountId: o.accountId, paidOn: o.paidOn, opId: o.opId ?? newId() }), true),
      unpay: (id, opId) => call<BillUnpayResult>("POST", `/bills/${enc(id)}/unpay`, { opId: opId ?? newId() }, true),
      reminders: () => call<BillReminder[]>("GET", "/bills/reminders"),
    },
  };
  const settings: PersistedSettingsSource = {
    get: async () => (await snapshot()).settings,
    update: (patch) => call("PATCH", "/settings", patch),
  };
  return { repos, settings, invalidate };
}

/** Penyiapan awal (tombol "Create default categories"). */
export async function requestFinanceDefaults(opts: HttpOptions = {}): Promise<{ categoriesCreated: number; accountCreated: boolean }> {
  const f = (opts.fetch ?? fetch);
  let res: Response;
  try { res = await f(`${opts.base ?? "/api/v1"}/setup/defaults`, { method: "POST", credentials: "same-origin", cache: "no-store" }); } catch {
    throw new UnavailableError("Could not reach the server. Nothing was created.");
  }
  const payload = await res.json().catch(() => null);
  if (res.status === 401) { opts.onUnauthenticated?.(); throw new UnauthenticatedError(); }
  if (!res.ok || !payload?.data) throw new UnavailableError(payload?.error?.message ?? "Could not create the defaults. Nothing was changed.");
  return payload.data;
}
