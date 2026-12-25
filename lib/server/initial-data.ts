import { createServerRepositories } from "@/lib/adapters/supabase";
import { requireUserId } from "@/lib/auth/session";
import { loadSnapshot } from "@/lib/repositories";
import { CHECKIN_WINDOW_DAYS, addDays, todayInJakarta, windowStartFor, type Snapshot } from "@/lib/domain";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Snapshot awal untuk layout server (DATA_MODE=supabase): slice 1 dari database lewat sesi pengguna
 * (RLS aktif), modul lain data contoh. Sesi dicek ulang; gagal -> melempar (error boundary), TIDAK
 * diam-diam jatuh ke data contoh. Tidak di-cache: data pribadi, per pengguna.
 */
export async function loadServerSnapshot(today: string = todayInJakarta()): Promise<Snapshot> {
  await requireUserId();
  const client = await createSupabaseServerClient();
  const owner = client.rpc("is_owner");
  // Jendela transaksi + check-in: payload hidrasi kecil & kerja CPU Worker per permintaan rendah (lihat docs/PERF-REPORT.md).
  // Saldo akun tetap benar (saldo awal dikoreksi dari view v_account_balances); riwayat lama lewat GET /api/v1/transactions.
  const snapshot = loadSnapshot(createServerRepositories(client), {
    windowStart: windowStartFor(today), checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS),
  });
  // Lapis di atas RLS: akun lain ditolak. Galat RPC tidak mengunci pemilik; RLS tetap berlaku.
  const [data, { data: isOwner }] = await Promise.all([snapshot, owner]);
  if (isOwner === false) throw new Error("NOT_OWNER");
  return data;
}
