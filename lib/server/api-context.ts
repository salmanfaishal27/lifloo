import { createSupabaseAiUsage } from "@/lib/adapters/supabase/ai-usage";
import { createSupabaseActivities, createSupabaseLife, createSupabaseSlice } from "@/lib/adapters/supabase";
import type { ApiContext, ApiDeps } from "@/lib/api/router";
import { userIdFromClient } from "@/lib/auth/session";
import { readDataModeEnv, resolveDataMode } from "@/lib/data-mode";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Konteks per request untuk /api/v1: klien Supabase milik pengguna (cookie sesi + kunci publishable,
 * RLS aktif; TANPA service_role) dan adapter di atasnya. Sesi dicek ulang di sini (getClaims) walau
 * middleware sudah memeriksanya. DATA_MODE bukan `supabase` -> API mati (503), tidak diam-diam memakai data lain.
 */
async function getContext(): Promise<ApiContext | null> {
  const dm = resolveDataMode(readDataModeEnv());
  if (!dm.ok || dm.mode !== "supabase") throw new Error("DATA_MODE is not supabase");
  const client = await createSupabaseServerClient();
  const userId = await userIdFromClient(client);
  if (!userId) return null;
  const { settings, ...finance } = createSupabaseSlice(client);
  return { userId, finance, settings, life: createSupabaseLife(client), activities: createSupabaseActivities(client),
    ai: { usage: createSupabaseAiUsage(client), env: () => ({ ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL }) },
    work: { env: () => ({ NOTION_API_KEY: process.env.NOTION_API_KEY, NOTION_DATABASE_ID: process.env.NOTION_DATABASE_ID }) },
    calendar: { url: () => process.env.GOOGLE_CALENDAR_ICS_URL, isOwner: async () => (await client.rpc("is_owner")).data === true } };
}

export const productionApiDeps: ApiDeps = { getContext };
