import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";

import { cn } from "@/lib/utils";

interface StatCardTrend {
  /** Display value, e.g. "+12.4%" or "-$38". */
  value: string;
  direction: "up" | "down";
  /** Whether the movement is good news (green) or bad news (red). */
  positive?: boolean;
}

interface StatCardProps {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  trend?: StatCardTrend;
  /** "cost" renders the amber billing accent; "primary" uses the teal accent;
   * "error" uses the red alert accent (security findings, failing states). */
  variant?: "default" | "cost" | "primary" | "error";
  /** Optional small caption under the value, e.g. "vs last month". */
  hint?: string;
  className?: string;
}

const VARIANT_STYLES = {
  default: {
    card: "",
    value: "text-foreground",
    iconWrap: "border-border bg-surface-hover/60 text-muted-foreground",
  },
  cost: {
    card: "border-accent-cost/25",
    value: "text-accent-cost",
    iconWrap: "border-accent-cost/25 bg-accent-cost/10 text-accent-cost",
  },
  primary: {
    card: "border-accent-primary/25",
    value: "text-accent-primary",
    iconWrap: "border-accent-primary/25 bg-accent-primary/10 text-accent-primary",
  },
  error: {
    card: "border-accent-error/25",
    value: "text-accent-error",
    iconWrap: "border-accent-error/25 bg-accent-error/10 text-accent-error",
  },
} as const;

/**
 * Reusable metric card for the dashboard overview — spec §3.3 (4).
 */
export default function StatCard({
  label,
  value,
  icon,
  trend,
  variant = "default",
  hint,
  className,
}: StatCardProps) {
  const styles = VARIANT_STYLES[variant];
  const trendPositive = trend ? (trend.positive ?? trend.direction === "up") : false;

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-lg border border-border bg-surface p-4 transition-colors",
        "hover:bg-surface-hover/70 focus-within:ring-2 focus-within:ring-ring",
        styles.card,
        className
      )}
    >
      {/* subtle corner glow for accented variants */}
      {variant !== "default" ? (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -right-10 -top-10 h-24 w-24 rounded-full blur-2xl",
            variant === "cost"
              ? "bg-accent-cost/10"
              : variant === "error"
                ? "bg-accent-error/10"
                : "bg-accent-primary/10"
          )}
        />
      ) : null}

      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {label}
        </p>
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
              styles.iconWrap
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>

      <p
        className={cn(
          "mt-2 font-display text-2xl font-semibold tabular-nums tracking-tight",
          styles.value
        )}
      >
        {value}
      </p>

      {trend || hint ? (
        <div className="mt-2 flex items-center gap-2 text-xs">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium tabular-nums",
                trendPositive ? "text-accent-success" : "text-accent-error"
              )}
            >
              {trend.direction === "up" ? (
                <TrendingUp aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <TrendingDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {trend.value}
            </span>
          ) : null}
          {hint ? <span className="text-muted-foreground">{hint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
