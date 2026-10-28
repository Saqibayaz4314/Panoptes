/**
 * Feature 4 (f4-03/f4-04) — scheduled report delivery.
 *
 * `sendScheduledReportNow` is the ONE code path that assembles, renders and
 * emails a scheduled executive report. The manual send-now route and the
 * cron worker (f4-04) both call it, so delivery history, nextRunAt
 * advancement and the email format can never drift apart.
 *
 * Email is best-effort (matching the rest of the notify layer): when SMTP is
 * unconfigured the delivery is recorded as "skipped" and the schedule still
 * advances, so a missing SMTP host never wedges the schedule queue.
 */

import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { AuthApiError } from "@/lib/session";
import { emailConfigured, sendNotificationEmail } from "@/lib/notify/email";
import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";
import { buildExecutivePdf } from "@/lib/reports/executivePdf";
import { computeNextRunAt } from "@/lib/reports/schedule";
import type { ExecutiveReport } from "@/lib/reports/executiveReport";
import ScheduledReport from "@/models/ScheduledReport";
import ScheduledReportDelivery from "@/models/ScheduledReportDelivery";

export interface SendScheduledReportResult {
  ok: boolean;
  emailConfigured: boolean;
  emailSent: boolean;
  deliveryId: string | null;
  nextRunAt: string;
}

