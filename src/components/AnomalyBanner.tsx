"use client";

/**
 * AnomalyBanner — "heads up" strip for unreviewed cost anomalies
 * (Phase 2 Module A). Amber --accent-cost styling per spec §1.5: this is a
 * nudge, not a failure — budget alerts keep the red treatment.
 */

import Link from "next/link";
import { Activity, ArrowRight } from "lucide-react";

export default function AnomalyBanner({ count }: { count: number }) {
  if (count <= 0) return null;

  return (
    <Link
      href="/anomalies"
      className="group flex items-center gap-3 rounded-lg border border-accent-cost/40 bg-accent-cost/10 px-4 py-3 transition-colors hover:bg-accent-cost/15 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Activity
        aria-hidden="true"
        className="h-5 w-5 shrink-0 text-accent-cost"
      />
      <span className="min-w-0 flex-1 text-sm text-foreground">
        <strong className="font-semibold">
          {count} cost anomal{count > 1 ? "ies" : "y"} detected
        </strong>{" "}
        — spend is deviating from its recent baseline
        {count > 1 ? " on some services" : ""}.
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent-cost">
        Review anomalies
        <ArrowRight
          aria-hidden="true"
          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
        />
      </span>
    </Link>
  );
}
