import { Badge, type BadgeKind } from "@/components/ui/badge";
import { Icon, type IconName } from "@/components/ui/icon";
import { clamp, MONTHS_SHORT, type IndicatorStatus, type OverallKey, type SuggestionPriority, type SuggestionTarget } from "@/lib/domain";

type AnyStatus = IndicatorStatus | "info";

export const STATUS_UI: Record<AnyStatus, { kind: BadgeKind; icon: IconName; label: string }> = {
  ok: { kind: "ok", icon: "check", label: "On track" },
  attention: { kind: "wn", icon: "alert", label: "Needs attention" },
  risk: { kind: "er", icon: "stop", label: "At risk" },
  "no-data": { kind: "mu", icon: "info", label: "Not enough data" },
  info: { kind: "in", icon: "info", label: "For information" },
};

/** Status selalu ikon + teks, tidak pernah hanya warna. */
export function StatusBadge({ status, label }: { status: AnyStatus; label?: string }) {
  const s = STATUS_UI[status];
  return <Badge kind={s.kind} icon={s.icon}>{label ?? s.label}</Badge>;
}

export const OVERALL_UI: Record<OverallKey, { kind: BadgeKind; icon: IconName }> = {
  healthy: { kind: "ok", icon: "shield" },
  attention: { kind: "wn", icon: "alert" },
  risk: { kind: "er", icon: "stop" },
  "no-data": { kind: "in", icon: "info" },
};

export function OverallBadge({ k, label, large }: { k: OverallKey; label: string; large?: boolean }) {
  const o = OVERALL_UI[k];
  return <Badge kind={o.kind} icon={o.icon} className={large ? "lg" : ""}>{label}</Badge>;
}

export const PRIORITY_UI: Record<SuggestionPriority, { kind: BadgeKind; icon: IconName; label: string }> = {
  1: { kind: "er", icon: "stop", label: "Critical" },
  2: { kind: "wn", icon: "alert", label: "High" },
  3: { kind: "ac", icon: "info", label: "Medium" },
  4: { kind: "mu", icon: "dot", label: "Low" },
};

export const TARGET_ROUTES: Record<SuggestionTarget, { href: string; tab?: "accounts" | "transactions" | "budgets" | "categories" }> = {
  commitments: { href: "/commitments" },
  accounts: { href: "/finance?tab=accounts", tab: "accounts" },
  transactions: { href: "/finance?tab=transactions", tab: "transactions" },
  budgets: { href: "/finance?tab=budgets", tab: "budgets" },
  categories: { href: "/finance?tab=categories", tab: "categories" },
  goals: { href: "/goals" },
  settings: { href: "/settings?tab=health" },
};

/** "1–12 Dec 2026" atau "13 Nov – 12 Dec 2026". */
export function rangeLabel(a: string, b: string): string {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${MONTHS_SHORT[m2 - 1]} ${y2}`;
  return `${d1} ${MONTHS_SHORT[m1 - 1]}${y1 === y2 ? "" : ` ${y1}`} – ${d2} ${MONTHS_SHORT[m2 - 1]} ${y2}`;
}

export function dayLabel(s: string, withYear = false): string {
  const [y, m, d] = s.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** Meter dengan penanda ambang. `marks` = [posisi 0–100, label]. Nilai juga tersedia sebagai teks. */
export function Meter({ pct, status, marks, label }: { pct: number; status: IndicatorStatus; marks: [number, string][]; label: string }) {
  const kind = status === "attention" ? "wn" : status === "risk" ? "er" : "ok";
  const p = clamp(pct, 0, 100);
  return (
    <div className="mt">
      <div className={`bar ${kind}`} role="img" aria-label={`${label}: meter at ${Math.round(p)} percent of its scale`}><i style={{ width: `${p}%` }} /></div>
      {marks.map(([at, t]) => (
        <span key={t}>
          <u style={{ left: `${at}%` }} />
          <s className={at < 12 ? "l" : at > 88 ? "r" : ""} style={{ left: `${at}%` }}>{t}</s>
        </span>
      ))}
    </div>
  );
}

export function SourceChips({ items }: { items: [IconName, string][] }) {
  return (
    <div className="src">
      {items.map(([icon, t]) => <span className="chip" key={t}><Icon name={icon} size={12} />{t}</span>)}
    </div>
  );
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
