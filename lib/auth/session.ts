import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Id pengguna dari klaim JWT yang tanda tangannya diverifikasi (getClaims), atau null. */
export async function userIdFromClient(supabase: Pick<SupabaseClient, "auth">): Promise<string | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}

/**
 * Pemeriksaan ulang di server action / route handler / adapter data (middleware saja tidak cukup).
 * Mengembalikan id pengguna atau null. Memakai getClaims() (tanda tangan diverifikasi).
 */
export async function getSessionUserId(): Promise<string | null> {
  return userIdFromClient(await createSupabaseServerClient());
}

export async function requireUserId(): Promise<string> {
  const id = await getSessionUserId();
  if (!id) throw new Error("UNAUTHENTICATED");
  return id;
}
