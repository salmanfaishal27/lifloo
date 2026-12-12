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
import type { Account, Bill, Budget, Category, Transaction } from "../../domain/types";
import type { FinanceRepositories } from "../../repositories";
import {
  ConflictError, InvalidInputError, NotFoundError, RepoError, UnauthenticatedError, UnavailableError,
} from "../../repositories/errors";
import { newUuid } from "../../uuid";
import type { PersistedSettingsSource } from "../hybrid-workspace";
import type { PersistedSettings } from "../supabase/settings";

export interface HttpOptions {
  fetch?: typeof fetch;
  base?: string;
  /** Dipanggil saat sesi berakhir (UI mengarahkan ke /login). */
  onUnauthenticated?: () => void;
  newId?: () => string;
}

interface FinanceData {
  accounts: Account[]; transactions: Transaction[]; categories: Category[]; budgets: Budget[]; bills: Bill[];
  settings: Partial<PersistedSettings>;
}

function describeFields(fields: unknown): string {
  if (!fields || typeof fields !== "object") return "";
  const parts = Object.entries(fields as Record<string, string>).map(([k, v]) => `${k}: ${v}`);
  return parts.length ? ` (${parts.join("; ")})` : "";
}

export function createHttpFinance(opts: HttpOptions = {}): { repos: FinanceRepositories; settings: PersistedSettingsSource; invalidate(): void } {
  const base = opts.base ?? "/api/v1";
  const doFetch: typeof fetch = (...a) => (opts.fetch ?? fetch)(...a);
  const newId = opts.newId ?? newUuid;

  async function call<T>(method: string, path: string, body?: unknown, retryNetwork = false): Promise<T> {
    let res: Response;
    const init: RequestInit = {
      method, credentials: "same-origin", cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    try {
      res = await doFetch(`${base}${path}`, init);
    } catch {
      if (!retryNetwork) throw new UnavailableError("Could not reach the server. Check your connection; nothing was saved.");
      try { res = await doFetch(`${base}${path}`, init); } catch {
        throw new UnavailableError("Could not reach the server. Check your connection; nothing was saved.");
      }
    }
    let payload: { data?: T; error?: { code?: string; message?: string; fields?: unknown } } | null = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (res.ok && payload && "data" in payload) return payload.data as T;
    const msg = payload?.error?.message ?? "The server could not complete the request. Nothing was saved.";
    if (res.status === 401) { opts.onUnauthenticated?.(); throw new UnauthenticatedError(); }
    if (res.status === 400) throw new InvalidInputError(msg + describeFields(payload?.error?.fields));
    if (res.status === 404) throw new NotFoundError(msg.replace(/ not found$/i, "") || "Record");
    if (res.status === 409) throw new ConflictError(msg);
    if (res.status === 422) throw new InvalidInputError(msg);
    if (res.status === 413 || res.status === 415) throw new InvalidInputError(msg);
    if (res.status >= 500 || res.status === 403) throw new UnavailableError(msg);
    throw new RepoError("unavailable", msg);
  }

  let inflight: Promise<FinanceData> | null = null;
  const snapshot = (): Promise<FinanceData> => {
    if (!inflight) {
      inflight = call<FinanceData>("GET", "/finance/snapshot").finally(() => { inflight = null; });
    }
    return inflight;
  };
  const invalidate = () => { inflight = null; };
  const enc = encodeURIComponent;

  const repos: FinanceRepositories = {
    accounts: {
      list: async () => (await snapshot()).accounts,
      create: (i) => call("POST", "/accounts", i),
      update: (id, p) => call("PATCH", `/accounts/${enc(id)}`, p),
      remove: async (id) => { await call("DELETE", `/accounts/${enc(id)}`); },
    },
    transactions: {
      list: async () => (await snapshot()).transactions,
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
    bills: {
      list: async () => (await snapshot()).bills,
      create: (i) => call("POST", "/bills", stripUndefined(i)),
      update: (id, p) => call("PATCH", `/bills/${enc(id)}`, stripUndefined(p)),
      remove: async (id) => { await call("DELETE", `/bills/${enc(id)}`); },
    },
  };
  const settings: PersistedSettingsSource = {
    get: async () => (await snapshot()).settings,
    update: (patch) => call("PATCH", "/settings", patch),
  };
  return { repos, settings, invalidate };
}

/** Pasang ulang-hapus kunci undefined (JSON.stringify sudah melakukannya; ini untuk bentuk yang eksplisit). */
function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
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
