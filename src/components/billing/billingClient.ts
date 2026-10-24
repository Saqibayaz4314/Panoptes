"use client";

import { apiPostJSON, apiPost } from "@/lib/api";

/** Start Stripe Checkout for Pro and send the browser there. */
export async function redirectToCheckout(): Promise<void> {
  const { url } = await apiPostJSON<{ url: string }>("/api/billing/checkout", { plan: "pro" });
  window.location.assign(url);
}

/** Open the Stripe Billing Portal (card, invoices, cancel) and send the browser there. */
export async function redirectToPortal(): Promise<void> {
  const { url } = await apiPost<{ url: string }>("/api/billing/portal");
  window.location.assign(url);
}
