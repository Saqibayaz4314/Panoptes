"use client";

/**
 * ResourceMapStrip — the signature element (spec §3.4).
 *
 * A single unified horizontal bar split into AWS / GCP / Azure segments,
 * each sized proportionally to resource count (falling back to spend).
 * Provider brand colors appear only as dots + soft tints — the bar itself
 * belongs to CloudUnify, not to three consoles stitched together.
 */

import * as React from "react";

import { cn, formatCurrency } from "@/lib/utils";
import type { ResourceMapSegment } from "@/lib/api";

const PROVIDER_ORDER = ["aws", "gcp", "azure"] as const;

const PROVIDER_LABEL: Record<string, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
};

/** Per-provider tint + dot styling (kept as full class strings for Tailwind). */
const PROVIDER_SEGMENT_STYLES: Record<
  string,
  { dot: string; tint: string; hoverTint: string; glow: string }
> = {
  aws: {
    dot: "bg-provider-aws",
    tint: "bg-provider-aws/[0.10]",
    hoverTint: "group-hover/segment:bg-provider-aws/[0.18]",
    glow: "shadow-provider-aws/30",
  },
  gcp: {
    dot: "bg-provider-gcp",
    tint: "bg-provider-gcp/[0.12]",
    hoverTint: "group-hover/segment:bg-provider-gcp/[0.20]",
    glow: "shadow-provider-gcp/30",
  },
  azure: {
    dot: "bg-provider-azure",
    tint: "bg-provider-azure/[0.14]",
    hoverTint: "group-hover/segment:bg-provider-azure/[0.22]",
    glow: "shadow-provider-azure/30",
  },
};

interface ResourceMapStripProps {
  segments: ResourceMapSegment[];
  className?: string;
}

export default function ResourceMapStrip({
  segments,
  className,
}: ResourceMapStripProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    // One frame after mount → CSS transitions animate widths from 0.
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const byProvider = new Map(segments.map((s) => [s.provider, s]));
  const totalResources = segments.reduce((sum, s) => sum + s.count, 0);
  // Primary sizing metric: resource count. Fall back to spend when empty.
  const useSpend = totalResources === 0;
  const totalMetric = useSpend
    ? segments.reduce((sum, s) => sum + s.spend, 0)
    : totalResources;

  const ordered = PROVIDER_ORDER.map((provider) => byProvider.get(provider)).filter(
    (s): s is ResourceMapSegment => Boolean(s)
  );

  // Providers with zero share render as a minimal "ghost" sliver.
  const GHOST_WIDTH = 3;
  const activeTotal = ordered
    .filter((s) => (useSpend ? s.spend : s.count) > 0)
    .reduce(
      (sum, s) => sum + ((useSpend ? s.spend : s.count) / (totalMetric || 1)) * 100,
      0
    );
  const ghostCount = ordered.length - ordered.filter((s) => (useSpend ? s.spend : s.count) > 0).length;
  const scale =
    activeTotal > 0 ? (100 - ghostCount * GHOST_WIDTH) / activeTotal : 1;

  return (
    <section
      aria-label="Unified resource map across cloud providers"
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-surface",
        // faint top glow so the strip reads as the focal element
        "shadow-[0_8px_30px_-18px_hsl(var(--accent-primary-hsl)/0.45)]",
        className
      )}
    >
      <div className="flex h-20 w-full items-stretch">
        {ordered.map((segment, index) => {
          const styles = PROVIDER_SEGMENT_STYLES[segment.provider];
          const metric = useSpend ? segment.spend : segment.count;
          const isActive = metric > 0;
          const width = mounted
            ? isActive
                ? `${(metric / (totalMetric || 1)) * 100 * scale}%`
                : `${GHOST_WIDTH}%`
            : "0%";

          return (
            <div
              key={segment.provider}
              role="img"
              aria-label={`${PROVIDER_LABEL[segment.provider]}: ${segment.count} resources, ${formatCurrency(segment.spend)} this month`}
              title={`${PROVIDER_LABEL[segment.provider]} — ${segment.count} resources · ${formatCurrency(segment.spend)} this month`}
              className={cn(
                "group/segment relative flex min-w-0 items-center justify-center overflow-hidden",
                "transition-[width] duration-700 ease-out",
                index > 0 && "border-l border-border/80"
              )}
              style={{ width, transitionDelay: `${index * 140}ms` }}
            >
              {/* provider tint layer */}
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-0 transition-colors duration-300",
                  isActive ? styles.tint : "bg-transparent",
                  isActive && styles.hoverTint,
                  !isActive && "bg-surface-hover/40"
                )}
              />
              {/* subtle vertical sheen */}
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-b from-white/[0.04] to-transparent"
              />

              {isActive ? (
                <div className="relative z-10 flex min-w-0 items-center gap-2 px-2 sm:gap-2.5 sm:px-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/10",
                      styles.dot,
                      "shadow-[0_0_10px_1px]",
                      styles.glow
                    )}
                  />
                  <span className="hidden truncate text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground sm:inline">
                    {PROVIDER_LABEL[segment.provider]}
                  </span>
                  <span className="font-display text-lg font-semibold tabular-nums text-foreground">
                    {segment.count}
                  </span>
                </div>
              ) : (
                // ghost sliver for providers with no resources yet
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative z-10 h-1.5 w-1.5 rounded-full opacity-35",
                    styles.dot
                  )}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* legend row — provider · resources · spend, always readable */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-border/70 bg-surface-hover/30 px-4 py-2">
        {ordered.map((segment) => (
          <span
            key={segment.provider}
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                PROVIDER_SEGMENT_STYLES[segment.provider].dot
              )}
            />
            <span className="font-medium text-foreground/80">
              {PROVIDER_LABEL[segment.provider]}
            </span>
            <span className="tabular-nums">
              {segment.count} res · {formatCurrency(segment.spend)}
            </span>
          </span>
        ))}
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {totalResources} total resources
        </span>
      </div>
    </section>
  );
}
