/**
 * Event catalogue + subscription matching for outbound webhooks.
 * Dependency-free so the settings UI can import it too.
 */

export interface KnownEvent {
  name: string;
  label: string;
  group: "Alerts" | "Security" | "Cost" | "Infrastructure" | "Workflow" | "Team";
}

export const KNOWN_EVENTS: readonly KnownEvent[] = [
  { name: "anomaly.detected", label: "Cost anomaly detected", group: "Cost" },
  { name: "budget_alert_triggered", label: "Budget alert triggered", group: "Alerts" },
  { name: "budget_alert_recovered", label: "Budget alert recovered", group: "Alerts" },
  { name: "security.critical_finding", label: "New critical security finding", group: "Security" },
  { name: "security_scan_manual", label: "Security scan run", group: "Security" },
  { name: "drift_check_run", label: "IaC drift check run", group: "Infrastructure" },
  { name: "sync.failed", label: "Cloud account sync failed", group: "Infrastructure" },
  { name: "optimization_scan", label: "Optimization scan run", group: "Cost" },
  { name: "recommendation_updated", label: "Recommendation updated", group: "Cost" },
  { name: "action_request_created", label: "Approval request created", group: "Workflow" },
  { name: "action_request_executed", label: "Approval request executed", group: "Workflow" },
  { name: "action_request_failed", label: "Approval request failed", group: "Workflow" },
  { name: "invitation_created", label: "Member invited", group: "Team" },
  { name: "invitation_revoked", label: "Invitation revoked", group: "Team" },
] as const;

const EVENT_PATTERN = /^[A-Za-z0-9_:.\-*]{1,64}$/;
export const MAX_EVENT_SUBSCRIPTIONS = 50;

/** Normalise + validate a user-supplied subscription list. Throws on junk. */
export function normalizeEventList(input: unknown): string[] {
  if (input === undefined || input === null) return ["*"];
  if (!Array.isArray(input)) throw new Error("events must be an array of strings");
  const out = Array.from(
    new Set(input.map((e) => (typeof e === "string" ? e.trim() : "")).filter(Boolean))
  );
  if (out.length === 0) return ["*"];
  if (out.length > MAX_EVENT_SUBSCRIPTIONS) {
    throw new Error(`At most ${MAX_EVENT_SUBSCRIPTIONS} event subscriptions are allowed`);
  }
  for (const e of out) {
    if (!EVENT_PATTERN.test(e)) throw new Error(`Invalid event name: ${e.slice(0, 40)}`);
  }
  return out.includes("*") ? ["*"] : out;
}

/**
 * "*" matches everything; a trailing "*" matches by prefix ("security.*",
 * "action_request_*"); anything else is an exact match.
 */
export function eventMatches(subscriptions: readonly string[], event: string): boolean {
  return subscriptions.some((s) =>
    s === "*" ? true : s.endsWith("*") ? event.startsWith(s.slice(0, -1)) : s === event
  );
}
