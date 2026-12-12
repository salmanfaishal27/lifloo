import type { DriveClient, DriveFile } from "../backup/drive";

/** Drive palsu di memori. `preload` = berkas lain pemilik yang TIDAK boleh disentuh retensi. */
export class FakeDrive implements DriveClient {
  files = new Map<string, { name: string; bytes: Buffer; trashed: boolean }>();
  log: string[] = [];
  corruptDownload = false;
  private n = 0;
  constructor(preload: string[] = []) { for (const name of preload) this.files.set(`pre${++this.n}`, { name, bytes: Buffer.from("x"), trashed: false }); }
  async listFolder(): Promise<DriveFile[]> { return [...this.files].filter(([, f]) => !f.trashed).map(([id, f]) => ({ id, name: f.name, size: f.bytes.length })); }
  async upload(name: string, _mime: string, bytes: Buffer): Promise<DriveFile> { const id = `f${++this.n}`; this.files.set(id, { name, bytes: Buffer.from(bytes), trashed: false }); this.log.push(`upload ${name}`); return { id, name, size: bytes.length }; }
  async download(id: string): Promise<Buffer> {
    const f = this.files.get(id); if (!f) throw new Error("not found");
    if (this.corruptDownload) { const c = Buffer.from(f.bytes); c[c.length - 1] ^= 0xff; return c; }
    return Buffer.from(f.bytes);
  }
  async trash(id: string): Promise<void> { const f = this.files.get(id); if (f) { f.trashed = true; this.log.push(`trash ${f.name}`); } }
  names(): string[] { return [...this.files.values()].filter((f) => !f.trashed).map((f) => f.name).sort(); }
}
