import type { ReactNode } from "react";
import Link from "next/link";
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
  /**
   * Only `error` changes ink (value turns red for failing states). `cost` and
   * `primary` are accepted for older call sites and render neutral: a figure
   * is data, not a brand colour (UI-UX-DESIGN.md §3).
   */
  variant?: "default" | "cost" | "primary" | "error";
  /** Optional small caption under the value, e.g. "vs last month". */
  hint?: string;
  /** Makes the whole card a link to the filtered screen behind the number. */
  href?: string;
  /**
   * Distinguishes "zero" from "we have no data". When set the value is
   * replaced by an em-dash and this text explains why (never show $0 for
   * unknown).
   */
  unavailable?: string;
  className?: string;
}

/**
 * Metric card: flat, bordered, label above value. No glows, no tinted icon
 * boxes. Zero and unavailable are different states.
 */
export default function StatCard({
  label,
  value,
  icon,
  trend,
  variant = "default",
  hint,
  href,
  unavailable,
  className,
}: StatCardProps) {
  const trendPositive = trend ? (trend.positive ?? trend.direction === "up") : false;
  const isUnavailable = Boolean(unavailable);

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {icon ? (
          <span aria-hidden="true" className="shrink-0 text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">
            {icon}
          </span>
        ) : null}
      </div>

      <p
        className={cn(
          "mt-1.5 text-2xl font-semibold tabular-nums tracking-tight",
          isUnavailable
            ? "text-muted-foreground"
            : variant === "error"
              ? "text-error"
              : "text-foreground"
        )}
      >
        {isUnavailable ? (
          <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">Unavailable</span>
          </>
        ) : (
          value
        )}
      </p>

      {isUnavailable ? (
        <p className="mt-1.5 text-xs text-muted-foreground">{unavailable}</p>
      ) : trend || hint ? (
        <div className="mt-1.5 flex items-center gap-2 text-xs">
          {trend ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium tabular-nums",
                trendPositive ? "text-success" : "text-error"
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
    </>
  );

  const base = "block rounded-lg border border-border bg-card p-4";

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          base,
          "transition-colors hover:bg-muted/60 motion-reduce:transition-none",
          className
        )}
      >
        {body}
      </Link>
    );
  }

  return <div className={cn(base, className)}>{body}</div>;
}
