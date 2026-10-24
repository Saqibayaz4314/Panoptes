"use client";

import { Boxes } from "lucide-react";

import StatCard from "@/components/StatCard";
import type { K8sOverviewSummary } from "@/lib/api";

/** Kubernetes fleet snapshot. Zero clusters is a neutral, explicit state. */
export default function K8sSummaryCard({ summary }: { summary: K8sOverviewSummary }) {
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
    <StatCard
      href="/kubernetes"
      label="Kubernetes clusters"
      value={summary.clusters}
      icon={<Boxes aria-hidden="true" />}
      variant={attention ? "error" : "default"}
      hint={summary.clusters === 0 ? "none connected" : hintParts.join(" · ")}
      className="h-full"
    />
  );
}
