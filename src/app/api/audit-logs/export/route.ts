import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import AuditLog from "@/models/AuditLog";
import { logAudit } from "@/lib/audit";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const logs = await AuditLog.find({ userId: session.userId }).sort({ createdAt: -1 }).lean();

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
