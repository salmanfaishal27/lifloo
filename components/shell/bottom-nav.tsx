"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { useDialog } from "@/components/modal/dialog-provider";
import { BOTTOM_NAV, NAV } from "./nav";

export function BottomNav() {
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
            <button key={n.slug} type="button" className="li" style={{ background: "none", border: 0, borderBottom: "1px solid #2b2435", color: "var(--tx)", minHeight: 48, textAlign: "left" }}
              onClick={() => { f.close(); router.push(`/${n.slug}`); }}>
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
    <nav className="bnav" aria-label="Bottom navigation">
      {BOTTOM_NAV.map((slug) => {
        const n = NAV.find((x) => x.slug === slug)!;
        return (
          <Link prefetch={false} key={slug} href={`/${slug}`} aria-current={path === `/${slug}` ? "page" : undefined}>
            <Icon name={n.icon} size={21} /><span>{n.label}</span>
          </Link>
        );
      })}
      <button type="button" onClick={more} aria-current={!inMain ? "page" : undefined}>
        <Icon name="menu" size={21} /><span>More</span>
      </button>
    </nav>
  );
}

