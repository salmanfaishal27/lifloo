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
  if (value === "High") return <Badge kind="er" icon="up">High</Badge>;
  if (value === "Medium") return <Badge kind="wn" icon="dot">Medium</Badge>;
  return <Badge kind="mu" icon="down">Low</Badge>;
}

export function TaskStatusBadge({ value }: { value: TaskStatus }) {
  if (value === "Done") return <Badge kind="ok" icon="check">Done</Badge>;
  if (value === "In progress") return <Badge kind="in" icon="clock">In progress</Badge>;
  return <Badge kind="mu" icon="dot">Not started</Badge>;
}

export function BillStatusBadge({ value }: { value: BillStatus }) {
  if (value === "Paid") return <Badge kind="ok" icon="check">Paid</Badge>;
  if (value === "Overdue") return <Badge kind="er" icon="alert">Overdue</Badge>;
  return <Badge kind="wn" icon="clock">Unpaid</Badge>;
}

export function BudgetBadge({ status }: { status: BudgetStatus }) {
  const kind: BadgeKind = status.level === "melebihi" ? "er" : status.level === "hampir" ? "wn" : "ok";
  const icon: IconName = status.level === "aman" ? "check" : "alert";
  return <Badge kind={kind} icon={icon}>{status.label}</Badge>;
}
