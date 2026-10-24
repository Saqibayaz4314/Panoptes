"use client";

/**
 * AnomalyBanner — notice for unreviewed cost anomalies. Uses the shared
 * warning tokens (a nudge, not a failure) with an icon and an explicit action.
 */

import Link from "next/link";
import { ArrowRight, TrendingUp } from "lucide-react";

export default function AnomalyBanner({ count }: { count: number }) {
  if (count <= 0) return null;

  return (
    <Link
      href="/anomalies"
      className="group flex items-center gap-3 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 transition-colors hover:bg-warning-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <TrendingUp aria-hidden="true" className="h-5 w-5 shrink-0 text-warning" />
      <span className="min-w-0 flex-1 text-sm text-foreground">
        <strong className="font-semibold">
          {count} cost anomal{count > 1 ? "ies" : "y"} detected
        </strong>{" "}
        — spend is deviating from its recent baseline.
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warning">
        Review
        <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
      </span>
    </Link>
  );
}
