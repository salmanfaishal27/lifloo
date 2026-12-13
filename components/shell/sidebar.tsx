"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { Icon } from "@/components/ui/icon";
import { NAV } from "./nav";

export function Sidebar() {
  const path = usePathname();
  return (
    <nav className="side" aria-label="Main navigation">
      <div className="logo"><b>L</b><div>LIFLOO<small>Personal Life OS</small></div></div>
      {NAV.map((n, i) => (
        <Fragment key={n.slug}>
          {(i === 6 || i === 11) && <div className="sep" role="presentation" />}
          <Link prefetch={false} href={`/${n.slug}`} className="nav" aria-current={path === `/${n.slug}` ? "page" : undefined}>
            <Icon name={n.icon} size={19} />
            <span>{n.label}</span>
            {n.phase2 && <span className="tag">Phase 2</span>}
          </Link>
        </Fragment>
      ))}
      <div className="foot"><Icon name="shield" size={13} /> Private · owner only<br />UI v0.1 · sample data</div>
    </nav>
  );
}
