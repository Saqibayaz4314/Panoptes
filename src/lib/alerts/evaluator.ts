/**
 * Budget alert evaluator — compares each organization alert's threshold
 * against the current calendar-month spend (per provider or overall) computed
 * from cached CostRecord data across ALL of the org's cloud accounts.
 *
 * Rules:
 *  - spend >= threshold and not triggered  → trigger (audit + optional email)
 *  - spend <  threshold and triggered      → recover (reset the flag)
 *
 * Called at the end of every successful account sync. The evaluator NEVER
 * throws — budget alerting must not break syncing.
 */

import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { sendNotificationEmail } from "@/lib/notify/email";
import Alert from "@/models/Alert";
import CloudAccount from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import User from "@/models/User";

/** First instant of the current calendar month (UTC-safe via local Date). */
export function startOfCurrentMonth(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Pure decision function — unit-testable without Mongo. */
export type AlertDecision = "trigger" | "recover" | "none";

export function decideAlertState(
  spend: number,
  thresholdAmount: number,
  alreadyTriggered: boolean
): AlertDecision {
  if (spend >= thresholdAmount && !alreadyTriggered) return "trigger";
  if (spend < thresholdAmount && alreadyTriggered) return "recover";
  return "none";
}

/** Current-month spend for an organization, optionally scoped to one provider. */
async function currentMonthSpend(
  organizationId: string,
  provider: string | null
): Promise<number> {
  const accounts = await CloudAccount.find({
    organizationId,
    ...(provider ? { provider } : {}),
  })
    .select("_id")
    .lean();
  if (accounts.length === 0) return 0;

  const agg = await CostRecord.aggregate([
    {
      $match: {
        cloudAccountId: { $in: accounts.map((a) => a._id) },
        periodStart: { $gte: startOfCurrentMonth() },
        ...(provider ? { provider } : {}),
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);

  return agg[0]?.total ?? 0;
}

export interface EvaluationReport {
  evaluated: number;
  triggered: number;
  recovered: number;
}

/**
 * Evaluate budget alerts — for one organization when `organizationId` is
 * given, otherwise for every configured alert. Never throws.
 */
export async function evaluateBudgetAlerts(
  organizationId?: string
): Promise<EvaluationReport> {
  const report: EvaluationReport = { evaluated: 0, triggered: 0, recovered: 0 };

  try {
    await connectDB();

    const alerts = await Alert.find(
      organizationId
        ? { organizationId, type: "budget_threshold" }
        : { type: "budget_threshold" }
    ).lean();

    for (const alert of alerts) {
      report.evaluated += 1;
      try {
        // Actor for audit/email is the alert's creator; spend spans the org.
        const ownerId = String(alert.userId);
        const spend = await currentMonthSpend(
          String(alert.organizationId),
          alert.provider ?? null
        );
        const decision = decideAlertState(
          spend,
          alert.thresholdAmount,
          Boolean(alert.triggered)
        );

        if (decision === "trigger") {
          const triggeredAt = new Date();
          // Atomic claim: the { triggered: false } filter means concurrent
          // evaluators can't both win — only the updater that flipped the
          // flag writes the audit entry / sends the email.
          const claim = await Alert.updateOne(
            { _id: alert._id, triggered: false },
            { $set: { triggered: true, triggeredAt } }
          );
          if (claim.modifiedCount === 0) {
            continue; // another pass already triggered it
          }
          report.triggered += 1;

          await logAudit(
            ownerId,
            "budget_alert_triggered",
            {
              thresholdAmount: alert.thresholdAmount,
              provider: alert.provider ?? "overall",
              spend: Math.round(spend * 100) / 100,
            },
            String(alert._id)
          );

          // Optional email — best effort, never fails the evaluation.
          const user = await User.findById(ownerId).select("email name").lean();
          if (user?.email) {
            const scope = alert.provider
              ? `${String(alert.provider).toUpperCase()} spend`
              : "overall spend";
            await sendNotificationEmail({
              to: user.email,
              subject: `[CloudUnify] Budget alert: ${scope} crossed $${alert.thresholdAmount}`,
              text:
                `Hi ${user.name},\n\n` +
                `Your budget alert for ${scope} was triggered — current-month ` +
                `spend ($${spend.toFixed(2)}) has crossed the $${alert.thresholdAmount} ` +
                `threshold.\n\nReview it in CloudUnify under Alerts.\n`,
            });
          }
        } else if (decision === "recover") {
          // Same atomic pattern as the trigger path.
          const claim = await Alert.updateOne(
            { _id: alert._id, triggered: true },
            { $set: { triggered: false, triggeredAt: null } }
          );
          if (claim.modifiedCount === 0) {
            continue; // another pass already recovered it
          }
          report.recovered += 1;

          await logAudit(
            ownerId,
            "budget_alert_recovered",
            {
              thresholdAmount: alert.thresholdAmount,
              provider: alert.provider ?? "overall",
              spend: Math.round(spend * 100) / 100,
            },
            String(alert._id)
          );
        }
      } catch (err) {
        console.error(`[alerts] failed to evaluate alert ${alert._id}:`, err);
      }
    }

    if (report.triggered > 0 || report.recovered > 0) {
      console.log(
        `[alerts] evaluation: ${report.evaluated} checked, ` +
          `${report.triggered} triggered, ${report.recovered} recovered`
      );
    }
  } catch (err) {
    console.error("[alerts] evaluation pass failed (ignored):", err);
  }

  return report;
}
