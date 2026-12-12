"use client";

import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";

/**
 * Modul yang MASIH data contoh saat DATA_MODE=supabase: tugas (Notion), Knowledge (Notion), Growth (Notion).
 * Finance, Settings, Habits, Goals, Journal, Health, Commitments, Assets, Insights tersimpan / dihitung dari database.
 */
const SAMPLE = ["/activities", "/knowledge", "/growth"];
const matches = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Pemberitahuan jujur tentang sumber data: modul di luar slice 1 adalah DATA CONTOH (tidak tersimpan),
 * dan DATA_MODE yang belum diisi di staging/production berarti seluruh aplikasi adalah data contoh.
 */
export function DataModeNotice() {
  const { mode, implicit } = useApp();
  const path = usePathname() ?? "";
  if (implicit) {
    return (
      <Alert kind="wn" icon="alert" role="alert" style={{ margin: "0 0 12px" }}>
        <b>Sample data only.</b> The data source (DATA_MODE) is not configured on this deployment, so everything you see is demo data and nothing you enter is saved.
      </Alert>
    );
  }
  if (mode === "supabase" && matches(path, SAMPLE)) {
    return (
      <Alert kind="inf" icon="info" style={{ margin: "0 0 12px" }}>
        <b>Sample data.</b> This module is not connected to the database yet (tasks, Knowledge and Growth are planned for Notion). What you see and change here is a demo and resets when you reload.
      </Alert>
    );
  }
  if (mode === "supabase" && matches(path, ["/overview"])) {
    return (
      <Alert kind="inf" icon="info" style={{ margin: "0 0 12px" }}>
        <b>Partly sample data.</b> Finance, habits, goals, journal and health here are your saved data. Tasks, inbox, agenda and quick-link widgets are demo content for now and reset when you reload.
      </Alert>
    );
  }
  return null;
}
