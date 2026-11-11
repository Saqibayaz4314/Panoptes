import { loadEntitlement, requireFeature } from "@/lib/billing/gate";
import { getPlanLimits } from "@/lib/billing/entitlements";
import { retentionCutoff } from "@/lib/billing/retention";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import AuditLog from "@/models/AuditLog";
import { logAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const { effectiveTier } = await loadEntitlement(session);
    const cutoff = retentionCutoff(getPlanLimits(effectiveTier).auditLogRetentionDays);
    const logs = await AuditLog.find({ userId: session.userId, createdAt: { $gte: cutoff } }).sort({ createdAt: -1 }).lean();

    const csvRows = [
      ["Date", "Action", "Context"]
    ];

    logs.forEach(log => {
      const date = new Date(log.createdAt || Date.now()).toISOString();
      const action = log.action;
      const contextStr = log.details ? JSON.stringify(log.details).replace(/"/g, '""') : "";
      csvRows.push([
        date,
        action,
        `"${contextStr}"`
      ]);
    });

    const csv = csvRows.map(row => row.join(",")).join("\n");

    await logAudit(session.userId, "audit-log:export", { count: logs.length });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="panoptes_audit_log.csv"`,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
