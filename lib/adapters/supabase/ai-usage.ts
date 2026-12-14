import type { SupabaseClient } from "@supabase/supabase-js";
import type { AiUsage, AiUsageStore } from "../../ai/usage";
import { toRepoError } from "./db";

const KEY = "aiUsage";
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** Penghitung pemakaian AI di app_settings (tanpa migrasi). RLS membatasi ke pemilik. */
export function createSupabaseAiUsage(client: SupabaseClient): AiUsageStore {
  return {
    async get() {
      const r = await client.from("app_settings").select("value").eq("key", KEY).limit(1);
      if (r.error) throw toRepoError(r.error, "aiUsage.get");
      const v = (r.data as { value?: Record<string, unknown> }[] | null)?.[0]?.value;
      if (!v || typeof v !== "object") return null;
      return { h: String(v.h ?? ""), hn: num(v.hn), d: String(v.d ?? ""), dn: num(v.dn) };
    },
    async put(u: AiUsage) {
      const upd = await client.from("app_settings").update({ value: u }).eq("key", KEY).select("key");
      if (upd.error) throw toRepoError(upd.error, "aiUsage.update");
      if ((upd.data as unknown[] | null)?.length) return;
      const ins = await client.from("app_settings").insert({ key: KEY, value: u });
      if (!ins.error) return;
      if (ins.error.code === "23505") {
        const again = await client.from("app_settings").update({ value: u }).eq("key", KEY);
        if (!again.error) return;
        throw toRepoError(again.error, "aiUsage.update");
      }
      throw toRepoError(ins.error, "aiUsage.insert");
    },
  };
}
