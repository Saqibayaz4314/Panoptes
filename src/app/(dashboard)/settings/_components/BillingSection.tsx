"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CreditCard, Download, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { useSubscription } from "@/components/billing/useSubscription";
import { redirectToCheckout, redirectToPortal } from "@/components/billing/billingClient";
import type { InvoicesResponse, SubscriptionDto } from "@/lib/billing/clientTypes";

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

const STATUS_STYLE: Record<string, string> = {
  active: "bg-accent-success/15 text-accent-success",
  trialing: "bg-accent-primary/10 text-accent-primary",
  past_due: "bg-accent-error/15 text-accent-error",
  cancelled: "bg-muted text-muted-foreground",
};

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium text-foreground">
          {used.toLocaleString()} / {limit === null ? "∞" : limit.toLocaleString()}
        </span>
      </div>
      {limit !== null && (
        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-hover">
          <div
            className={`h-full transition-all ${pct >= 100 ? "bg-accent-error" : pct >= 80 ? "bg-accent-warning" : "bg-accent-primary"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

function describe(sub: SubscriptionDto): string {
  if (sub.status === "past_due") return "Your last payment failed — paid features are paused until it succeeds.";
  if (sub.status === "trialing" && sub.trialDaysRemaining !== null) {
    return sub.billing.hasSubscription
      ? `Free trial until ${fmtDate(sub.trialEndsAt)}, then your subscription starts.`
      : `Free trial — ${sub.trialDaysRemaining} day${sub.trialDaysRemaining === 1 ? "" : "s"} left. Subscribe to keep Pro features.`;
  }
  if (sub.status === "cancelled") return "Your subscription has ended. The workspace is on Free.";
  if (sub.cancelAtPeriodEnd && sub.currentPeriodEnd) return `Cancels on ${fmtDate(sub.currentPeriodEnd)} — Pro features stay until then.`;
  if (sub.billing.hasSubscription && sub.currentPeriodEnd) return `Renews on ${fmtDate(sub.currentPeriodEnd)}.`;
  if (sub.effectiveTier === "free") return "Basic inventory for one cloud account.";
  return "";
}

export default function BillingSection() {
  const { sub, loading, error } = useSubscription();
  const [busy, setBusy] = React.useState<"portal" | "checkout" | null>(null);
  const [invoices, setInvoices] = React.useState<InvoicesResponse | null>(null);
  const [invoicesError, setInvoicesError] = React.useState(false);

  const canManage = sub?.billing.canManage ?? false;
  const hasCustomer = sub?.billing.hasCustomer ?? false;

  React.useEffect(() => {
    if (!canManage || !hasCustomer) return;
    apiGet<InvoicesResponse>("/api/billing/invoices").then(setInvoices).catch(() => setInvoicesError(true));
  }, [canManage, hasCustomer]);

  async function go(kind: "portal" | "checkout") {
    setBusy(kind);
    try {
      await (kind === "portal" ? redirectToPortal() : redirectToCheckout());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="settings-billing" className="rounded-lg border border-border bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-primary/10">
            <CreditCard className="h-5 w-5 text-accent-primary" aria-hidden="true" />
          </div>
          <div>
            <h2 id="settings-billing" className="text-lg font-semibold text-foreground">Plan, usage &amp; billing</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Your subscription, limits and invoices.</p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-2">
          <Link href="/plans">
            <Sparkles className="h-4 w-4" /> Compare plans <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>

      {loading ? (
        <div className="mt-6 h-28 animate-pulse rounded-lg bg-muted/30" />
      ) : error || !sub ? (
        <p role="alert" className="mt-6 text-sm text-accent-error">Could not load billing details{error ? `: ${error}` : ""}.</p>
      ) : (
        <>
          <div className="mt-6 grid gap-6 rounded-lg border border-border bg-surface-hover/30 p-5 md:grid-cols-2">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-accent-success" aria-hidden="true" />
                <span className="text-base font-semibold text-foreground">
                  {sub.effectiveTier === sub.plan ? sub.planLabel : `${sub.planLabel} (paused)`}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[sub.status] ?? STATUS_STYLE.active}`}>
                  {sub.status === "past_due" ? "payment failed" : sub.status}
                </span>
              </div>
              <p className="mt-2 pl-7 text-sm text-muted-foreground">{describe(sub)}</p>

              <div className="mt-4 flex flex-wrap gap-2 pl-7">
                {!canManage ? (
                  <p className="text-xs text-muted-foreground">Only the organization owner can change billing.</p>
                ) : (
                  <>
                    {(sub.billing.hasCustomer || sub.billing.hasSubscription) && sub.billing.configured && (
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => go("portal")}>
                        {busy === "portal" ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="mr-2 h-3.5 w-3.5" />}
                        Manage billing
                      </Button>
                    )}
                    {!sub.billing.hasSubscription && sub.effectiveTier !== "enterprise" && sub.billing.configured && (
                      <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary-hover" disabled={busy !== null} onClick={() => go("checkout")}>
                        {busy === "checkout" ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                        {sub.status === "trialing" ? "Subscribe to Pro" : "Upgrade to Pro"}
                      </Button>
                    )}
                    {!sub.billing.configured && (
                      <p className="text-xs text-muted-foreground">Online payments aren&apos;t configured on this deployment.</p>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <Meter label="Cloud accounts" used={sub.usage.cloudAccounts} limit={sub.limits.maxCloudAccounts} />
              <Meter label="Resources" used={sub.usage.resources} limit={sub.limits.maxResources} />
              <Meter label="Team members" used={sub.usage.members} limit={sub.limits.maxMembers} />
              <p className="text-xs text-muted-foreground">Audit log retention: {sub.limits.auditLogRetentionDays} days</p>
            </div>
          </div>

          {canManage && hasCustomer && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-foreground">Invoices</h3>
              {invoicesError ? (
                <p className="mt-2 text-sm text-muted-foreground">Invoices could not be loaded right now.</p>
              ) : !invoices ? (
                <div className="mt-2 h-12 animate-pulse rounded-lg bg-muted/30" />
              ) : invoices.invoices.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No invoices yet.</p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-hover/50 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Number</th>
                        <th className="px-3 py-2 font-medium">Amount</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 text-right font-medium">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {invoices.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-3 py-2 text-foreground">{fmtDate(inv.date)}</td>
                          <td className="px-3 py-2 text-muted-foreground">{inv.number ?? "—"}</td>
                          <td className="px-3 py-2 font-medium text-foreground">{inv.amount}</td>
                          <td className="px-3 py-2 capitalize text-muted-foreground">{inv.status}</td>
                          <td className="px-3 py-2 text-right">
                            <span className="inline-flex gap-3">
                              {inv.hostedUrl && (
                                <a href={inv.hostedUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-primary hover:underline">
                                  View <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              )}
                              {inv.pdfUrl && (
                                <a href={inv.pdfUrl} className="inline-flex items-center gap-1 text-accent-primary hover:underline">
                                  PDF <Download className="h-3 w-3" aria-hidden="true" />
                                </a>
                              )}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
