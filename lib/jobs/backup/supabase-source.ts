import { pkOf, type TableName } from "../tables";
import type { BackupRunRecord, DataSource, Row, RunsWriter } from "../types";

export function cleanBaseUrl(raw: string): string {
  const u = raw.trim().replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) {
    throw new Error("SUPABASE_URL tidak berbentuk https://<ref>.supabase.co.");
  }
  return u;
}

/** Klien PostgREST minimal (fetch bawaan). Kunci secret hanya dikirim sebagai header; tidak pernah dicatat. */
export class SupabaseRest implements DataSource, RunsWriter {
  private base: string;
  constructor(url: string, private secretKey: string, private f: typeof fetch = fetch) {
    if (!secretKey) throw new Error("SUPABASE_SECRET_KEY kosong.");
    this.base = cleanBaseUrl(url);
  }
  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { apikey: this.secretKey, authorization: `Bearer ${this.secretKey}`, ...extra };
  }
  async fetchPage(table: string, afterId: string | null, limit: number): Promise<Row[]> {
    if (!/^[a-z_]+$/.test(table)) throw new Error("nama tabel tidak valid");
    const pk = pkOf(table as TableName);
    const q = `select=*&order=${pk}.asc&limit=${limit}${afterId ? `&${pk}=gt.${encodeURIComponent(afterId)}` : ""}`;
    const res = await this.f(`${this.base}/rest/v1/${table}?${q}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Supabase membaca ${table} gagal (HTTP ${res.status}).`);
    return (await res.json()) as Row[];
  }
  async insertRun(run: BackupRunRecord): Promise<void> {
    const res = await this.f(`${this.base}/rest/v1/backup_runs`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json", prefer: "return=minimal" }),
      body: JSON.stringify(run),
    });
    if (!res.ok) throw new Error(`Menulis backup_runs gagal (HTTP ${res.status}).`);
  }
}
