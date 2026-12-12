/** Nama berkas backup LIFLOO. Hanya nama berpola ini yang pernah disentuh retensi. */
export const KINDS = ["weekly", "monthly", "manual"] as const;
export type Kind = (typeof KINDS)[number];

const STAMP = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/;
export const EXT = { bundle: ".json.gz", manifest: ".manifest.json", csv: ".csv.zip" } as const;
const NAME_RE = /^(lifloo-backup-(\d{8}-\d{6})-(weekly|monthly|manual))(\.json\.gz|\.manifest\.json|\.csv\.zip)$/;

export function stamp(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}
export const stemFor = (d: Date, kind: Kind) => `lifloo-backup-${stamp(d)}-${kind}`;

export interface ParsedName { stem: string; stamp: string; kind: Kind; ext: string; time: Date }
export function parseName(name: string): ParsedName | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  const s = STAMP.exec(m[2]);
  if (!s) return null;
  const time = new Date(Date.UTC(+s[1], +s[2] - 1, +s[3], +s[4], +s[5], +s[6]));
  if (Number.isNaN(time.getTime()) || stamp(time) !== m[2]) return null;
  return { stem: m[1], stamp: m[2], kind: m[3] as Kind, ext: m[4], time };
}

/** Bulan kalender Asia/Jakarta (UTC+7) sebagai "YYYY-MM": dasar "backup pertama tiap bulan". */
export function jakartaMonth(d: Date): string {
  const j = new Date(d.getTime() + 7 * 3600_000);
  return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, "0")}`;
}
