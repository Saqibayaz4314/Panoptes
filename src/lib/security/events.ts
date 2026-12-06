/**
 * Security event ingestion (SECURITY_UPGRADE_SPEC Slice B).
 *
 * `logSecurityEvent` is the single write path into the SecurityEvent
 * collection. Contract mirrors `logAudit` (src/lib/audit.ts): awaited so
 * callers can rely on the write, but failures are swallowed + logged — a
 * security-event write must never take down the action it records.
 *
 * `normalizeSecurityEventInput` is the pure, Mongo-free sanitizer shared by
 * the helper and the CSP report route; it enforces type/severity enums and
 * bounds every attacker-influenced string field (the CSP report body is
 * fully browser-controlled).
 */

import { connectDB } from "@/lib/db";
import SecurityEvent from "@/models/SecurityEvent";
import {
  SECURITY_EVENT_SEVERITIES,
  SECURITY_EVENT_TYPES,
  type SecurityEventSeverity,
  type SecurityEventType,
} from "@/models/SecurityEvent";

const MAX_SOURCE_IP = 64;
const MAX_USER_AGENT = 300;
const MAX_URI = 2048;
const MAX_DIRECTIVE = 300;
const MAX_DETAILS_KEYS = 30;

const DEFAULT_SEVERITY: Record<SecurityEventType, SecurityEventSeverity> = {
  login_failure: "medium",
  account_locked: "high",
  totp_failure: "medium",
  rate_limited: "low",
  csp_violation: "low",
  security_scan: "low",
  finding_critical: "critical",
  session_revoked: "medium",
  org_ip_denied: "high",
};

export interface SecurityEventInput {
  type: string;
  severity?: string;
  sourceIp?: string | null;
  userAgent?: string | null;
  documentUri?: string | null;
  blockedUri?: string | null;
  violatedDirective?: string | null;
  details?: unknown;
}

export interface NormalizedSecurityEvent {
  type: SecurityEventType;
  severity: SecurityEventSeverity;
  sourceIp?: string;
  userAgent?: string;
  documentUri?: string;
  blockedUri?: string;
  violatedDirective?: string;
  details: Record<string, unknown>;
}

function boundedString(
  value: unknown,
  max: number
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function sanitizeDetails(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>);
  for (const [key, v] of entries.slice(0, MAX_DETAILS_KEYS)) {
    // Keep only JSON-serializable primitives; everything else is dropped.
    if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    ) {
      out[key.slice(0, 100)] = v;
    }
  }
  return out;
}

/**
 * Pure sanitizer: validates the type/severity enums and bounds every
 * string field. Returns null when the event type is not recognised — the
 * caller must reject rather than store unknown event kinds.
 */
export function normalizeSecurityEventInput(
  input: SecurityEventInput
): NormalizedSecurityEvent | null {
  const type = (SECURITY_EVENT_TYPES as readonly string[]).includes(input.type)
    ? (input.type as SecurityEventType)
    : null;
  if (!type) return null;

  const severity = (
    SECURITY_EVENT_SEVERITIES as readonly string[]
  ).includes(input.severity ?? "")
    ? (input.severity as SecurityEventSeverity)
    : DEFAULT_SEVERITY[type];

  const normalized: NormalizedSecurityEvent = {
    type,
    severity,
    details: sanitizeDetails(input.details),
  };
  const sourceIp = boundedString(input.sourceIp, MAX_SOURCE_IP);
  if (sourceIp) normalized.sourceIp = sourceIp;
  const userAgent = boundedString(input.userAgent, MAX_USER_AGENT);
  if (userAgent) normalized.userAgent = userAgent;
  const documentUri = boundedString(input.documentUri, MAX_URI);
  if (documentUri) normalized.documentUri = documentUri;
  const blockedUri = boundedString(input.blockedUri, MAX_URI);
  if (blockedUri) normalized.blockedUri = blockedUri;
  const violatedDirective = boundedString(
    input.violatedDirective,
    MAX_DIRECTIVE
  );
  if (violatedDirective) normalized.violatedDirective = violatedDirective;

  return normalized;
}

/**
 * Append a security event for `organizationId`. Unknown types are rejected
 * (null) without a write. Awaited; failures are logged, never thrown.
 */
export async function logSecurityEvent(
  organizationId: string,
  input: SecurityEventInput,
  userId?: string | null
): Promise<boolean> {
  const normalized = normalizeSecurityEventInput(input);
  if (!normalized) {
    console.error(`[security-events] rejected unknown event type "${input.type}"`);
    return false;
  }
  try {
    await connectDB();
    await SecurityEvent.create({
      organizationId,
      userId: userId ?? null,
      ...normalized,
    });
    return true;
  } catch (err) {
    console.error(`[security-events] failed to record "${normalized.type}"`, err);
    return false;
  }
}
