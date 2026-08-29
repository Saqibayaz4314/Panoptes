/**
 * GET /api/ai/config — lightweight capability probe for the chat UI.
 * Returns { configured } so the panel hides itself when no GROQ_API_KEY
 * is set (the POST query route answers 503 in that state).
 */

import { NextResponse } from "next/server";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { isAiConfigured } from "@/lib/ai/client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireSession();
    return NextResponse.json({ configured: isAiConfigured() });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
