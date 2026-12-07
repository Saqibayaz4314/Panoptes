/**
 * Which console pages belong to which paid feature (client-safe).
 * Used by the sidebar (lock icons) and the route gate (upgrade prompt).
 * The SERVER still enforces independently — see lib/billing/gate.ts.
 */

import type { FeatureKey } from "@/lib/billing/entitlements";

export interface RouteFeature {
  prefix: string;
  feature: FeatureKey;
  title: string;
  /** One honest sentence on what the page does. */
  blurb: string;
  bullets: string[];
}

export const ROUTE_FEATURES: RouteFeature[] = [
  {
    prefix: "/billing",
    feature: "cost_analytics",
    title: "Cost analytics",
    blurb: "See what you spend across AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode — by service, by month, with a forecast.",
    bullets: ["Spend trend and breakdown by service", "End-of-month forecast", "Excel export of every chart"],
  },
  {
    prefix: "/anomalies",
    feature: "cost_analytics",
    title: "Cost anomalies",
    blurb: "Get flagged when a service's spend jumps away from its normal pattern.",
    bullets: ["Daily anomaly detection on synced costs", "Review and dismiss workflow", "Dashboard banner for new anomalies"],
  },
  {
    prefix: "/optimization",
    feature: "savings_recommendations",
    title: "Savings recommendations",
    blurb: "Idle, oversized and untagged resources, ranked by the money you'd save.",
    bullets: ["Idle and right-sizing findings", "Estimated monthly savings", "Snooze and export recommendations"],
  },
  {
    prefix: "/security",
    feature: "security_scanning",
    title: "Security scanning",
    blurb: "Public buckets, world-open ports and other posture risks, found on every sync.",
    bullets: ["Severity-ranked findings", "Per-resource evidence", "CSV export"],
  },
  {
    prefix: "/iac-drift",
    feature: "iac_drift",
    title: "Terraform drift",
    blurb: "Compare Terraform state with what is actually running and see what drifted.",
    bullets: ["Upload and check Terraform state", "Added / removed / changed resources", "Drift export"],
  },
  {
    prefix: "/kubernetes",
    feature: "kubernetes",
    title: "Kubernetes",
    blurb: "Clusters, nodes, pods, deployments, events and metrics in the same console.",
    bullets: ["Connect EKS, GKE, AKS or self-managed clusters", "Pod logs, restart and scale", "Events and metrics"],
  },
  {
    prefix: "/executive",
    feature: "executive_reports",
    title: "Executive report",
    blurb: "A one-page summary of spend, risk and savings for people who don't open the console.",
    bullets: ["Spend, security and savings summary", "PDF and Excel export"],
  },
  {
    prefix: "/action-requests",
    feature: "approval_workflows",
    title: "Action requests",
    blurb: "Require a second person to approve risky changes before they run.",
    bullets: ["Request → approve → execute flow", "Full audit trail", "Role-based approvers"],
  },
  {
    prefix: "/copilot",
    feature: "ai_copilot",
    title: "AI Copilot",
    blurb: "Ask questions about your cloud in plain language, grounded in your own synced data.",
    bullets: ["Answers from your inventory, costs and findings", "Unlimited questions", "Conversation history"],
  },
];

export function routeFeatureFor(pathname: string): RouteFeature | null {
  return (
    ROUTE_FEATURES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)) ?? null
  );
}
