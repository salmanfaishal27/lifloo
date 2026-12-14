"use client";

import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";

/**
 * Modul yang BELUM tersambung database saat DATA_MODE=supabase (kosong, tulis ditolak): Knowledge dan Growth
 * (Notion menyusul). Finance, Agenda (kalender; banner bila tabelnya tak tersedia), Settings, Habits, Goals, Journal, Health, Commitments, Assets, Activities
 * (tugas/inbox), Top 3/Links/Focus, Insights tersimpan / dihitung dari database. Activities menampilkan banner
 * "belum disiapkan" bila tabelnya belum ada (migrasi belum diterapkan).
 */
const SAMPLE = ["/knowledge", "/growth"];
const matches = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Pemberitahuan jujur tentang sumber data: modul yang belum tersambung KOSONG dan menolak tulis (bukan data contoh),
 * dan DATA_MODE yang belum diisi di staging/production berarti seluruh aplikasi adalah data contoh.
 */
export function DataModeNotice() {
  const { mode, implicit, data } = useApp();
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
        <b>Not connected yet.</b> This module is not saved to the database yet, so it stays empty and nothing you add here is kept. A Notion connection is planned.
      </Alert>
    );
  }
  if (mode === "supabase" && data.modules?.activities === false && matches(path, ["/overview", "/activities", "/commitments"])) {
    return (
      <Alert kind="wn" icon="alert" role="alert" style={{ margin: "0 0 12px" }}>
        <b>Activities database is not set up yet.</b> Tasks, inbox notes and bill payments cannot be saved until the database update is applied; they appear empty for now. Everything else shows your saved data.
      </Alert>
    );
  }
  if (mode === "supabase" && data.modules?.agenda === false && matches(path, ["/overview"])) {
    return (
      <Alert kind="wn" icon="alert" role="alert" style={{ margin: "0 0 12px" }}>
        <b>The agenda database is not available.</b> Calendar events appear empty and cannot be saved right now. Everything else shows your saved data.
      </Alert>
    );
  }
  return null;
}
