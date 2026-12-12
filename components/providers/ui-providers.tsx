"use client";

import type { ReactNode } from "react";
import { DialogProvider } from "@/components/modal/dialog-provider";
import { AppProvider } from "./app-provider";
import { ToastProvider } from "./toast";

/**
 * Data, toast, dan dialog tersedia di seluruh aplikasi (termasuk halaman login).
 * Dialog berada di dalam AppProvider sehingga isinya boleh memakai `useApp()`.
 */
export function UiProviders({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      <ToastProvider>
        <DialogProvider>{children}</DialogProvider>
      </ToastProvider>
    </AppProvider>
  );
}
