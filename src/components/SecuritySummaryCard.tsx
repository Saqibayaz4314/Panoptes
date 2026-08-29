"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import StatCard from "@/components/StatCard";
import type { SecuritySummary } from "@/lib/api";

/**
 * SecuritySummaryCard — dashboard-home snapshot of open security posture
 * findings (Phase 2 Module D, spec §4.5). Keeps the existing color
 * language: critical/high → --accent-error (red), medium/low →
 * --accent-cost (amber). Links through to the /security page.
 */
export default function SecuritySummaryCard({
  summary,
}: {
  summary: SecuritySummary;
}) {
  const total =
    summary.critical + summary.high + summary.medium + summary.low;
  const alarming = summary.critical + summary.high > 0;

  const hintParts: string[] = [];
  if (summary.critical > 0) hintParts.push(`${summary.critical} critical`);
  if (summary.high > 0) hintParts.push(`${summary.high} high`);
  if (summary.medium > 0) hintParts.push(`${summary.medium} medium`);
  if (summary.low > 0) hintParts.push(`${summary.low} low`);

  return (
    <Link
      href="/security"
      className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Security posture: ${total} open finding${total === 1 ? "" : "s"} — review on the Security page`}
    >
      <StatCard
        label="Security findings"
        value={total}
        icon={<ShieldAlert aria-hidden="true" className="h-4 w-4" />}
        variant={total === 0 ? "default" : alarming ? "error" : "cost"}
        hint={total === 0 ? "posture clean" : hintParts.join(" · ")}
        className="h-full"
      />
    </Link>
  );
}
