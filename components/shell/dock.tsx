"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { useDialog } from "@/components/modal/dialog-provider";
import { BOTTOM_NAV, NAV } from "./nav";

/** Navigasi utama ala dock macOS. BOTTOM_NAV + tombol More (semua menu), sama di semua lebar. */
/** Menandai dialog menu terbuka selama isinya terpasang (untuk aria-expanded). */
function WhileMounted({ set, children }: { set: (v: boolean) => void; children: ReactNode }) {
  useEffect(() => { set(true); return () => set(false); }, [set]);
  return children;
}

export function Dock() {
  const path = usePathname();
  const router = useRouter();
  const dlg = useDialog();
  const [open, setOpen] = useState(false);
  const inMain = BOTTOM_NAV.some((s) => path === `/${s}`);

  function more() {
    dlg.open({
      title: "All menus", nofoot: true,
      render: (f) => (
        <WhileMounted set={setOpen}>
        <div className="list">
          {NAV.map((n) => (
            <button key={n.slug} type="button" className="li menu-row" onClick={() => { f.close(); router.push(`/${n.slug}`); }}>
              <Icon name={n.icon} size={19} />
              <span className="grow"><span className="t">{n.label}</span><span className="s" style={{ display: "block" }}>{n.desc}{n.phase2 ? " · Phase 2" : ""}</span></span>
              {path === `/${n.slug}` && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
        </WhileMounted>
      ),
    });
  }

  return (
    <nav className="dock" aria-label="Main navigation">
      {BOTTOM_NAV.map((slug) => {
        const n = NAV.find((x) => x.slug === slug)!;
        return (
          <Link prefetch={false} key={slug} href={`/${slug}`} aria-current={path === `/${slug}` ? "page" : undefined}>
            <span className="tile" style={{ "--t1": n.tint[0], "--t2": n.tint[1] } as CSSProperties}><Icon name={n.icon} size={22} /></span>
            <span className="lb2">{n.label}</span><i aria-hidden="true" />
          </Link>
        );
      })}
      <button type="button" onClick={more} aria-haspopup="dialog" aria-expanded={open} aria-current={!inMain ? "page" : undefined}>
        <span className="tile"><Icon name="menu" size={22} /></span><span className="lb2">More</span><i aria-hidden="true" />
      </button>
    </nav>
  );
}
