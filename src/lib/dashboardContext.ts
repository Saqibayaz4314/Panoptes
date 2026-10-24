import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import CloudAccount from "@/models/CloudAccount";
import { staleAfterFor } from "@/lib/freshness";

export interface DashboardTopbarData {
  lastSyncedAt: string | null;
  /** Minutes after which the cached snapshot is labelled stale. */
  staleAfterMinutes: number;
  userName?: string;
  userEmail?: string;
}

/**
 * Server-side guard + topbar data for dashboard routes:
 * resolves the session (redirecting to /login when absent) and computes the
 * freshest "last synced" timestamp across the organization's cloud accounts.
 */
export async function requireDashboardContext(): Promise<DashboardTopbarData> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.userId) {
    redirect("/login");
  }

  let lastSyncedAt: string | null = null;
  try {
    await connectDB();
    const accounts = await CloudAccount.find({
      organizationId: session.user.organizationId,
    })
      .select("lastSyncedAt")
      .lean();
    const times = accounts
      .map((a) => a.lastSyncedAt)
      .filter((d): d is Date => d != null)
      .map((d) => d.getTime());
    if (times.length > 0) {
      lastSyncedAt = new Date(Math.max(...times)).toISOString();
    }
  } catch (err) {
    // A DB hiccup shouldn't block the shell from rendering; the topbar
    // simply shows "Not synced yet".
    console.error("[topbar] failed to resolve last synced time", err);
  }

  // Same clamp as getSyncIntervalMinutes() without importing the scheduler.
  const rawInterval = Number.parseInt(process.env.SYNC_INTERVAL_MINUTES ?? "10", 10) || 10;
  const interval = Math.min(59, Math.max(1, rawInterval));

  return {
    lastSyncedAt,
    staleAfterMinutes: staleAfterFor(interval),
    userName: session.user.name ?? undefined,
    userEmail: session.user.email ?? undefined,
  };
}
