import { NextResponse, type NextRequest } from "next/server";
import { DEMO_SESSION_COOKIE } from "@/lib/auth/demo-session";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Sign-out: hanya POST (mencegah logout lewat tautan/prefetch lintas situs). Mengakhiri sesi di
 * Supabase (scope lokal) dan menghapus cookie sesi serta cookie demo bila ada.
 */
export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  if (getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut({ scope: "local" });
    } catch { /* tetap hapus cookie di bawah */ }
  }
  // Hapus cookie sesi (sb-*) yang masih ada, apa pun hasil signOut di atas.
  req.cookies.getAll().forEach((c) => {
    if (c.name.startsWith("sb-")) res.cookies.set(c.name, "", { path: "/", maxAge: 0 });
  });
  res.cookies.set(DEMO_SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
