import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { DialogProvider } from "@/components/modal/dialog-provider";
import { AppProvider } from "@/components/providers/app-provider";
import { ToastProvider } from "@/components/providers/toast";
import { AppShell } from "@/components/shell/app-shell";
import { readAuthEnv, resolveAuthMode } from "@/lib/auth/mode";
import { cookieNames, isVisitor } from "@/lib/auth/visitor";
import { readDataModeEnv, resolveDataMode } from "@/lib/data-mode";
import { todayInJakarta } from "@/lib/domain/time";
import { loadServerSnapshot } from "@/lib/server/initial-data";

/** Data pribadi per pengguna: tidak boleh di-cache bersama atau diprarender. */
export const dynamic = "force-dynamic";

/**
 * Demo hanya bila permintaan tidak membawa jejak sesi apa pun. Selain itu jalur data nyata, yang memverifikasi sesi
 * sendiri dan gagal dengan galat: TIDAK pernah jatuh ke demo diam-diam.
 */
async function isDemo(): Promise<boolean> {
  const auth = resolveAuthMode(readAuthEnv());
  if (!auth.ok) throw new Error(`Auth mode misconfigured: ${auth.reason}`);
  return auth.mode === "supabase" && isVisitor(cookieNames((await cookies()).getAll()));
}

/** Judul, deskripsi, dan gambar pratinjau tautan untuk demo; aplikasi nyata memakai metadata akar apa adanya. */
export async function generateMetadata(): Promise<Metadata> {
  if (!(await isDemo())) return {};
  const host = (await headers()).get("host") ?? "localhost";
  const title = "LIFLOO: Personal Life OS (live demo)";
  const description = "A personal dashboard for money, tasks, habits, goals and journal. Interactive portfolio demo with invented data.";
  const images = [{ url: "/showcase-og.png", width: 1200, height: 630, alt: "LIFLOO overview dashboard with sample data" }];
  return {
    title: { default: title, template: "%s · LIFLOO demo" }, description,
    metadataBase: new URL(`${host.startsWith("localhost") ? "http" : "https"}://${host}`),
    openGraph: { type: "website", siteName: "LIFLOO", title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const dm = resolveDataMode(readDataModeEnv());
  if (!dm.ok) throw new Error(`Data mode misconfigured: ${dm.reason}`);
  const demo = await isDemo();
  const supabase = !demo && dm.mode === "supabase";
  const today = supabase || demo ? todayInJakarta() : undefined;
  const initial = supabase ? await loadServerSnapshot(today) : undefined;
  // Toast dan dialog dipasang ulang DI DALAM AppProvider agar isinya boleh memakai useApp().
  return (
    <AppProvider key={demo ? "demo" : "real"} mode={demo ? "memory" : dm.mode} implicit={!demo && dm.implicit} initial={initial} today={today} showcase={demo}>
      <ToastProvider>
        <DialogProvider>
          <AppShell>{children}</AppShell>
        </DialogProvider>
      </ToastProvider>
    </AppProvider>
  );
}
