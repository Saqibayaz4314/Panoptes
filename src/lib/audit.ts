import { connectDB } from "@/lib/db";
import AuditLog from "@/models/AuditLog";
import { dispatchWebhookEvent } from "./webhookDispatcher";

/**
 * Append an entry to the audit trail. Awaited so callers can rely on the
 * write having completed, but failures are swallowed + logged — an audit
 * write must never take down the action it records.
 */
export async function logAudit(
  userId: string,
  action: string,
  details?: Record<string, unknown>,
  resourceId?: string | null
): Promise<void> {
  try {
    await connectDB();
    await AuditLog.create({
      userId,
      action,
      details: details ?? {},
      resourceId: resourceId ?? null,
    });

    // Fire-and-forget webhook dispatch
    dispatchWebhookEvent(userId, action, { action, details, resourceId }).catch((e) => {
      console.error(`[audit] webhook dispatch failed for "${action}"`, e);
    });
  } catch (err) {
    console.error(`[audit] failed to record "${action}"`, err);
  }
}
