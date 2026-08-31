/**
 * POST /api/ai/query — natural-language cost questions answered from the
 * organization's own cached cloud data via Groq (OpenAI-compatible).
 *
 * Hardening chain: CSRF same-origin guard → session → body-size cap →
 * zod validation → config gate (503) → per-user rate limit (10/min) →
 * org-scoped context → LLM. Query logging is fire-and-forget.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { AuthApiError, requireSession } from "@/lib/session";
import {
  AI_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { redact } from "@/lib/redact";
import {
  answerCostQuestion,
  getAiModel,
  isAiConfigured,
  questionSchema,
} from "@/lib/ai/client";
import { buildContext } from "@/lib/ai/context";
import AiQueryLog from "@/models/AiQueryLog";

export const dynamic = "force-dynamic";

/** Per-user AI query budget: 10 requests per rolling minute. */
function aiRateLimit(userId: string) {
  return rateLimit(`ai:${userId}`, 10, 60_000);
}

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    // 128 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, AI_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = questionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    // Feature gate: no GROQ_API_KEY → the assistant is off.
    if (!isAiConfigured()) {
      return NextResponse.json(
        { error: "AI assistant is not configured" },
        { status: 503 }
      );
    }

    // Cost control: 10 queries/minute/user.
    const limit = aiRateLimit(session.userId);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many AI queries — please wait a minute" },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    await connectDB();
    const contextText = await buildContext(session.organizationId);
    const answer = await answerCostQuestion(
      contextText,
      parsed.data.question
    );

    // Fire-and-forget audit-of-usage log: never blocks, never breaks.
    void AiQueryLog.create({
      userId: session.userId,
      question: parsed.data.question,
      answerPreview: answer.slice(0, 500),
      model: getAiModel(),
    }).catch((err: unknown) => {
      console.error("[ai] failed to write query log:", redact(err));
    });

    return NextResponse.json({ answer });
  } catch (err) {
    // Auth-shaped errors map mechanically; anything else is logged redacted
    // (LLM errors can carry keys/endpoints) and mapped to a generic 500.
    if (err instanceof AuthApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[ai] query failed:", redact(err));
    return NextResponse.json(
      { error: "The AI assistant hit a problem — try again shortly" },
      { status: 500 }
    );
  }
}
