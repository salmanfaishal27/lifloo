import { readFileSync } from "node:fs";
import { TABLES } from "../tables";
import { decryptWithIdentity } from "../backup/encrypt";
import { parseBundle } from "../backup/bundle";
import { restore, type RestoreOptions, type RestoreReport } from "./restore";
import type { RestoreTarget } from "./target";

/** Ref proyek produksi LIFLOO (bukan rahasia). Daftar tolak tambahan: PROD_REF / NEXT_PUBLIC_SUPABASE_URL / PROD_SUPABASE_URL. */
export const KNOWN_PROD_REFS = ["tgwjtcjfthlzlssntaki"];

export interface AgeArgs {
  file: string;
  identityPath: string;
  apply: boolean;
  confirmProject: string;
  ownerMap: Record<string, string>;
  allowSchemaMismatch: boolean;
  allowNonEmpty: boolean;
}

/** Parse argumen CLI. Tidak membaca berkas/lingkungan. */
export function parseAgeArgs(argv: string[]): AgeArgs {
  const a: AgeArgs = { file: "", identityPath: "", apply: false, confirmProject: "", ownerMap: {}, allowSchemaMismatch: false, allowNonEmpty: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--apply") a.apply = true;
    else if (x === "--dry-run") a.apply = false;
    else if (x === "--allow-schema-mismatch") a.allowSchemaMismatch = true;
    else if (x === "--allow-non-empty") a.allowNonEmpty = true;
    else if (x === "--identity") a.identityPath = argv[++i] ?? "";
    else if (x === "--confirm-project") a.confirmProject = argv[++i] ?? "";
    else if (x === "--map-owner") {
      const [o, n] = (argv[++i] ?? "").split("=");
      if (!o || !n) throw new Error("--map-owner butuh LAMA=BARU");
      a.ownerMap[o] = n;
    } else if (x.startsWith("--")) throw new Error(`Argumen tidak dikenal: ${x}`);
    else a.file = x;
  }
  if (!a.file) throw new Error("Berkas backup (.age) wajib diberikan.");
  if (!a.identityPath) throw new Error("--identity <berkas-kunci-privat> wajib diberikan.");
  return a;
}

export const refOf = (url: string | undefined): string | undefined => {
  const h = hostOf(url);
  return h ? /^([a-z0-9-]+)\.supabase\.(co|in|net)$/i.exec(h)?.[1]?.toLowerCase() : undefined;
};
export const hostOf = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  try { return new URL(url).host.toLowerCase(); } catch { return undefined; }
};

/**
 * Pengaman target. Melempar bila target tidak diset, tidak dikenali, sama dengan produksi, atau
 * bila --apply tanpa --confirm-project yang sama dengan ref target.
 */
export function assertSafeTarget(env: Record<string, string | undefined>, args: Pick<AgeArgs, "apply" | "confirmProject">): { host: string; ref: string | undefined } {
  const url = env.SUPABASE_URL;
  const host = hostOf(url);
  if (!url || !host) throw new Error("SUPABASE_URL (proyek DRILL/tujuan) belum diset atau bukan URL valid. Menolak berjalan.");
  const ref = refOf(url);
  const denyHosts = [env.NEXT_PUBLIC_SUPABASE_URL, env.PROD_SUPABASE_URL].map(hostOf).filter(Boolean) as string[];
  const denyRefs = [...KNOWN_PROD_REFS, ...(env.PROD_REF ? env.PROD_REF.split(",").map((s) => s.trim().toLowerCase()) : []), ...denyHosts.map((h) => refOf("https://" + h) ?? "")].filter(Boolean);
  if (denyHosts.includes(host) || (ref && denyRefs.includes(ref))) throw new Error("Target SAMA dengan proyek PRODUKSI. Menolak berjalan (restore drill hanya ke proyek sementara).");
  if (args.apply) {
    if (!ref) throw new Error("Ref proyek tujuan tidak dikenali dari SUPABASE_URL; --apply ditolak.");
    if (args.confirmProject !== ref) throw new Error(`--apply butuh --confirm-project ${ref} (sama dengan ref pada SUPABASE_URL).`);
  }
  return { host, ref };
}

export interface CountRow { table: string; bundle: number; manifest: number; target?: number; ok: boolean }
export interface AgeResult { report: RestoreReport; counts: CountRow[]; totalBundle: number; ok: boolean }

/** Dekripsi + restore. `identity` = isi "AGE-SECRET-KEY-1…" (tidak pernah dicatat). Hanya jumlah baris yang dilaporkan. */
export async function restoreFromAge(target: RestoreTarget, cipher: Uint8Array, identity: string, opts: RestoreOptions): Promise<AgeResult> {
  let bytes: Uint8Array;
  try { bytes = await decryptWithIdentity(cipher, identity); } catch { throw new Error("Dekripsi gagal (kunci salah atau berkas rusak)."); }
  const b = parseBundle(bytes);
  const report = await restore(target, bytes, opts);
  const counts: CountRow[] = TABLES.map((t) => {
    const bundle = b.tables[t]?.length ?? 0;
    const manifest = b.manifest.tables[t]?.rows ?? -1;
    const after = report.mode === "apply" ? report.counts[t] : undefined;
    return { table: t, bundle, manifest, target: after, ok: bundle === manifest && (after === undefined || after === bundle) };
  });
  const missing = TABLES.filter((t) => !(t in b.tables));
  return { report, counts, totalBundle: counts.reduce((s, c) => s + c.bundle, 0), ok: report.ok && counts.every((c) => c.ok) && missing.length === 0 };
}

export function readIdentity(path: string): string {
  const id = readFileSync(path, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("AGE-SECRET-KEY-"));
  if (!id) throw new Error("Berkas kunci tidak memuat baris AGE-SECRET-KEY-…");
  return id;
}
