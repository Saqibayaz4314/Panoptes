/**
 * Shared chart theme for the billing charts — provider brand colors, the
 * amber cost ramp for service donuts, and a dark tooltip consistent with
 * the Panoptes surface tokens.
 */

import { formatCurrency } from "@/lib/utils";

export type ProviderKey = "aws" | "gcp" | "azure";

export const PROVIDER_KEYS: ProviderKey[] = ["aws", "gcp", "azure"];

/** Provider brand colors — used for lines/bars/dots, never large surfaces. */
export const PROVIDER_COLORS: Record<ProviderKey, string> = {
  aws: "rgb(var(--chart-aws-rgb))",
  gcp: "rgb(var(--chart-gcp-rgb))",
  azure: "rgb(var(--chart-azure-rgb))",
};

export const PROVIDER_LABELS: Record<ProviderKey, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
};

/** The signature billing accent. */
export const COST_AMBER = "hsl(var(--chart-cost))";

/** Amber ramp for per-service donut slices — warm, high-contrast on dark. */
export const AMBER_RAMP = [
  "rgb(var(--chart-cost-1-rgb))",
  "rgb(var(--chart-cost-2-rgb))",
  "rgb(var(--chart-cost-3-rgb))",
  "rgb(var(--chart-cost-4-rgb))",
  "rgb(var(--chart-cost-5-rgb))",
  "rgb(var(--chart-cost-6-rgb))",
  "rgb(var(--chart-cost-7-rgb))",
  "rgb(var(--chart-cost-8-rgb))",
];

/** Muted tone for "previous month" comparison bars. */
export const PREVIOUS_MONTH_COLOR = "rgb(var(--chart-previous-rgb))";

/** Shared axis/grid ink derived from the dark surface tokens. */
export const CHART_GRID = "hsl(var(--chart-grid))";
export const CHART_TICK = "hsl(var(--chart-tick))";

/** Compact currency label for axes ($1.2k instead of $1,234.56). */
export function compactCurrency(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  }
  return `$${Math.round(value)}`;
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

/**
 * Dark surface tooltip shared by all billing charts.
 */
export function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-md border border-border bg-surface-hover/95 px-3 py-2 shadow-xl shadow-black/40 backdrop-blur-sm">
      {label !== undefined && label !== "" ? (
        <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {label}
        </p>
      ) : null}
      <ul className="space-y-0.5">
        {payload.map((entry, i) => (
          <li key={i} className="flex items-center gap-2 text-xs">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ background: entry.color ?? COST_AMBER }}
            />
            <span className="text-muted-foreground">{entry.name}</span>
            <span className="ml-auto pl-3 font-medium tabular-nums text-foreground">
              {typeof entry.value === "number"
                ? formatCurrency(entry.value)
                : entry.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
