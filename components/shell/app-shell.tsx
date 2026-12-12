"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BottomNav } from "./bottom-nav";
import { DataModeNotice } from "./data-mode-notice";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  // Setelah pindah menu, fokus ke konten utama (pembaca layar) tanpa menggulir.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    main.current?.focus({ preventScroll: true });
  }, [path]);

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <Sidebar />
      <div className="wrap">
        <Header />
        <main id="main" ref={main} tabIndex={-1} style={{ outline: "none" }}><DataModeNotice />{children}</main>
      </div>
      <BottomNav />
    </>
  );
}
