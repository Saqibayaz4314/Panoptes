import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Primary call-to-action — rendered as a link button when href is given. */
  actionLabel?: string;
  actionHref?: string;
  /** Escape hatch: render any custom action(s) instead of the default button. */
  action?: ReactNode;
  /** "panel" = dashed outlined card; "bare" = plain centered content. */
  variant?: "panel" | "bare";
  className?: string;
}

/**
 * Actionable empty state — spec §3.3 (5): never a blank screen,
 * always a clear next step.
 */
export default function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionHref,
  action,
  variant = "panel",
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 py-12 text-center",
        variant === "panel" &&
          "rounded-lg border border-dashed border-border bg-surface/40",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex h-12 w-12 items-center justify-center rounded-full border",
          "border-accent-primary/25 bg-accent-primary/10 text-accent-primary",
          "shadow-[0_0_28px_-6px] shadow-accent-primary/30"
        )}
      >
        <Icon className="h-5 w-5" strokeWidth={2} />
      </span>

      <h3 className="mt-4 font-display text-base font-semibold text-foreground">
        {title}
      </h3>
      {description ? (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}

      {action ?? (
        actionLabel ? (
          <Button
            asChild={Boolean(actionHref)}
            className="mt-5 bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
          >
            {actionHref ? <Link href={actionHref}>{actionLabel}</Link> : actionLabel}
          </Button>
        ) : null
      )}
    </div>
  );
}
