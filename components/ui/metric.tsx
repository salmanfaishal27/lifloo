import { clamp } from "@/lib/domain";

export type BarKind = "" | "er" | "wn";

export function ProgressBar({ label, pct, kind = "", className = "" }: { label: string; pct: number; kind?: BarKind; className?: string }) {
  return (
    <div className={`bar ${kind} ${className}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${clamp(pct, 0, 100)}%` }} />
    </div>
  );
}

export function Metric({ label, value, pct, kind = "" }: { label: string; value: string; pct: number; kind?: BarKind }) {
  return (
    <div>
      <div className="met"><span>{label}</span><b>{value}</b></div>
      <ProgressBar label={label} pct={pct} kind={kind} />
    </div>
  );
}
