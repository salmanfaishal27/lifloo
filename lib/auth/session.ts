import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Pemeriksaan ulang di server action / route handler / adapter data (middleware saja tidak cukup).
 * Mengembalikan id pengguna atau null. Memakai getClaims() (tanda tangan diverifikasi).
 */
export async function getSessionUserId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}

export async function requireUserId(): Promise<string> {
  const id = await getSessionUserId();
  if (!id) throw new Error("UNAUTHENTICATED");
  return id;
}