/** Plain-text body for a scheduled report email. */
export function buildReportEmailText(
  report: ExecutiveReport,
  scheduleName: string
): string {
  const s = report.spend;
  const lines = [
    `${scheduleName} — ${report.generatedAt.toISOString().slice(0, 10)}`,
    `Organization: ${report.orgName}`,
    "",
    "Cloud spend",
    `  Current month:      $${s.currentMonth.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `  Previous month:     $${s.previousMonth.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `  Month-over-month:   ${s.deltaPercent !== null ? `${s.deltaPercent > 0 ? "+" : ""}${s.deltaPercent.toFixed(1)}%` : "N/A"}`,
    `  Projected month-end:${s.projectedMonthEnd !== null ? ` $${s.projectedMonthEnd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : " N/A"}`,
    "",
    "Security posture",
    `  Score: ${report.security.score}/100 (grade ${report.securityGrade}) — ${report.security.totalOpen} open finding(s)`,
    "",
    "Potential savings",
    `  $${report.totalPotentialSavings.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/mo`,
  ];
  if (report.nextActions.length > 0) {
    lines.push("", "Recommended next actions");
    for (const a of report.nextActions) {
      lines.push(`  ${a.priority}. ${a.title} (${a.impact})`);
    }
  }
  lines.push(
    "",
    "— Panoptes",
    "This is an automated scheduled report. Manage it in Dashboard → Reports."
  );
  return lines.join("\n");
}

/** Minimal HTML body for a scheduled report email (multipart/alternative). */
export function buildReportEmailHtml(
  report: ExecutiveReport,
  scheduleName: string
): string {
  const money = (n: number) =>
    `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rows = report.nextActions
    .slice(0, 6)
    .map(
      (a) =>
        `<li><strong>${a.priority}.</strong> ${escapeHtml(a.title)} <em>(${escapeHtml(a.impact)})</em></li>`
    )
    .join("");
  return `<!doctype html>
<html>
  <body style="font-family: Arial, Helvetica, sans-serif; color: #111827">
    <h2 style="margin: 0 0 4px">${escapeHtml(scheduleName)}</h2>
    <p style="margin: 0 0 16px; color: #6b7280">
      ${escapeHtml(report.orgName)} — ${report.generatedAt.toISOString().slice(0, 10)}
    </p>
    <table cellpadding="6" style="border-collapse: collapse; margin-bottom: 16px">
      <tr><td style="color: #6b7280">Current month</td><td><strong>${money(report.spend.currentMonth)}</strong></td></tr>
      <tr><td style="color: #6b7280">Month-over-month</td><td>${
        report.spend.deltaPercent !== null
          ? `${report.spend.deltaPercent > 0 ? "+" : ""}${report.spend.deltaPercent.toFixed(1)}%`
          : "N/A"
      }</td></tr>
      <tr><td style="color: #6b7280">Security score</td><td>${report.security.score}/100 (grade ${report.securityGrade})</td></tr>
      <tr><td style="color: #6b7280">Potential savings</td><td>${money(report.totalPotentialSavings)}/mo</td></tr>
    </table>
    ${
      rows
        ? `<h3>Recommended next actions</h3><ol>${rows}</ol>`
        : ""
    }
    <p style="color: #9ca3af; font-size: 12px">
      Automated scheduled report from Panoptes. Manage it in Dashboard → Reports.
    </p>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Assemble + email ONE scheduled report now. Records the delivery row and
 * advances the schedule's nextRunAt. Throws AuthApiError(404) for a missing
 * or foreign schedule.
 */
export async function sendScheduledReportNow(
  scheduleId: string,
  organizationId: string,
  now: Date = new Date()
): Promise<SendScheduledReportResult> {
  if (!mongoose.isValidObjectId(scheduleId)) {
    throw new AuthApiError("Scheduled report not found", 404);
  }
  await connectDB();

  const schedule = await ScheduledReport.findOne({
    _id: scheduleId,
    organizationId,
  }).lean();
  if (!schedule) {
    throw new AuthApiError("Scheduled report not found", 404);
  }

  const report = await assembleExecutiveReport(organizationId, now);
  const pdf = schedule.includePdf ? buildExecutivePdf(report) : null;
  const date = now.toISOString().slice(0, 10);

  const recipients = schedule.recipients ?? [];
  const emailEnabled = emailConfigured();

  let status: "sent" | "failed" | "skipped" = "skipped";
  let error: string | undefined;

  if (emailEnabled && recipients.length > 0) {
    const sent = await sendNotificationEmail({
      to: recipients.join(", "),
      subject: `Panoptes — ${schedule.name} (${date})`,
      text: buildReportEmailText(report, schedule.name),
      html: buildReportEmailHtml(report, schedule.name),
      ...(pdf
        ? {
            attachments: [
              { filename: `panoptes-executive-${date}.pdf`, content: pdf },
            ],
          }
        : {}),
    });
    status = sent ? "sent" : "failed";
    if (!sent) error = "SMTP delivery failed";
  } else if (emailEnabled) {
    // Configured but no recipients: nothing to do (defensive — the create
    // schema requires at least one).
    status = "skipped";
    error = "No recipients";
  } else {
    status = "skipped";
    error = "SMTP not configured";
  }

  const delivery = await ScheduledReportDelivery.create({
    scheduledReportId: schedule._id,
    organizationId,
    status,
    recipients,
    includePdf: Boolean(pdf),
    error,
  });

  // Advance the schedule regardless of send outcome: a broken SMTP server
  // must not wedge the queue, and send-now re-baselines so the next
  // scheduled run is not 5 minutes after the manual one.
  const nextRunAt = computeNextRunAt(
    schedule.frequency,
    schedule.dayOfWeek,
    schedule.dayOfMonth,
    now
  );
  await ScheduledReport.updateOne(
    { _id: schedule._id },
    { $set: { lastRunAt: now, nextRunAt } }
  );

  return {
    ok: status !== "failed",
    emailConfigured: emailEnabled,
    emailSent: status === "sent",
    deliveryId: String(delivery._id),
    nextRunAt: nextRunAt.toISOString(),
  };
}

/** Upper bound per cron tick — keeps each run bounded even with a backlog. */
const MAX_DUE_PER_RUN = 25;

export interface ProcessDueScheduledReportsResult {
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
}

/**
 * Feature 4 (f4-04) — cron worker for due scheduled reports.
 *
 * Picks due schedules (enabled + nextRunAt <= now), claims each one with a
 * conditional findOneAndUpdate (advances nextRunAt only while it is STILL
 * due), then sends through `sendScheduledReportNow` — the same path as
 * manual send-now. The claim makes overlapping cron instances harmless:
 * whoever wins the claim sends; the loser skips.
 *
 * A schedule whose send throws does NOT wedge the queue: the claim already
 * advanced nextRunAt, and the error is logged + counted as failed.
 */
export async function processDueScheduledReports(
  now: Date = new Date()
): Promise<ProcessDueScheduledReportsResult> {
  await connectDB();

  const due = await ScheduledReport.find({
    enabled: true,
    nextRunAt: { $lte: now },
  })
    .sort({ nextRunAt: 1 })
    .limit(MAX_DUE_PER_RUN)
    .select("_id organizationId frequency dayOfWeek dayOfMonth")
    .lean();

  const result: ProcessDueScheduledReportsResult = {
    processed: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
  };

  for (const sched of due) {
    // Atomic claim: only advance when still due — a parallel worker that
    // already claimed this schedule makes the filter miss → skip.
    const claimed = await ScheduledReport.findOneAndUpdate(
      { _id: sched._id, enabled: true, nextRunAt: { $lte: now } },
      {
        $set: {
          nextRunAt: computeNextRunAt(
            sched.frequency,
            sched.dayOfWeek,
            sched.dayOfMonth,
            now
          ),
        },
      }
    ).lean();
    if (!claimed) continue;

    result.processed += 1;
    try {
      const outcome = await sendScheduledReportNow(
        String(sched._id),
        String(sched.organizationId),
        now
      );
      if (outcome.emailSent) result.sent += 1;
      else if (outcome.ok) result.skipped += 1;
      else result.failed += 1;
    } catch (err) {
      result.failed += 1;
      console.error(
        `[cron] scheduled report ${String(sched._id)} failed:`,
        err
      );
    }
  }

  return result;
}
