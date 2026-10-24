/**
 * GET /api/billing/invoices — invoice history for the organization.
 *
 * Owner-only. Reads straight from Stripe (the source of truth) and returns a
 * trimmed, client-safe shape. Returns an empty list — not an error — when the
 * organization has never been billed or Stripe is not configured.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireBillingManager, requireSession, toAuthErrorResponse } from "@/lib/session";
import Subscription from "@/models/Subscription";
import { StripeApiError, listInvoices, stripeConfigured } from "@/lib/billing/stripeClient";
import { formatMoney } from "@/lib/billing/plans";
import type { InvoiceDto } from "@/lib/billing/clientTypes";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    requireBillingManager(session);

    if (!stripeConfigured()) {
      return NextResponse.json({ configured: false, invoices: [] as InvoiceDto[] });
    }

    await connectDB();
    const sub = await Subscription.findOne({ organizationId: session.organizationId })
      .select("stripeCustomerId")
      .lean();
    if (!sub?.stripeCustomerId) {
      return NextResponse.json({ configured: true, invoices: [] as InvoiceDto[] });
    }

    const raw = await listInvoices(sub.stripeCustomerId);
    const invoices: InvoiceDto[] = raw
      // Drafts are not customer-visible documents.
      .filter((i) => i.status && i.status !== "draft")
      .map((i) => ({
        id: i.id,
        number: i.number,
        status: i.status as string,
        amount: formatMoney(i.status === "paid" ? i.amount_paid : i.amount_due, i.currency),
        currency: i.currency.toUpperCase(),
        date: new Date(i.created * 1000).toISOString(),
        description: i.description,
        hostedUrl: i.hosted_invoice_url,
        pdfUrl: i.invoice_pdf,
      }));

    return NextResponse.json({ configured: true, invoices });
  } catch (err) {
    if (err instanceof StripeApiError) {
      console.error("[billing/invoices] Stripe error:", err.status, err.code, err.message);
      return NextResponse.json(
        { error: "Could not load invoices from the payment provider." },
        { status: 502 }
      );
    }
    return toAuthErrorResponse(err);
  }
}
