"use client";

import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";

/**
 * Modul yang BELUM tersambung database saat DATA_MODE=supabase (kosong, tulis ditolak): Activities (database menyusul),
 * Knowledge dan Growth (Notion menyusul). Finance, Settings, Habits, Goals, Journal, Health, Commitments, Assets,
 * Insights tersimpan / dihitung dari database.
 */
const SAMPLE = ["/activities", "/knowledge", "/growth"];
const matches = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Pemberitahuan jujur tentang sumber data: modul yang belum tersambung KOSONG dan menolak tulis (bukan data contoh),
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
        <b>Not connected yet.</b> This module is not saved to the database yet, so it stays empty and nothing you add here is kept. {path.startsWith("/activities") ? "Saving Activities to the database is planned next." : "A Notion connection is planned."}
      </Alert>
    );
  }
  if (mode === "supabase" && matches(path, ["/overview"])) {
    return (
      <Alert kind="inf" icon="info" style={{ margin: "0 0 12px" }}>
        <b>Some widgets are not connected yet.</b> Tasks, inbox, agenda, Top 3 and links are empty and cannot be saved for now. Finance, habits, goals, journal, health and bills show your saved data.
      </Alert>
    );
  }
  return null;
}
