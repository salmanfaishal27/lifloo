import { createSign } from "node:crypto";

export interface DriveFile { id: string; name: string; size?: number }
/** Antarmuka Drive yang dipakai job (diganti palsu di tes). Selalu terbatas pada SATU folder. */
export interface DriveClient {
  listFolder(): Promise<DriveFile[]>;
  upload(name: string, mime: string, bytes: Buffer): Promise<DriveFile>;
  download(id: string): Promise<Buffer>;
  /** Pindahkan ke tempat sampah (dapat dipulihkan pemilik ~30 hari), bukan hapus permanen. */
  trash(id: string): Promise<void>;
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface ServiceAccountKey { client_email: string; private_key: string; token_uri?: string }

export function parseServiceAccount(json: string): ServiceAccountKey {
  let o: Partial<ServiceAccountKey>;
  try { o = JSON.parse(json); } catch { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON bukan JSON yang valid."); }
  if (!o.client_email || !o.private_key) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON tidak memuat client_email/private_key.");
  return { client_email: o.client_email, private_key: o.private_key, token_uri: o.token_uri };
}

/** JWT (RS256) untuk alur service account; ditandatangani dengan crypto bawaan Node. */
export function signJwt(key: ServiceAccountKey, nowSec: number): string {
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri ?? TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(key.private_key);
  return `${head}.${claim}.${b64u(sig)}`;
}

type Fetch = typeof fetch;

/** Kredensial OAuth pengguna (refresh token) — dipakai karena service account tidak punya kuota di My Drive. */
export interface OAuthCredentials { clientId: string; clientSecret: string; refreshToken: string }
export const BACKUP_FOLDER_NAME = "LIFLOO Backup";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export class GoogleDrive implements DriveClient {
  private token: { value: string; exp: number } | null = null;
  private folderId: string;
  /** `auth` = kunci service account ATAU kredensial OAuth. Dengan OAuth, `folderId` boleh kosong: folder "LIFLOO Backup" dicari/dibuat sendiri (scope drive.file hanya melihat berkas buatannya). */
  constructor(private auth: ServiceAccountKey | OAuthCredentials, folderId: string, private f: Fetch = fetch, private now: () => number = () => Date.now()) {
    this.folderId = folderId;
    if (folderId ? !/^[A-Za-z0-9_-]{10,}$/.test(folderId) : "private_key" in auth) throw new Error("DRIVE_FOLDER_ID tampak tidak valid.");
  }

  private async ensureFolder(): Promise<string> {
    if (this.folderId) return this.folderId;
    const q = `name = '${BACKUP_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const found = (await (await this.call(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent("files(id)")}&pageSize=10`)).json()) as { files?: { id: string }[] };
    if (found.files?.length) return (this.folderId = found.files[0].id);
    const created = (await (await this.call("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: BACKUP_FOLDER_NAME, mimeType: FOLDER_MIME }),
    })).json()) as { id: string };
    return (this.folderId = created.id);
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > this.now() + 60_000) return this.token.value;
    const a = this.auth;
    const res = "private_key" in a
      ? await this.f(a.token_uri ?? TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signJwt(a, Math.floor(this.now() / 1000)) }),
        })
      : await this.f(TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ grant_type: "refresh_token", client_id: a.clientId, client_secret: a.clientSecret, refresh_token: a.refreshToken }),
        });
    if (!res.ok) throw new Error(`Token Google ditolak (HTTP ${res.status}). Periksa kredensial Google dan bahwa Drive API aktif.`);
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new Error("Respons token Google tanpa access_token.");
    this.token = { value: j.access_token, exp: this.now() + (j.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  private async call(url: string, init: RequestInit = {}, attempt = 0): Promise<Response> {
    const res = await this.f(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await this.accessToken()}` } });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      return this.call(url, init, attempt + 1);
    }
    if (!res.ok) {
      let reason = "";
      try { const j = (await res.json()) as { error?: { errors?: { reason?: string }[]; message?: string } }; reason = j.error?.errors?.[0]?.reason ?? ""; } catch { /* abaikan */ }
      const hint = reason === "storageQuotaExceeded" ? " Service account tidak punya kuota penyimpanan: pakai kredensial OAuth (GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN, lihat docs/BACKUP-RESTORE.md)." : reason === "notFound" ? " Folder tidak ditemukan atau belum dibagikan ke service account." : "";
      throw new Error(`Drive API gagal (HTTP ${res.status}${reason ? ", " + reason : ""}).${hint}`);
    }
    return res;
  }

  async listFolder(): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    const folderId = await this.ensureFolder();
    let pageToken = "";
    do {
      const q = `'${folderId}' in parents and trashed = false`;
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent("nextPageToken,files(id,name,size)")}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
      const j = (await (await this.call(url)).json()) as { files?: { id: string; name: string; size?: string }[]; nextPageToken?: string };
      for (const x of j.files ?? []) out.push({ id: x.id, name: x.name, size: x.size ? Number(x.size) : undefined });
      pageToken = j.nextPageToken ?? "";
    } while (pageToken);
    return out;
  }

  async upload(name: string, mime: string, bytes: Buffer): Promise<DriveFile> {
    const boundary = "lifloo" + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, parents: [await this.ensureFolder()], mimeType: mime });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
      bytes,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    const res = await this.call("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,size", {
      method: "POST",
      headers: { "content-type": `multipart/related; boundary=${boundary}` },
      body,
    });
    const j = (await res.json()) as { id: string; name: string; size?: string };
    return { id: j.id, name: j.name, size: j.size ? Number(j.size) : undefined };
  }

  async download(id: string): Promise<Buffer> {
    const res = await this.call(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
    return Buffer.from(await res.arrayBuffer());
  }

  async trash(id: string): Promise<void> {
    await this.call(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  }
}
