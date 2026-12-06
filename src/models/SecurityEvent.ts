import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const SECURITY_EVENT_TYPES = [
  "login_failure",
  "account_locked",
  "totp_failure",
  "rate_limited",
  "csp_violation",
  "security_scan",
  "finding_critical",
  "session_revoked",
  "org_ip_denied",
] as const;
export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

export const SECURITY_EVENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type SecurityEventSeverity = (typeof SECURITY_EVENT_SEVERITIES)[number];

/**
 * Security event log (SECURITY_UPGRADE_SPEC Slice B). Append-only stream of
 * security-relevant occurrences per organization: failed logins, lockouts,
 * TOTP failures, CSP violations reported by browsers, critical scan
 * findings, session revocations and IP-allowlist denials. Written by
 * `logSecurityEvent` (src/lib/security/events.ts) — fire-and-forget, never
 * allowed to break the action it records (same contract as logAudit).
 *
 * CSP violations are the only event type that can arrive without a session;
 * those rows keep `userId` empty and are attributed to the org when the
 * reporting browser holds a valid session cookie.
 */
const securityEventSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    type: { type: String, enum: SECURITY_EVENT_TYPES, required: true },
    severity: { type: String, enum: SECURITY_EVENT_SEVERITIES, required: true },
    sourceIp: { type: String, trim: true, maxlength: 64 },
    userAgent: { type: String, trim: true, maxlength: 300 },
    /** Page the violation was reported from (CSP reports only). */
    documentUri: { type: String, trim: true, maxlength: 2048 },
    /** Resource the browser blocked (CSP reports only). */
    blockedUri: { type: String, trim: true, maxlength: 2048 },
    /** Directive that was violated (CSP reports only). */
    violatedDirective: { type: String, trim: true, maxlength: 300 },
    details: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

securityEventSchema.index({ organizationId: 1, createdAt: -1 });
securityEventSchema.index({ organizationId: 1, type: 1, createdAt: -1 });

export type SecurityEventDoc = InferSchemaType<typeof securityEventSchema>;
export type SecurityEventHydrated = HydratedDocument<SecurityEventDoc>;

const SecurityEvent =
  mongoose.models.SecurityEvent ??
  mongoose.model<SecurityEventDoc>("SecurityEvent", securityEventSchema);

export default SecurityEvent as mongoose.Model<SecurityEventDoc>;
