"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { resetShowcase } from "@/lib/showcase/store";

/** Penanda demo publik di atas header: data contoh, reset, dan tombol masuk (tampilan saja). */
export function ShowcaseBar() {
  const { showcase } = useApp();
  const dlg = useDialog();
  if (!showcase) return null;
  const reset = () => dlg.open({
    title: "Reset the demo?", submit: "Reset demo",
    render: () => <p style={{ color: "var(--tx)" }}>Your changes in this browser are removed and the original sample data comes back.</p>,
    onSubmit: () => { resetShowcase(); },
  });
  return (
    <div className="demo" role="note" aria-label="Demo information">
      <Badge kind="wn">Demo data</Badge>
      <span className="demo-t">Everything here is invented.<span className="demo-x"> Your changes stay in this browser.</span></span>
      <button type="button" className="btn sm" onClick={reset}>Reset</button>
      <Link prefetch={false} href="/login" className="btn sm pri">Log in</Link>
    </div>
  );
}
