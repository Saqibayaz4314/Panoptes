/**
 * Shared chart theme — provider brand colours, a blue/neutral/green
 * categorical ramp for per-service slices, and a tooltip that follows the
 * Operations Atlas surface tokens in light and dark. Cost is data, not a
 * brand colour, so series use the single action hue.
 */

import { formatCurrency } from "@/lib/utils";

export type ProviderKey =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "hetzner"
  | "linode";

export const PROVIDER_KEYS: ProviderKey[] = [
  "aws",
  "gcp",
  "azure",
  "digitalocean",
  "hetzner",
  "linode",
];

/** Provider brand colors — used for lines/bars/dots, never large surfaces. */
export const PROVIDER_COLORS: Record<ProviderKey, string> = {
  aws: "rgb(var(--chart-aws-rgb))",
  gcp: "rgb(var(--chart-gcp-rgb))",
  azure: "rgb(var(--chart-azure-rgb))",
  digitalocean: "rgb(var(--chart-digitalocean-rgb))",
  hetzner: "rgb(var(--chart-hetzner-rgb))",
  linode: "rgb(var(--chart-linode-rgb))",
};

export const PROVIDER_LABELS: Record<ProviderKey, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  hetzner: "Hetzner",
  linode: "Linode",
};

/** Primary series colour (the single action hue). */
export const COST_PRIMARY = "hsl(var(--chart-cost))";
/** @deprecated kept so existing imports keep compiling; use COST_PRIMARY. */
export const COST_AMBER = COST_PRIMARY;

/** Categorical ramp for per-service slices (blue / slate / green family). */
export const CATEGORICAL_RAMP = [
  "rgb(var(--chart-cost-1-rgb))",
  "rgb(var(--chart-cost-2-rgb))",
  "rgb(var(--chart-cost-3-rgb))",
  "rgb(var(--chart-cost-4-rgb))",
  "rgb(var(--chart-cost-5-rgb))",
  "rgb(var(--chart-cost-6-rgb))",
  "rgb(var(--chart-cost-7-rgb))",
  "rgb(var(--chart-cost-8-rgb))",
];
/** @deprecated alias for CATEGORICAL_RAMP. */
export const AMBER_RAMP = CATEGORICAL_RAMP;

/** Muted tone for "previous month" comparison bars. */
export const PREVIOUS_MONTH_COLOR = "rgb(var(--chart-previous-rgb))";

/** Shared axis/grid ink derived from the surface tokens. */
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
 * Tooltip shared by all charts (theme-aware popover surface).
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
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-popover-foreground shadow-popover">
      {label !== undefined && label !== "" ? (
        <p className="mb-1 text-xs font-medium text-muted-foreground">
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
