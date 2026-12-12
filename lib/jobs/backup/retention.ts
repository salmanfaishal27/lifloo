import { jakartaMonth, parseName } from "./naming";

export interface RetentionConfig { keepWeekly: number; keepMonthly: number; maxDeletes: number }
export interface DriveFileInfo { id: string; name: string }

export interface RetentionPlan {
  keepStems: string[];
  deleteStems: string[];
  /** Berkas yang akan dihapus: hanya yang namanya cocok pola backup LIFLOO. */
  deleteFiles: DriveFileInfo[];
  /** Berkas di folder yang BUKAN backup LIFLOO: tidak pernah disentuh. */
  ignored: number;
}

/**
 * Kebijakan: simpan `keepWeekly` backup terbaru (apa pun jenisnya) + untuk `keepMonthly` bulan Jakarta terbaru,
 * backup TERTUA di bulan itu (backup bulanan). Selebihnya (satu backup = satu "stem" = bundel+manifest+csv) dihapus.
 * Fungsi murni: tidak memanggil Drive.
 */
export function planRetention(files: DriveFileInfo[], cfg: RetentionConfig): RetentionPlan {
  const stems = new Map<string, { time: Date; files: DriveFileInfo[] }>();
  let ignored = 0;
  for (const f of files) {
    const p = parseName(f.name);
    if (!p) { ignored++; continue; }
    const e = stems.get(p.stem) ?? { time: p.time, files: [] };
    e.files.push(f);
    stems.set(p.stem, e);
  }
  const ordered = [...stems.entries()].sort((a, b) => b[1].time.getTime() - a[1].time.getTime() || (a[0] < b[0] ? 1 : -1));
  const keep = new Set<string>();
  ordered.slice(0, Math.max(0, cfg.keepWeekly)).forEach(([s]) => keep.add(s));
  const byMonth = new Map<string, string>(); // bulan -> stem tertua
  for (const [s, e] of [...ordered].reverse()) {
    const mo = jakartaMonth(e.time);
    if (!byMonth.has(mo)) byMonth.set(mo, s);
  }
  [...byMonth.keys()].sort().reverse().slice(0, Math.max(0, cfg.keepMonthly)).forEach((mo) => keep.add(byMonth.get(mo)!));
  const deleteStems = ordered.map(([s]) => s).filter((s) => !keep.has(s));
  return {
    keepStems: ordered.map(([s]) => s).filter((s) => keep.has(s)),
    deleteStems,
    deleteFiles: deleteStems.flatMap((s) => stems.get(s)!.files),
    ignored,
  };
}
