"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createContainer, type Container } from "@/lib/container";
import type { DataMode } from "@/lib/data-mode";
import {
  CHECKIN_WINDOW_DAYS, addDays, buildCheckinSet, formatDate, getToday, monthOf, type CheckinSet, type Snapshot, type SuggestionDismissal, type WidgetPref,
} from "@/lib/domain";
import { mergeLayout } from "@/lib/domain/layout";
import { createMemoryRepositories } from "@/lib/adapters/memory";
import { loadSnapshot, type Repositories } from "@/lib/repositories";
import { SIGNED_OUT_KEY } from "@/lib/auth/client";
import { browserStorage, loadShowcase, saveShowcase } from "@/lib/showcase/store";
import { unhandledRepoMessage } from "@/lib/repositories/errors";
import { useToast } from "./toast";

interface AppContext {
  data: Snapshot;
  repos: Repositories;
  /** Muat ulang snapshot dari repository setelah mutasi. */
  refresh(): Promise<void>;
  today: string;
  /** Bulan berjalan `YYYY-MM` (dari `today`). */
  month: string;
  /** Sumber data aktif. `supabase` = modul terhubung tersimpan di database; modul lain kosong dan menolak tulis. */
  mode: DataMode;
  /** DATA_MODE kosong di staging/production (masa transisi): data contoh, TIDAK tersimpan. */
  implicit: boolean;
  /** Demo portofolio publik: data karangan, perubahan hanya di browser pengunjung, tanpa server. */
  showcase: boolean;
  /** Format tanggal sesuai preferensi pengguna. */
  fmt(d?: string | null): string;
  checkinSet: CheckinSet;
  /** Snooze/dismiss saran Financial Health (per perangkat, lewat DismissalRepository). */
  dismissals: SuggestionDismissal[];
  setDismissals(list: SuggestionDismissal[]): void;
}
const Ctx = createContext<AppContext | null>(null);
export function useApp(): AppContext {
  const c = useContext(Ctx);
  if (!c) throw new Error("AppProvider not found");
  return c;
}

const LAYOUT_KEY = "lifloo_layout";

export interface AppProviderProps {
  children: ReactNode;
  mode?: DataMode;
  implicit?: boolean;
  /** Snapshot dari server (wajib untuk mode supabase). */
  initial?: Snapshot;
  /** Hari ini (Asia/Jakarta) dari server untuk mode supabase; memory memakai tanggal contoh. */
  today?: string;
  showcase?: boolean;
}

export function AppProvider({ children, mode = "memory", implicit = false, initial, today, showcase = false }: AppProviderProps) {
  // Snapshot berjendela (supabase): muat ulang memakai jendela yang sama agar payload & saldo konsisten.
  const [snapOpts] = useState(() => (initial?.history && today
    ? { windowStart: initial.history.windowStart, checkinsSince: addDays(today, -CHECKIN_WINDOW_DAYS) } : {}));
  const [container] = useState<Container>(() => createContainer({
    mode, initial, showcaseToday: showcase ? today : undefined, checkinsSince: "checkinsSince" in snapOpts ? snapOpts.checkinsSince : undefined,
    onUnauthenticated: () => { if (typeof window !== "undefined") window.location.assign("/login?reason=expired"); },
  }));
  const [data, setData] = useState<Snapshot>(container.initial);
  const reposRef = useRef(container.repositories);
  const [dismissals, setDismissals] = useState<SuggestionDismissal[]>([]);
  const toast = useToast();

  // Penanganan terpusat: tulisan ke modul yang belum tersimpan di database (NotConnectedError) atau kegagalan
  // repository lain yang tidak ditangani handler UI tampil sebagai toast galat, bukan hilang diam-diam.
  useEffect(() => {
    let last = { msg: "", at: 0 };
    const onRejection = (e: PromiseRejectionEvent) => {
      const msg = unhandledRepoMessage(e.reason);
      if (!msg) return;
      e.preventDefault();
      const now = Date.now();
      if (msg === last.msg && now - last.at < 1500) return;
      last = { msg, at: now };
      toast(msg, "alert");
    };
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, [toast]);

  const refresh = useCallback(async () => {
    const snap = await loadSnapshot(reposRef.current, snapOpts);
    setData(snap);
    if (showcase && today) saveShowcase(snap, today);
  }, [snapOpts, showcase, today]);

  // Showcase: perubahan pengunjung dipulihkan dari browsernya setelah hidrasi (server selalu merender data awal).
  useEffect(() => {
    const saved = showcase && today ? loadShowcase(today, container.initial) : null;
    if (!saved) return;
    reposRef.current = { ...createMemoryRepositories(saved, { today: () => today! }), dismissals: reposRef.current.dismissals };
    setData(saved);
  }, [showcase, today, container]);

  // Data nyata tidak boleh tersisa di layar setelah Sign out: di tab lain, atau saat tombol Back memulihkan halaman dari memori.
  useEffect(() => {
    if (mode !== "supabase") return;
    const onStorage = (e: StorageEvent) => { if (e.key === SIGNED_OUT_KEY) window.location.reload(); };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onShow);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("pageshow", onShow); };
  }, [mode]);

  // Tata letak Overview disimpan di perangkat (seperti mockup) setelah hidrasi.
  useEffect(() => {
    try {
      const merged = mergeLayout(JSON.parse(browserStorage(showcase)?.getItem(LAYOUT_KEY) ?? "null"), data.workspace.widgets.map((w) => w.id));
      if (!merged) return;
      reposRef.current.workspace.update({ widgets: merged }).then(refresh, () => {});
    } catch { /* abaikan data layout rusak */ }
    // sekali saat mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dismissal dimuat setelah hidrasi (localStorage tidak ada saat SSR).
  useEffect(() => {
    let live = true;
    reposRef.current.dismissals.list().then((l) => { if (live) setDismissals(l); }, () => {});
    return () => { live = false; };
  }, []);

  const todayValue = today ?? getToday();
  const value = useMemo<AppContext>(() => ({
    data, repos: reposRef.current, refresh, today: todayValue, month: monthOf(todayValue), mode, implicit, showcase, dismissals, setDismissals,
    fmt: (d) => formatDate(d, data.workspace.prefs.dateFormat),
    checkinSet: buildCheckinSet(data.checkins),
  }), [data, refresh, dismissals, todayValue, mode, implicit, showcase]);

  return (
    <Ctx.Provider value={value}>{children}</Ctx.Provider>
  );
}

export function saveLayout(w: WidgetPref[], demo: boolean): void {
  try { browserStorage(demo)?.setItem(LAYOUT_KEY, JSON.stringify(w)); } catch { /* penyimpanan penuh/diblokir */ }
}
