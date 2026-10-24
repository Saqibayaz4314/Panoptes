/**
 * GET /api/ai/history — recent AI query log entries for the current user.
 *
 * Returns the last 20 queries (question + answer preview + timestamp) for
 * display in the chat history panel. Org-isolated by userId (AiQueryLog
 * records are keyed to userId, not org, but session owns both).
 *
 * Pagination: ?limit=N (max 50) + ?before=ISO-timestamp cursor.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import AiQueryLog from "@/models/AiQueryLog";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "ai_copilot");
    if (gated) return gated;
    await connectDB();

    const url = new URL(req.url);
    const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") ?? "20", 10)));
    const before = url.searchParams.get("before");

    const filter: Record<string, unknown> = { userId: session.userId };
    if (before) {
      const ts = new Date(before);
      if (!isNaN(ts.getTime())) {
        filter.createdAt = { $lt: ts };
      }
    }

    const entries = await AiQueryLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .select("question answerPreview model createdAt")
      .lean();

    return NextResponse.json({
      entries: entries.map((e) => ({
        id: String(e._id),
        question: e.question,
        answerPreview: e.answerPreview ?? "",
        model: e.model ?? "",
        createdAt: (e.createdAt as Date | undefined)?.toISOString() ?? new Date().toISOString(),
      })),
      count: entries.length,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
