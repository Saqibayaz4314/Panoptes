"use client";

/**
 * CostByServiceChart — one provider's current-month spend as an amber
 * donut with a ranked legend. The donut centre carries the provider total.
 */

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { cn, formatCurrency } from "@/lib/utils";
import {
  CATEGORICAL_RAMP,
  ChartTooltip,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderKey,
} from "./chartTheme";

export interface ServiceSlice {
  service: string;
  amount: number;
}

interface CostByServiceChartProps {
  provider: ProviderKey;
  total: number;
  services: ServiceSlice[];
  className?: string;
}

export default function CostByServiceChart({
  provider,
  total,
  services,
  className,
}: CostByServiceChartProps) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-surface p-4 transition-colors hover:bg-surface-hover/50",
        className
      )}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 rounded-full ring-1 ring-border"
          style={{ background: PROVIDER_COLORS[provider] }}
        />
        <h3 className="font-display text-sm font-semibold text-foreground">
          {PROVIDER_LABELS[provider]}
        </h3>
        <span className="ml-auto font-display text-sm font-semibold tabular-nums text-foreground">
          {formatCurrency(total)}
        </span>
      </div>

      {services.length === 0 ? (
        <p className="mt-4 pb-2 text-center text-xs text-muted-foreground">
          No spend recorded this month.
        </p>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          {/* donut */}
          <div className="relative h-32 w-32 shrink-0" aria-hidden="true">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip content={<ChartTooltip />} />
                  <Pie
                    data={services}
                    dataKey="amount"
                    nameKey="service"
                    innerRadius={42}
                    outerRadius={60}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {services.map((slice, i) => (
                      <Cell
                        key={slice.service}
                        fill={CATEGORICAL_RAMP[i % CATEGORICAL_RAMP.length]}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            ) : null}
            {/* centre total */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[10px] text-muted-foreground">
                month
              </span>
              <span className="font-display text-sm font-semibold tabular-nums text-foreground">
                {total >= 1000
                  ? `$${(total / 1000).toFixed(1)}k`
                  : `$${Math.round(total)}`}
              </span>
            </div>
          </div>

          {/* ranked legend */}
          <ul className="min-w-0 flex-1 space-y-1.5">
            {services.slice(0, 5).map((slice, i) => {
              const pct = total > 0 ? (slice.amount / total) * 100 : 0;
              return (
                <li key={slice.service} className="flex items-center gap-2 text-xs">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-[3px]"
                    style={{ background: CATEGORICAL_RAMP[i % CATEGORICAL_RAMP.length] }}
                  />
                  <span className="truncate text-muted-foreground">
                    {slice.service}
                  </span>
                  <span className="ml-auto shrink-0 tabular-nums text-foreground">
                    {formatCurrency(slice.amount)}
                  </span>
                  <span className="w-9 shrink-0 text-right tabular-nums text-muted-foreground">
                    {pct.toFixed(0)}%
                  </span>
                </li>
              );
            })}
            {services.length > 5 ? (
              <li className="pt-0.5 text-[11px] italic text-muted-foreground">
                +{services.length - 5} more service
                {services.length - 5 > 1 ? "s" : ""}
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </div>
  );
}
