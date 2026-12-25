"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, type CSSProperties } from "react";
import { Icon } from "@/components/ui/icon";
import { useDialog } from "@/components/modal/dialog-provider";
import { BOTTOM_NAV, NAV } from "./nav";

/** Navigasi utama ala dock macOS. Di layar sempit hanya BOTTOM_NAV + tombol More yang tampil (lihat globals.css). */
export function Dock() {
  const path = usePathname();
  const router = useRouter();
  const dlg = useDialog();
  const inMain = BOTTOM_NAV.some((s) => path === `/${s}`);

  function more() {
    dlg.open({
      title: "All menus", nofoot: true,
      render: (f) => (
        <div className="list">
          {NAV.map((n) => (
            <button key={n.slug} type="button" className="li menu-row" onClick={() => { f.close(); router.push(`/${n.slug}`); }}>
              <Icon name={n.icon} size={19} />
              <span className="grow"><span className="t">{n.label}</span><span className="s" style={{ display: "block" }}>{n.desc}{n.phase2 ? " · Phase 2" : ""}</span></span>
              {path === `/${n.slug}` && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      ),
    });
  }

  return (
    <nav className="dock" aria-label="Main navigation">
      {NAV.map((n, i) => (
        <Fragment key={n.slug}>
          {(i === 6 || i === 11) && <span className="gap" aria-hidden="true" />}
          <Link prefetch={false} href={`/${n.slug}`} className={BOTTOM_NAV.includes(n.slug) ? undefined : "off"}
            title={n.phase2 ? `${n.label} · Phase 2` : n.label} aria-current={path === `/${n.slug}` ? "page" : undefined}>
            <span className="tile" style={{ "--t1": n.tint[0], "--t2": n.tint[1] } as CSSProperties}><Icon name={n.icon} size={22} /></span>
            <span className="lb2">{n.label}</span><i aria-hidden="true" />
          </Link>
        </Fragment>
      ))}
      <button type="button" className="more" onClick={more} aria-current={!inMain ? "page" : undefined}>
        <span className="tile"><Icon name="menu" size={22} /></span><span className="lb2">More</span><i aria-hidden="true" />
      </button>
    </nav>
  );
}
