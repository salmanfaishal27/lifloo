import type { MonthTotal } from "../ledger";
import { cleanBaseUrl } from "../backup/supabase-source";
import type { Row } from "../types";
import type { RestoreTarget } from "./target";

/** Target restore lewat PostgREST + Auth Admin API dengan kunci secret (tanpa dependensi). */
export class SupabaseTarget implements RestoreTarget {
  private base: string;
  constructor(url: string, private key: string, private f: typeof fetch = fetch) {
    if (!key) throw new Error("SUPABASE_SECRET_KEY kosong.");
    this.base = cleanBaseUrl(url);
  }
  private h(extra: Record<string, string> = {}) { return { apikey: this.key, authorization: `Bearer ${this.key}`, ...extra }; }
  private async ok(res: Response, what: string) {
    if (!res.ok) {
      let detail = "";
      try { const j = (await res.json()) as { code?: string; message?: string }; detail = [j.code, j.message].filter(Boolean).join(" ").slice(0, 200); } catch { /* abaikan */ }
      throw new Error(`${what} gagal (HTTP ${res.status}${detail ? ": " + detail : ""}).`);
    }
    return res;
  }
  async countRows(table: string) {
    const res = await this.ok(await this.f(`${this.base}/rest/v1/${table}?select=id`, { headers: this.h({ prefer: "count=exact", range: "0-0" }) }), `Menghitung ${table}`);
    const m = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
    if (!m) throw new Error(`Menghitung ${table}: header content-range tidak ada.`);
    return Number(m[1]);
  }
  async ownerExists(id: string) {
    const res = await this.f(`${this.base}/auth/v1/admin/users/${encodeURIComponent(id)}`, { headers: this.h() });
    if (res.status === 404) return false;
    await this.ok(res, "Memeriksa pengguna");
    return true;
  }
  async insertRows(table: string, rows: Row[]) {
    await this.ok(await this.f(`${this.base}/rest/v1/${table}`, { method: "POST", headers: this.h({ "content-type": "application/json", prefer: "return=minimal" }), body: JSON.stringify(rows) }), `Menyisipkan ke ${table}`);
  }
  async patchRow(table: string, id: string, patch: Row) {
    await this.ok(await this.f(`${this.base}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: this.h({ "content-type": "application/json", prefer: "return=minimal" }), body: JSON.stringify(patch) }), `Memperbarui ${table}`);
  }
  private async page(path: string): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const res = await this.ok(await this.f(`${this.base}/rest/v1/${path}`, { headers: this.h({ range: `${from}-${from + 999}` }) }), `Membaca ${path.split("?")[0]}`);
      const rows = (await res.json()) as Row[];
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }
  async accountBalances() {
    return Object.fromEntries((await this.page("v_account_balances?select=account_id,balance&order=account_id.asc")).map((r) => [String(r.account_id), Number(r.balance)]));
  }
  async monthlyTotals(): Promise<MonthTotal[]> {
    return (await this.page("v_monthly_cashflow?select=period,income,expense&order=period.asc")).map((r) => ({ period: String(r.period).slice(0, 7), income: Number(r.income), expense: Number(r.expense) }));
  }
}
