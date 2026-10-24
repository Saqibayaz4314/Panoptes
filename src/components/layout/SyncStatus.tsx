"use client";

import * as React from "react";
import { AlertTriangle, CircleCheck, CircleDashed } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatExactUtc, getFreshness } from "@/lib/freshness";

interface SyncStatusProps {
  lastSyncedAt?: Date | string | null;
  /** Override the stale threshold (minutes). */
  staleAfterMinutes?: number;
  /** "inline" = single line (topbar); "block" = label + exact time (cards). */
  variant?: "inline" | "block";
  /** Append the exact UTC timestamp to the inline label (page headers). */
  showExact?: boolean;
  className?: string;
}

/**
 * States the age of the cached snapshot in words, an icon and an exact
 * timestamp (tooltip / block variant). Never colour-only: fresh, stale and
 * never-synced each have a different icon and wording.
 *
 * Hydration-safe: the server render and first client render use the exact UTC
 * time; after mount it switches to a relative label that re-ticks every 30s.
 */
export default function SyncStatus({
  lastSyncedAt,
  staleAfterMinutes,
  variant = "inline",
  showExact = false,
  className,
}: SyncStatusProps) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const exact = formatExactUtc(lastSyncedAt);
  const f = getFreshness(lastSyncedAt, now ?? Date.now(), staleAfterMinutes);

  let Icon = CircleCheck;
  let tone = "text-muted-foreground";
  let label: string;
  let detail: string | null = null;

  if (f.state === "never" || f.state === "invalid") {
    Icon = CircleDashed;
    label = "Not synced yet";
    detail = "No completed sync. Connect a cloud account and run a sync to populate data.";
  } else if (f.state === "stale") {
    Icon = AlertTriangle;
    tone = "text-warning";
    label = now === null ? `Last sync ${exact}` : `Last sync ${f.relative}`;
    detail = "Data may be out of date.";
  } else {
    label = now === null ? `Synced ${exact}` : `Synced ${f.relative}`;
  }

  return (
    <span
      suppressHydrationWarning
      title={exact ? `Last sync: ${exact}` : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 text-xs",
        variant === "block" && "items-start",
        tone,
        className
      )}
    >
      <Icon aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0", variant === "block" && "mt-0.5")} />
      {variant === "inline" ? (
        <span>
          {label}
          {showExact && exact && now !== null ? (
            <span className="text-muted-foreground"> · {exact}</span>
          ) : null}
          {f.state === "stale" ? <span className="sr-only">. {detail}</span> : null}
        </span>
      ) : (
        <span className="flex flex-col">
          <span className="font-medium">{label}</span>
          {exact ? <span className="text-muted-foreground">{exact}</span> : null}
          {detail ? <span className="text-muted-foreground">{detail}</span> : null}
        </span>
      )}
    </span>
  );
}
