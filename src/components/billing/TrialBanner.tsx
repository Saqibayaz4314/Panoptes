"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSubscription } from "@/components/billing/useSubscription";
import { redirectToPortal } from "@/components/billing/billingClient";

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Slim status strip at the top of every dashboard page. Shows ONLY things that
 * need attention: an active Pro trial, a failed payment, or a scheduled
 * cancellation. Renders nothing for healthy paid / free organizations.
 */
export default function TrialBanner() {
  const { sub } = useSubscription();
  const [busy, setBusy] = React.useState(false);

  if (!sub) return null;

  async function openPortal() {
    setBusy(true);
    try {
      await redirectToPortal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open billing portal");
      setBusy(false);
    }
  }

  if (sub.status === "past_due") {
    return (
      <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-accent-error/40 bg-accent-error/10 px-4 py-3 text-sm text-foreground">
        <AlertTriangle className="h-4 w-4 shrink-0 text-accent-error" aria-hidden="true" />
        <span className="flex-1">
          <strong>Your last payment failed.</strong> Pro features are paused until it succeeds.
        </span>
        {sub.billing.canManage ? (
          <Button size="sm" onClick={openPortal} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
            Update payment method
          </Button>
        ) : (
          <span className="text-muted-foreground">Ask your organization owner to update billing.</span>
        )}
      </div>
    );
  }

  if (sub.status === "trialing" && sub.trialDaysRemaining !== null) {
    const days = sub.trialDaysRemaining;
    const urgent = days <= 3;
    const hasCard = sub.billing.hasSubscription;
    return (
      <div
        role="status"
        className={`mb-6 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm text-foreground ${
          urgent ? "border-accent-warning/50 bg-accent-warning/10" : "border-accent-primary/30 bg-accent-primary/5"
        }`}
      >
        <Clock className={`h-4 w-4 shrink-0 ${urgent ? "text-accent-warning" : "text-accent-primary"}`} aria-hidden="true" />
        <span className="flex-1">
          <strong>Pro trial:</strong> {days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`}
          {hasCard
            ? ` — your subscription starts on ${fmtDate(sub.trialEndsAt)}.`
            : " — add a payment method to keep Pro features after the trial."}
        </span>
        {!hasCard && (
          <Button asChild size="sm">
            <Link href="/plans">{sub.billing.canManage ? "Choose a plan" : "View plans"}</Link>
          </Button>
        )}
      </div>
    );
  }

  if (sub.cancelAtPeriodEnd && sub.currentPeriodEnd && sub.status === "active") {
    return (
      <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-accent-warning/40 bg-accent-warning/10 px-4 py-3 text-sm text-foreground">
        <Clock className="h-4 w-4 shrink-0 text-accent-warning" aria-hidden="true" />
        <span className="flex-1">
          Your Pro subscription ends on <strong>{fmtDate(sub.currentPeriodEnd)}</strong>, after which the workspace moves to Free.
        </span>
        {sub.billing.canManage && (
          <Button size="sm" variant="outline" onClick={openPortal} disabled={busy}>
            Resume subscription
          </Button>
        )}
      </div>
    );
  }

  return null;
}
