/**
 * Minimal Stripe REST client — no SDK dependency.
 *
 * Panoptes only needs five calls (create customer, create Checkout session,
 * create Billing-Portal session, list invoices, read a price), so a ~100-line
 * fetch wrapper keeps the bundle and supply chain small. Form encoding follows
 * Stripe's rules for nested objects/arrays: `a[b]=1`, `items[0][price]=x`.
 *
 * Server-only. Never import from a client component.
 */

const STRIPE_API = "https://api.stripe.com/v1";
const REQUEST_TIMEOUT_MS = 15_000;

export class StripeApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = "StripeApiError";
  }
}

/** True when a Stripe secret key is configured on this deployment. */
export function stripeConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY);
}

type Param = string | number | boolean | null | undefined | Param[] | { [k: string]: Param };

/** Encode nested params the way Stripe expects (application/x-www-form-urlencoded). */
export function encodeStripeParams(params: { [k: string]: Param }): string {
  const pairs: string[] = [];
  const walk = (prefix: string, value: Param): void => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(`${prefix}[${i}]`, v));
    } else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(`${prefix}[${k}]`, v);
    } else {
      pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
    }
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return pairs.join("&");
}

interface RequestOptions {
  idempotencyKey?: string;
  query?: { [k: string]: Param };
}

async function stripeRequest<T>(
  method: "GET" | "POST",
  path: string,
  body: { [k: string]: Param } | undefined,
  opts: RequestOptions = {}
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new StripeApiError("Stripe is not configured", 503, "stripe_not_configured");

  const qs = opts.query ? encodeStripeParams(opts.query) : "";
  const url = `${STRIPE_API}${path}${qs ? `?${qs}` : ""}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Stripe-Version": process.env.STRIPE_API_VERSION || "2024-06-20",
  };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: method === "POST" && body ? encodeStripeParams(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new StripeApiError(
      aborted ? "Stripe request timed out" : "Could not reach Stripe",
      502,
      aborted ? "timeout" : "network"
    );
  } finally {
    clearTimeout(timer);
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON error body */
  }

  if (!res.ok) {
    const e = (json as { error?: { message?: string; code?: string } } | null)?.error;
    throw new StripeApiError(e?.message ?? `Stripe returned ${res.status}`, res.status, e?.code);
  }
  return json as T;
}

// ---------------------------------------------------------------------------
// Typed helpers
// ---------------------------------------------------------------------------

export interface StripeCustomer {
  id: string;
}

export function createCustomer(p: {
  email: string;
  name: string;
  organizationId: string;
}): Promise<StripeCustomer> {
  return stripeRequest<StripeCustomer>(
    "POST",
    "/customers",
    { email: p.email, name: p.name, metadata: { organizationId: p.organizationId } },
    // Same org → same customer even if two requests race.
    { idempotencyKey: `panoptes-customer-${p.organizationId}` }
  );
}

export interface StripeSessionUrl {
  id: string;
  url: string | null;
}

export function createCheckoutSession(p: {
  customerId: string;
  priceId: string;
  organizationId: string;
  successUrl: string;
  cancelUrl: string;
  /** Unix seconds. Carries the remaining local trial over into Stripe. */
  trialEnd?: number;
}): Promise<StripeSessionUrl> {
  return stripeRequest<StripeSessionUrl>("POST", "/checkout/sessions", {
    mode: "subscription",
    customer: p.customerId,
    client_reference_id: p.organizationId,
    line_items: [{ price: p.priceId, quantity: 1 }],
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    metadata: { organizationId: p.organizationId },
    subscription_data: {
      metadata: { organizationId: p.organizationId },
      ...(p.trialEnd ? { trial_end: p.trialEnd } : {}),
    },
  });
}

export function createPortalSession(p: {
  customerId: string;
  returnUrl: string;
}): Promise<StripeSessionUrl> {
  return stripeRequest<StripeSessionUrl>("POST", "/billing_portal/sessions", {
    customer: p.customerId,
    return_url: p.returnUrl,
  });
}

export interface StripeInvoice {
  id: string;
  number: string | null;
  status: string | null;
  amount_paid: number;
  amount_due: number;
  currency: string;
  created: number;
  hosted_invoice_url: string | null;
  invoice_pdf: string | null;
  description: string | null;
  period_end?: number;
}

export async function listInvoices(customerId: string, limit = 24): Promise<StripeInvoice[]> {
  const res = await stripeRequest<{ data: StripeInvoice[] }>("GET", "/invoices", undefined, {
    query: { customer: customerId, limit },
  });
  return res.data;
}

export interface StripePrice {
  id: string;
  unit_amount: number | null;
  currency: string;
  active: boolean;
  recurring: { interval: "day" | "week" | "month" | "year" } | null;
}

export function retrievePrice(priceId: string): Promise<StripePrice> {
  return stripeRequest<StripePrice>("GET", `/prices/${encodeURIComponent(priceId)}`, undefined);
}
