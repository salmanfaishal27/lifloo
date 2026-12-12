export interface BackupConfig {
  requestedKind: "weekly" | "manual";
  keepWeekly: number;
  keepMonthly: number;
  includeCsv: boolean;
  maxDeletes: number;
  schemaVersion: string;
  /** Hanya dipakai bila database kosong sehingga pemilik tak bisa diturunkan dari data (opsional). */
  ownerIdFallback?: string;
}

const int = (env: Record<string, string | undefined>, name: string, def: number, min: number, max: number): number => {
  const raw = env[name]?.trim();
  if (!raw) return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} harus bilangan bulat ${min}..${max}.`);
  return n;
};

export function loadConfig(env: Record<string, string | undefined>, schemaVersion: string, requestedKind: "weekly" | "manual"): BackupConfig {
  const csv = (env.BACKUP_INCLUDE_CSV ?? "true").trim().toLowerCase();
  if (!["true", "false", ""].includes(csv)) throw new Error("BACKUP_INCLUDE_CSV harus true atau false.");
  const owner = env.BACKUP_OWNER_ID?.trim();
  if (owner && !/^[0-9a-f-]{36}$/i.test(owner)) throw new Error("BACKUP_OWNER_ID bukan UUID.");
  return {
    requestedKind,
    keepWeekly: int(env, "BACKUP_KEEP_WEEKLY", 12, 1, 520),
    keepMonthly: int(env, "BACKUP_KEEP_MONTHLY", 12, 0, 240),
    includeCsv: csv !== "false",
    maxDeletes: int(env, "BACKUP_MAX_DELETES", 10, 0, 100),
    schemaVersion,
    ownerIdFallback: owner || undefined,
  };
}
