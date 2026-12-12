import { createServerRepositories } from "@/lib/adapters/supabase";
import { requireUserId } from "@/lib/auth/session";
import { loadSnapshot } from "@/lib/repositories";
import type { Snapshot } from "@/lib/domain";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Snapshot awal untuk layout server (DATA_MODE=supabase): slice 1 dari database lewat sesi pengguna
 * (RLS aktif), modul lain data contoh. Sesi dicek ulang; gagal -> melempar (error boundary), TIDAK
 * diam-diam jatuh ke data contoh. Tidak di-cache: data pribadi, per pengguna.
 */
export async function loadServerSnapshot(): Promise<Snapshot> {
  await requireUserId();
  const client = await createSupabaseServerClient();
  return loadSnapshot(createServerRepositories(client));
}
