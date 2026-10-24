"use client";

/**
 * CostTrendChart — 6-month spend trend. An amber gradient area carries the
 * overall total while thin provider-brand lines show each cloud's share.
 * Client-only render: Recharts measures the DOM, so we mount after hydrate.
 */

import * as React from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CHART_GRID,
  CHART_TICK,
  ChartTooltip,
  COST_PRIMARY,
  PROVIDER_COLORS,
  PROVIDER_KEYS,
  PROVIDER_LABELS,
  compactCurrency,
} from "./chartTheme";

export interface TrendPoint {
  month: string;
  label: string;
  total: number;
  aws: number;
  gcp: number;
  azure: number;
}

interface CostTrendChartProps {
  series: TrendPoint[];
  className?: string;
}

export default function CostTrendChart({ series, className }: CostTrendChartProps) {
  // Recharts needs a laid-out DOM; rendering only after mount keeps SSR
  // markup and client markup identical (no hydration warnings).
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div
        className={className}
        style={{ height: 280 }}
        aria-hidden="true"
      />
    );
  }

  return (
    <div className={className} style={{ height: 280 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={series}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        >
          <defs>
            <linearGradient id="costTrendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COST_PRIMARY} stopOpacity={0.28} />
              <stop offset="100%" stopColor={COST_PRIMARY} stopOpacity={0.02} />
            </linearGradient>
          </defs>

          <CartesianGrid
            stroke={CHART_GRID}
            strokeDasharray="3 6"
            vertical={false}
          />
          <XAxis
            dataKey="label"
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
            cursor={{ stroke: CHART_GRID, strokeWidth: 1 }}
          />

          <Area
            type="monotone"
            dataKey="total"
            name="Overall"
            stroke={COST_PRIMARY}
            strokeWidth={2}
            fill="url(#costTrendFill)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
          />
          {PROVIDER_KEYS.map((provider) => (
            <Line
              key={provider}
              type="monotone"
              dataKey={provider}
              name={PROVIDER_LABELS[provider]}
              stroke={PROVIDER_COLORS[provider]}
              strokeWidth={1.6}
              strokeDasharray={provider === "azure" ? "5 3" : undefined}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
