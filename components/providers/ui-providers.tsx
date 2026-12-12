"use client";

import type { ReactNode } from "react";
import { DialogProvider } from "@/components/modal/dialog-provider";
import { ToastProvider } from "./toast";

/**
 * Toast dan dialog tersedia di seluruh aplikasi (termasuk halaman login). Data (AppProvider) hanya
 * dipasang di `app/(app)/layout.tsx` karena memuat data pengguna dari server.
 */
export function UiProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <DialogProvider>{children}</DialogProvider>
    </ToastProvider>
  );
}
