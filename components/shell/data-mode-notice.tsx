"use client";

import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";

/** Modul yang sudah tersimpan di database saat DATA_MODE=supabase (slice 1). */
const PERSISTED = ["/finance", "/settings"];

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
  if (mode === "supabase" && !PERSISTED.some((p) => path === p || path.startsWith(`${p}/`))) {
    return (
      <Alert kind="inf" icon="info" style={{ margin: "0 0 12px" }}>
        <b>Sample data.</b> This module is not connected to the database yet. Finance and Settings are saved; what you see and change here is a demo and resets when you reload.
      </Alert>
    );
  }
  return null;
}
