"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DataModeNotice } from "./data-mode-notice";
import { Dock } from "./dock";
import { Header } from "./header";
import { ShowcaseBar } from "./showcase-bar";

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
      <div className="wrap">
        <ShowcaseBar />
        <Header />
        <main id="main" ref={main} tabIndex={-1} style={{ outline: "none" }}><DataModeNotice />{children}</main>
      </div>
      <Dock />
    </>
  );
}
