import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./icon";

export function Widget({ id, title, sub, className = "", children, grip = false, right }: { id?: string; title: string; sub?: string; className?: string; children: ReactNode; grip?: boolean; right?: ReactNode }) {
  return (
    <section id={id} className={`w ${className}`} aria-label={title}>
      <div className="wh">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {right}
        {grip && <Icon name="grip" size={16} className="grip" />}
      </div>
      {children}
    </section>
  );
}

export function PageHead({ sub, children }: { sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="pg">
      <p className="sub">{sub}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{children}</div>
    </div>
  );
}

export function Stat({ label, value, style, valueStyle }: { label: string; value: ReactNode; style?: CSSProperties; valueStyle?: CSSProperties }) {
  return (
    <div className="stat" style={style}>
      <span>{label}</span>
      <b style={valueStyle}>{value}</b>
    </div>
  );
}

export function Alert({ kind = "er", icon = "alert", children, role, style }: { kind?: "er" | "inf" | "ok" | "wn"; icon?: IconName; children: ReactNode; role?: string; style?: CSSProperties }) {
  return (
    <div className={`al ${kind === "er" ? "" : kind}`} role={role} style={style}>
      <Icon name={icon} size={16} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Chip({ icon, children }: { icon?: IconName; children: ReactNode }) {
  return <span className="chip">{icon && <Icon name={icon} size={12} />}{children}</span>;
}

export function Phase2Note({ children }: { children: ReactNode }) {
  return (
    <div className="ph">
      <Icon name="info" size={16} />
      <div><b>Phase 2 — quick preview.</b> {children}</div>
    </div>
  );
}

export interface TabDef<K extends string> { key: K; label: string; chip?: string; disabled?: boolean; adornment?: ReactNode }
export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: TabDef<K>[]; value: K; onChange?: (k: K) => void; label?: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" className="tab" role="tab" aria-selected={value === t.key} disabled={t.disabled}
          style={t.disabled ? { opacity: 0.6 } : undefined} onClick={() => onChange?.(t.key)}>
          {t.label}
          {t.adornment}
          {t.chip && <span className="chip" style={{ lineHeight: 1.4 }}>{t.chip}</span>}
        </button>
      ))}
    </div>
  );
}

export function Check({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className="hit" role="checkbox" aria-checked={on} aria-label={label} onClick={onToggle}>
      <span className="cb" aria-hidden="true" data-on={on ? "" : undefined}>{on && <Icon name="check" size={14} />}</span>
    </button>
  );
}

export function MoodBadge({ mood }: { mood: number }) {
  const L: Record<number, string> = { 1: "Very low", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };
  if (!mood) return null;
  return <span className="mood b-ac bdg"><Icon name={`m${mood}` as IconName} size={14} />{mood} · {L[mood]}</span>;
}
export const MOOD_LABELS: Record<number, string> = { 1: "Very low", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };
