/**
 * Public plan catalogue — the ONE place that maps between:
 *
 *   - the internal tiers stored in MongoDB / used by entitlements.ts
 *       free | starter | growth | enterprise
 *   - the names customers see on the website and in the console
 *       Free | Pro | Enterprise
 *
 * "Pro" is the public name of the internal `growth` tier (AI Copilot,
 * Kubernetes, drift, approvals, 25 seats). `starter` is a legacy tier that is
 * no longer sold; orgs that already have it keep it and see "Starter".
 *
 * Dependency-free on purpose (no mongoose, no node builtins) so client
 * components can import it.
 */

export type StoredTier = "free" | "starter" | "growth" | "enterprise";
export type PublicPlanId = "free" | "pro" | "enterprise";

/** Length of the automatic no-card trial given to every new organization. */
export const TRIAL_DAYS = 14;

/** How many days before the trial ends the reminder email is sent. */
export const TRIAL_REMINDER_DAYS = 3;

/** Shown only when Stripe is not configured / the live price cannot be read. */
export const FALLBACK_PRO_PRICE = { amount: 2900, currency: "usd", interval: "month" } as const;

const LABELS: Record<StoredTier, string> = {
  free: "Free",
  starter: "Starter",
  growth: "Pro",
  enterprise: "Enterprise",
};

const VALID_TIERS: readonly string[] = ["free", "starter", "growth", "enterprise"];

/**
 * Normalise whatever is stored in `Subscription.plan` to a real tier.
 * Legacy "pro" records predate the tier rename and were sold as the full
 * product, so they map to `growth` (NOT starter — that would silently strip
 * features customers paid for). Unknown values fall back to free.
 */
export function normalizeStoredPlan(raw: string | null | undefined): StoredTier {
  if (!raw) return "free";
  if (raw === "pro") return "growth";
  return (VALID_TIERS.includes(raw) ? raw : "free") as StoredTier;
}

/** Customer-facing name of a stored tier. */
export function planLabel(tier: string | null | undefined): string {
  return LABELS[normalizeStoredPlan(tier)];
}

/** Which public plan card a stored tier belongs to. */
export function tierToPublicPlan(tier: string | null | undefined): PublicPlanId {
  const t = normalizeStoredPlan(tier);
  if (t === "free") return "free";
  if (t === "enterprise") return "enterprise";
  return "pro"; // starter + growth
}

/** Stored tier that a self-serve public plan purchase grants. */
export function publicPlanToTier(plan: PublicPlanId): StoredTier {
  return plan === "pro" ? "growth" : plan === "enterprise" ? "enterprise" : "free";
}

/** "$29" / "$29.50" / "€19" — whole amounts drop the decimals. */
export function formatMoney(amountMinor: number, currency: string): string {
  const major = amountMinor / 100;
  const whole = Number.isInteger(major);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(major);
  } catch {
    return `${major.toFixed(whole ? 0 : 2)} ${currency.toUpperCase()}`;
  }
}

export interface PlanPrice {
  amount: number;
  currency: string;
  interval: "month" | "year";
  /** Preformatted, e.g. "$29". */
  display: string;
  /** Where the number came from — "stripe" is authoritative. */
  source: "stripe" | "fallback";
}
