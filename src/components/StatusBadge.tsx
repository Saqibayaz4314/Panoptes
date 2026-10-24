import type { ComponentType } from "react";

import { AlertTriangle, CircleCheck, HelpCircle, Square } from "lucide-react";

import { cn } from "@/lib/utils";

export type ResourceStatus = "running" | "stopped" | "error" | "unknown";

const STATUS_META: Record<
  ResourceStatus,
  {
    label: string;
    Icon: ComponentType<{ className?: string }>;
    textClass: string;
    tintClass: string;
    borderClass: string;
  }
> = {
  running: {
    label: "Running",
    Icon: CircleCheck,
    textClass: "text-success",
    tintClass: "bg-success-muted",
    borderClass: "border-success-border",
  },
  stopped: {
    label: "Stopped",
    Icon: Square,
    textClass: "text-error",
    tintClass: "bg-error-muted",
    borderClass: "border-error-border",
  },
  error: {
    label: "Error",
    Icon: AlertTriangle,
    textClass: "text-error",
    tintClass: "bg-error-muted",
    borderClass: "border-error-border",
  },
  unknown: {
    label: "Unknown",
    Icon: HelpCircle,
    textClass: "text-muted-foreground",
    tintClass: "bg-muted",
    borderClass: "border-border",
  },
};

interface StatusBadgeProps {
  status: ResourceStatus;
  /** Override the default label (e.g. localize it). */
  label?: string;
  className?: string;
}

/**
 * Status is always icon + color + text together — spec §3.3 (2).
 */
export default function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  const { Icon } = meta;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        meta.borderClass,
        meta.tintClass,
        meta.textClass,
        className
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {label ?? meta.label}
    </span>
  );
}
