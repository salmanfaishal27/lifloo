import type { ReactNode } from "react";
import type { Priority, TaskStatus } from "@/lib/domain";
import type { BillStatus } from "@/lib/domain";
import type { BudgetStatus } from "@/lib/domain";
import { Icon, type IconName } from "./icon";

export type BadgeKind = "ok" | "wn" | "er" | "in" | "mu" | "ac";

/** Status selalu berupa teks + ikon, tidak hanya warna. */
export function Badge({ kind, icon, children, className = "" }: { kind: BadgeKind; icon?: IconName; children: ReactNode; className?: string }) {
  return (
    <span className={`bdg b-${kind} ${className}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

export function PriorityBadge({ value }: { value: Priority }) {
  if (value === "Tinggi") return <Badge kind="er" icon="up">Tinggi</Badge>;
  if (value === "Sedang") return <Badge kind="wn" icon="dot">Sedang</Badge>;
  return <Badge kind="mu" icon="down">Rendah</Badge>;
}

export function TaskStatusBadge({ value }: { value: TaskStatus }) {
  if (value === "Selesai") return <Badge kind="ok" icon="check">Selesai</Badge>;
  if (value === "Berjalan") return <Badge kind="in" icon="clock">Berjalan</Badge>;
  return <Badge kind="mu" icon="dot">Belum mulai</Badge>;
}

export function BillStatusBadge({ value }: { value: BillStatus }) {
  if (value === "Dibayar") return <Badge kind="ok" icon="check">Dibayar</Badge>;
  if (value === "Terlambat") return <Badge kind="er" icon="alert">Terlambat</Badge>;
  return <Badge kind="wn" icon="clock">Belum dibayar</Badge>;
}

export function BudgetBadge({ status }: { status: BudgetStatus }) {
  const kind: BadgeKind = status.level === "melebihi" ? "er" : status.level === "hampir" ? "wn" : "ok";
  const icon: IconName = status.level === "aman" ? "check" : "alert";
  return <Badge kind={kind} icon={icon}>{status.label}</Badge>;
}
