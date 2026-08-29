"use client";

import Link from "next/link";
import { Boxes } from "lucide-react";

import StatCard from "@/components/StatCard";
import type { K8sOverviewSummary } from "@/lib/api";

/**
 * K8sSummaryCard — dashboard-home snapshot of the Kubernetes fleet
 * (Phase 2 Module B). Mirrors the SecuritySummaryCard pattern: one
 * StatCard wrapped in a Link to /kubernetes. Zero clusters degrades
 * gracefully to a neutral card.
 */
export default function K8sSummaryCard({
  summary,
}: {
  summary: K8sOverviewSummary;
}) {
  const attention = summary.podsNotRunning > 0;

  const hintParts: string[] = [];
  if (summary.clusters > 0) {
    hintParts.push(`${summary.nodes} nodes`);
    hintParts.push(`${summary.pods} pods`);
    if (attention) {
      hintParts.push(
        `${summary.podsNotRunning} pod${summary.podsNotRunning === 1 ? "" : "s"} not running`
      );
    }
  }

  return (
    <Link
      href="/kubernetes"
      className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Kubernetes: ${summary.clusters} cluster${summary.clusters === 1 ? "" : "s"} connected — review on the Kubernetes page`}
    >
      <StatCard
        label="Kubernetes"
        value={summary.clusters}
        icon={<Boxes aria-hidden="true" className="h-4 w-4" />}
        variant={summary.clusters === 0 ? "default" : attention ? "error" : "primary"}
        hint={
          summary.clusters === 0
            ? "no clusters connected"
            : hintParts.join(" · ")
        }
        className="h-full"
      />
    </Link>
  );
}
