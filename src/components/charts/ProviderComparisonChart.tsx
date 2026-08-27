"use client";

/**
 * ProviderComparisonChart — grouped bars comparing each provider's spend in
 * the current month against the previous one. Current bars use provider
 * brand colors; previous-month bars sit in a muted slate for contrast.
 */

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CHART_GRID,
  CHART_TICK,
  ChartTooltip,
  PREVIOUS_MONTH_COLOR,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  compactCurrency,
  type ProviderKey,
} from "./chartTheme";

export interface ProviderComparisonRow {
  provider: ProviderKey;
  current: number;
  previous: number;
}

interface ProviderComparisonChartProps {
  rows: ProviderComparisonRow[];
  className?: string;
}

export default function ProviderComparisonChart({
  rows,
  className,
}: ProviderComparisonChartProps) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  if (!mounted) {
    return <div className={className} style={{ height: 260 }} aria-hidden="true" />;
  }

  const data = rows.map((row) => ({
    name: PROVIDER_LABELS[row.provider],
    provider: row.provider,
    previous: row.previous,
    current: row.current,
  }));

  return (
    <div className={className} style={{ height: 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={6}>
          <CartesianGrid
            stroke={CHART_GRID}
            strokeDasharray="3 6"
            vertical={false}
          />
          <XAxis
            dataKey="name"
            tick={{ fill: CHART_TICK, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: CHART_GRID }}
          />
          <YAxis
            tickFormatter={compactCurrency}
            tick={{ fill: CHART_TICK, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ fill: "rgba(255,255,255,0.03)" }}
          />

          <Bar
            dataKey="previous"
            name="Previous month"
            fill={PREVIOUS_MONTH_COLOR}
            radius={[3, 3, 0, 0]}
            maxBarSize={34}
          />
          <Bar dataKey="current" name="This month" radius={[3, 3, 0, 0]} maxBarSize={34}>
            {data.map((row) => (
              <Cell key={row.provider} fill={PROVIDER_COLORS[row.provider]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
