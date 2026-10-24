"use client";

import { ShieldAlert } from "lucide-react";

import StatCard from "@/components/StatCard";
import type { SecuritySummary } from "@/lib/api";

/**
 * SecuritySummaryCard — open security findings from the last synced scan.
 * Red ink only when critical/high findings exist; the whole card links to
 * /security. "0" is worded as "no open findings", never "secure".
 */
export default function SecuritySummaryCard({ summary }: { summary: SecuritySummary }) {
  const total = summary.critical + summary.high + summary.medium + summary.low;
  const alarming = summary.critical + summary.high > 0;

  const hintParts: string[] = [];
  if (summary.critical > 0) hintParts.push(`${summary.critical} critical`);
  if (summary.high > 0) hintParts.push(`${summary.high} high`);
  if (summary.medium > 0) hintParts.push(`${summary.medium} medium`);
  if (summary.low > 0) hintParts.push(`${summary.low} low`);

  return (
    <StatCard
      href="/security"
      label="Open security findings"
      value={total}
      icon={<ShieldAlert aria-hidden="true" />}
      variant={alarming ? "error" : "default"}
      hint={total === 0 ? "none in the last scan" : hintParts.join(" · ")}
      className="h-full"
    />
  );
}
