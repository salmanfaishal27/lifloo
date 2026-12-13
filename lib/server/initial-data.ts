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
  // Jendela transaksi + check-in: payload hidrasi kecil & kerja CPU Worker per permintaan rendah (lihat docs/PERF-REPORT.md).
  // Saldo akun tetap benar (saldo awal dikoreksi dari view v_account_balances); riwayat lama lewat GET /api/v1/transactions.
  return loadSnapshot(createServerRepositories(client), {
    windowStart: windowStartFor(today), checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS),
  });
}
