"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { resetShowcase } from "@/lib/showcase/store";

/** Penanda demo di atas header, selalu terlihat (sticky) supaya pemilik tidak mengira demo adalah datanya. */
export function ShowcaseBar() {
  const { showcase } = useApp();
  const dlg = useDialog();
  const path = usePathname();
  if (!showcase) return null;
  const reset = () => dlg.open({
    title: "Reset the demo?", submit: "Reset demo",
    render: () => <p style={{ color: "var(--tx)" }}>Your changes in this browser are removed and the original sample data comes back.</p>,
    onSubmit: () => { resetShowcase(); },
  });
  return (
    <div className="demo" role="note" aria-label="Demo information">
      <Badge kind="wn">Demo data</Badge>
      <span className="demo-t"><span className="demo-x">Everything here is invented. Your changes stay in this browser.</span></span>
      <Link prefetch={false} href="/about" className="btn sm">About<span className="demo-x"> this project</span></Link>
      <button type="button" className="btn sm" onClick={reset}>Reset</button>
      <Link prefetch={false} href={`/login?next=${encodeURIComponent(path)}`} className="btn sm pri">Log in</Link>
    </div>
  );
}
