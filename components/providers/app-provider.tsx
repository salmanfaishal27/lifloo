"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createContainer, type Container } from "@/lib/container";
import {
  buildCheckinSet, formatDate, getToday, type CheckinSet, type Snapshot, type SuggestionDismissal, type WidgetPref,
} from "@/lib/domain";
import { loadSnapshot, type Repositories } from "@/lib/repositories";

interface AppContext {
  data: Snapshot;
  repos: Repositories;
  /** Muat ulang snapshot dari repository setelah mutasi. */
  refresh(): Promise<void>;
  today: string;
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

export function AppProvider({ children }: { children: ReactNode }) {
  const [container] = useState<Container>(() => createContainer());
  const [data, setData] = useState<Snapshot>(container.initial);
  const reposRef = useRef(container.repositories);
  const [dismissals, setDismissals] = useState<SuggestionDismissal[]>([]);

  const refresh = useCallback(async () => {
    setData(await loadSnapshot(reposRef.current));
  }, []);

  // Tata letak Overview disimpan di perangkat (seperti mockup) setelah hidrasi.
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null") as WidgetPref[] | null;
      if (!Array.isArray(raw)) return;
      const ids = data.workspace.widgets.map((w) => w.id);
      const ok = raw.filter((w) => ids.includes(w.id));
      ids.forEach((id) => { if (!ok.some((w) => w.id === id)) ok.push({ id, on: true }); });
      reposRef.current.workspace.update({ widgets: ok.map((w) => ({ id: w.id, on: !!w.on })) }).then(refresh);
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

  const value = useMemo<AppContext>(() => ({
    data, repos: reposRef.current, refresh, today: getToday(), dismissals, setDismissals,
    fmt: (d) => formatDate(d, data.workspace.prefs.dateFormat),
    checkinSet: buildCheckinSet(data.checkins),
  }), [data, refresh, dismissals]);

  return (
    <Ctx.Provider value={value}>{children}</Ctx.Provider>
  );
}

export function saveLayout(w: WidgetPref[]): void {
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(w)); } catch { /* penyimpanan penuh/diblokir */ }
}
