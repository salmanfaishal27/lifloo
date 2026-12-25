import { DialogProvider } from "@/components/modal/dialog-provider";
import { AppProvider } from "@/components/providers/app-provider";
import { ToastProvider } from "@/components/providers/toast";
import { AppShell } from "@/components/shell/app-shell";
import { readAuthEnv, resolveAuthMode } from "@/lib/auth/mode";
import { readDataModeEnv, resolveDataMode } from "@/lib/data-mode";
import { todayInJakarta } from "@/lib/domain/time";
import { loadServerSnapshot } from "@/lib/server/initial-data";

/** Data pribadi per pengguna: tidak boleh di-cache bersama atau diprarender. */
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const dm = resolveDataMode(readDataModeEnv());
  if (!dm.ok) throw new Error(`Data mode misconfigured: ${dm.reason}`);
  const auth = resolveAuthMode(readAuthEnv());
  if (!auth.ok) throw new Error(`Auth mode misconfigured: ${auth.reason}`);
  const supabase = dm.mode === "supabase", showcase = auth.mode === "showcase";
  const today = supabase || showcase ? todayInJakarta() : undefined;
  const initial = supabase ? await loadServerSnapshot(today) : undefined;
  // Toast dan dialog dipasang ulang DI DALAM AppProvider agar isinya boleh memakai useApp().
  return (
    <AppProvider mode={dm.mode} implicit={dm.implicit} initial={initial} today={today} showcase={showcase}>
      <ToastProvider>
        <DialogProvider>
          <AppShell>{children}</AppShell>
        </DialogProvider>
      </ToastProvider>
    </AppProvider>
  );
}
