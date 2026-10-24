/**
 * Recommendation snooze / dismissal / risk-acceptance — pure business logic
 * (Feature 5). No Mongoose, no network: the PATCH route validates input with
 * `validateRecommendationAction` and builds the Mongo update with
 * `buildRecommendationUpdate`, and the unit suite tests both directly.
 */

export const SNOOZEABLE_STATUSES = [
  "open",
  "snoozed",
  "dismissed",
  "implemented",
] as const;

export interface RecommendationActionInput {
  status: "open" | "snoozed" | "dismissed" | "implemented";
  /** ISO datetime required when status is "snoozed". */
  snoozedUntil?: string;
  /** Optional dismissal reason (required for accept-risk). */
  reason?: string;
  /** When true, the dismissal is recorded as a risk acceptance. */
  acceptRisk?: boolean;
}

export type RecommendationActionResult =
  | { ok: true; input: RecommendationActionInput }
  | { ok: false; errors: string[] };

/** Min reason length enforced on accept-risk (dismissal reason is optional). */
export const MIN_REASON_LEN = 2;
export const MAX_REASON_LEN = 500;

/** Snooze must target a future instant (rejecting now/past snoozes). */
export function isSnoozeExpired(
  snoozedUntil: Date | string | null | undefined,
  now: Date
): boolean {
  if (!snoozedUntil) return true;
  const t = typeof snoozedUntil === "string" ? new Date(snoozedUntil) : snoozedUntil;
  return isNaN(t.getTime()) || t.getTime() <= now.getTime();
}

/**
 * Validate a PATCH payload for the recommendation route.
 * Rules:
 *   - "snoozed" requires a valid, future `snoozedUntil`
 *   - acceptRisk requires a reason (min 2 chars)
 *   - `reason` when provided must fit 2–500 chars
 */
export function validateRecommendationAction(
  input: RecommendationActionInput,
  now: Date = new Date()
): RecommendationActionResult {
  const errors: string[] = [];

  if (input.status === "snoozed") {
    if (!input.snoozedUntil) {
      errors.push("snoozedUntil is required when snoozing");
    } else if (isSnoozeExpired(input.snoozedUntil, now)) {
      errors.push("snoozedUntil must be a future date");
    }
  }

  if (input.acceptRisk && (!input.reason || input.reason.trim().length < MIN_REASON_LEN)) {
    errors.push("reason is required when accepting risk");
  }

  if (
    input.reason !== undefined &&
    (input.reason.trim().length < MIN_REASON_LEN ||
      input.reason.trim().length > MAX_REASON_LEN)
  ) {
    errors.push(`reason must be ${MIN_REASON_LEN}-${MAX_REASON_LEN} characters`);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input };
}

export interface RecommendationUpdate {
  $set: Record<string, unknown>;
  $unset: Record<string, "">;
}

/**
 * Build the $set/$unset update for a validated action. Pure — the route
 * merges this into its findOneAndUpdate (status is always set here).
 */
export function buildRecommendationUpdate(
  input: RecommendationActionInput,
  now: Date
): RecommendationUpdate {
  const $set: Record<string, unknown> = {
    status: input.status,
    updatedAt: now,
  };
  const $unset: Record<string, ""> = {};

  switch (input.status) {
    case "snoozed": {
      if (input.snoozedUntil) $set.snoozedUntil = new Date(input.snoozedUntil);
      break;
    }
    case "dismissed": {
      $set.dismissedAt = now;
      if (input.acceptRisk) {
        $set.acceptedRiskAt = now;
        if (input.reason) $set.riskAcceptanceReason = input.reason.trim();
      } else if (input.reason) {
        $set.dismissalReason = input.reason.trim();
      }
      break;
    }
    case "implemented": {
      $set.implementedAt = now;
      break;
    }
    case "open": {
      // Re-opening clears lifecycle timestamps (matching the pre-Feature-5
      // behavior) and any pending snooze.
      $unset.dismissedAt = "";
      $unset.implementedAt = "";
      $unset.snoozedUntil = "";
      $unset.acceptedRiskAt = "";
      break;
    }
  }

  return { $set, $unset };
}
