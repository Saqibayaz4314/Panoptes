/**
 * Error thrown by deep layers (not route handlers) when the organization's
 * plan does not include a feature. `toAuthErrorResponse` turns it into the
 * same 402 payload `requireFeature` returns, so API clients see one shape.
 *
 * Standalone (no imports) so low-level modules can throw it without pulling
 * in session / auth code.
 */

export interface PlanRequiredPayload {
  error: string;
  code: "plan_required";
  feature: string;
  featureLabel: string;
  requiredPlan: "pro" | "enterprise";
  reason: "plan" | "payment_failed" | "trial_ended";
}

export class PlanRequiredError extends Error {
  readonly status = 402;
  readonly code = "plan_required" as const;
  constructor(public readonly payload: PlanRequiredPayload) {
    super(payload.error);
    this.name = "PlanRequiredError";
  }
}

export function isPlanRequiredError(err: unknown): err is PlanRequiredError {
  return (
    !!err &&
    typeof err === "object" &&
    (err as { code?: unknown }).code === "plan_required" &&
    typeof (err as { payload?: unknown }).payload === "object"
  );
}
