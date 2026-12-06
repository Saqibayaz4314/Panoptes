/**
 * Console navigation — single source of truth for the sidebar and the
 * mobile menu. Routes are unchanged; only the grouping/labels are new.
 * Access control is NOT decided here: pages and API routes keep enforcing
 * roles and plan limits (lib/roles.ts, lib/billing/gate.ts).
 */

export type NavIconKey =
  | "dashboard" | "vms" | "storage" | "kubernetes" | "cost" | "anomalies"
  | "optimization" | "security" | "drift" | "alerts" | "approvals"
  | "executive" | "copilot" | "audit" | "plans" | "settings";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconKey;
}

export interface NavGroup {
  /** null = ungrouped (rendered without a heading). */
  label: string | null;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [{ href: "/", label: "Overview", icon: "dashboard" }],
  },
  {
    label: "Inventory",
    items: [
      { href: "/vms", label: "Virtual machines", icon: "vms" },
      { href: "/storage", label: "Storage", icon: "storage" },
      { href: "/kubernetes", label: "Kubernetes", icon: "kubernetes" },
    ],
  },
  {
    label: "Cost",
    items: [
      { href: "/billing", label: "Cost analysis", icon: "cost" },
      { href: "/anomalies", label: "Cost anomalies", icon: "anomalies" },
      { href: "/optimization", label: "Savings", icon: "optimization" },
    ],
  },
  {
    label: "Risk & operations",
    items: [
      { href: "/security", label: "Security", icon: "security" },
      { href: "/security/events", label: "Security events", icon: "audit" },
      { href: "/iac-drift", label: "Terraform drift", icon: "drift" },
      { href: "/alerts", label: "Alerts", icon: "alerts" },
      { href: "/action-requests", label: "Approvals", icon: "approvals" },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/executive", label: "Executive report", icon: "executive" },
      { href: "/copilot", label: "AI Copilot", icon: "copilot" },
    ],
  },
  {
    label: "Organization",
    items: [
      { href: "/audit-log", label: "Audit log", icon: "audit" },
      { href: "/plans", label: "Plans", icon: "plans" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}
