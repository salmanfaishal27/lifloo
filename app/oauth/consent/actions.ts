"use server";

import { redirect } from "next/navigation";
import { requireUserId } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Setujui atau tolak permintaan OAuth, lalu kembali ke klien lewat URL yang diberikan Supabase. */
export async function decide(formData: FormData): Promise<void> {
  await requireUserId();
  const id = String(formData.get("authorization_id") ?? "");
  const approve = formData.get("decision") === "approve";
  const { oauth } = (await createSupabaseServerClient()).auth;
  const opts = { skipBrowserRedirect: true };
  const { data, error } = approve ? await oauth.approveAuthorization(id, opts) : await oauth.denyAuthorization(id, opts);
  // redirect() melempar; jangan dibungkus try/catch.
  redirect(error || !data?.redirect_url ? "/oauth/consent?error=1" : data.redirect_url);
}
