/**
 * Client-safe DTOs for the billing API (no server imports).
 */

import type { PlanPrice, PublicPlanId } from "@/lib/billing/plans";

export interface SubscriptionDto {
  /** Stored tier (legacy "pro" already normalised to "growth"). */
  plan: "free" | "starter" | "growth" | "enterprise";
  planLabel: string;
  publicPlan: PublicPlanId;
  /** The tier actually enforced right now (past_due / cancelled / expired trial → free). */
  effectiveTier: "free" | "starter" | "growth" | "enterprise";
  effectivePublicPlan: PublicPlanId;
  displayName: string;
  status: "active" | "trialing" | "past_due" | "cancelled";
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: string | null;
  paymentFailedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  trialExpired: boolean;
  trialDays: number;
  hadTrial: boolean;
  features: Record<string, boolean>;
  limits: {
    maxCloudAccounts: number | null;
    maxResources: number | null;
    maxMembers: number | null;
    auditLogRetentionDays: number;
    aiQueriesPerDay: number | null;
  };
  usage: { cloudAccounts: number; resources: number; members: number };
  /**
   * Promo signups: true while the account is on its extended promotional
   * trial (ai_copilot is already forced off in `features` above).
   */
  promoNoAi: boolean;
  billing: {
    /** Is the caller the organization owner? */
    canManage: boolean;
    /** Can this deployment take payments (Stripe key + Pro price configured)? */
    configured: boolean;
    hasCustomer: boolean;
    hasSubscription: boolean;
  };
}

export interface PlansDto {
  pro: { price: PlanPrice };
  trialDays: number;
  checkoutAvailable: boolean;
}

export interface InvoiceDto {
  id: string;
  number: string | null;
  status: string;
  amount: string;
  currency: string;
  date: string;
  description: string | null;
  hostedUrl: string | null;
  pdfUrl: string | null;
}

export interface InvoicesResponse {
  configured: boolean;
  invoices: InvoiceDto[];
}
