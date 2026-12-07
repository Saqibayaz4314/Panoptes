import * as React from "react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import CloudAccount from "@/models/CloudAccount";
import { getOrgAccountIds } from "@/lib/orgCache";
import { staleAfterFor } from "@/lib/freshness";
import { loadSubscriptionDto } from "@/lib/billing/subscriptionDto";
import { isAiConfigured } from "@/lib/ai/client";
import type { SubscriptionDto } from "@/lib/billing/clientTypes";

export interface DashboardTopbarData {
  lastSyncedAt: string | null;
  /** Minutes after which the cached snapshot is labelled stale. */
  staleAfterMinutes: number;
  userName?: string;
  userEmail?: string;
  /**
   * Subscription payload resolved during SSR. When present, the
   * SubscriptionProvider hydrates from it instead of re-fetching
   * /api/subscription on the client (no loading gate on first paint).
   * `undefined` = unavailable during SSR → client fetch as before.
   */
  initialSub?: SubscriptionDto | null;
  /** AI config probe resolved during SSR so AiChatPanel skips /api/ai/config. */
  initialAiConfigured: boolean;
}

/**
 * Per-request memoization: the dashboard layout and its nested pages may all
 * call getServerSession; React cache() resolves the session exactly once per
 * request instead of re-running the JWT callback each time.
 */
const getDashboardSession = React.cache(async () => getServerSession(authOptions));

/** Latest lastSyncedAt across the org's accounts; null on any DB hiccup. */
async function resolveLastSyncedAt(organizationId: string): Promise<string | null> {
  try {
    await connectDB();
    const accountIds = await getOrgAccountIds(organizationId);
    const accounts = await CloudAccount.find({ _id: { $in: accountIds } })
      .select("lastSyncedAt")
      .lean();
    const times = accounts
      .map((a) => a.lastSyncedAt)
      .filter((d): d is Date => d != null)
      .map((d) => d.getTime());
    if (times.length === 0) {
      return null;
    }
    return new Date(Math.max(...times)).toISOString();
  } catch (err) {
    // A DB hiccup shouldn't block the shell from rendering; the topbar
    // simply shows "Not synced yet".
    console.error("[topbar] failed to resolve last synced time", err);
    return null;
  }
}

/**
 * Server-side guard + topbar data for dashboard routes:
 * resolves the session (redirecting to /login when absent) and computes the
 * freshest "last synced" timestamp, the initial subscription payload and the
 * AI config probe in parallel, so the shell hydrates without a client fetch
 * waterfall.
 */
export async function requireDashboardContext(): Promise<DashboardTopbarData> {
  const session = await getDashboardSession();
  if (!session?.user?.userId || !session.user.organizationId) {
    redirect("/login");
  }

  const [lastSyncedAt, initialSub, initialAiConfigured] = await Promise.all([
    resolveLastSyncedAt(session.user.organizationId),
    loadSubscriptionDto({
      role: session.user.role,
      organizationId: session.user.organizationId,
      promoNoAi: session.user.promoNoAi === true,
    }).catch((err) => {
      // Fall back to the client-side fetch (undefined = "not hydrated").
      console.error("[dashboard] failed to load initial subscription", err);
      return undefined;
    }),
    Promise.resolve(isAiConfigured()),
  ]);

  // Same clamp as getSyncIntervalMinutes() without importing the scheduler.
  const rawInterval = Number.parseInt(process.env.SYNC_INTERVAL_MINUTES ?? "10", 10) || 10;
  const interval = Math.min(59, Math.max(1, rawInterval));

  return {
    lastSyncedAt,
    staleAfterMinutes: staleAfterFor(interval),
    userName: session.user.name ?? undefined,
    userEmail: session.user.email ?? undefined,
    initialSub,
    initialAiConfigured,
  };
}
