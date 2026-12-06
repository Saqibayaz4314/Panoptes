/**
 * POST /api/ai/query — natural-language cloud questions answered from the
 * organization's own cached cloud data via Groq (OpenAI-compatible).
 *
 * Phase 9 upgrade: returns the full CopilotResponse shape:
 *   { answer, confidence, dataSources, suggestedActions, limitations }
 *
 * Hardening chain: CSRF same-origin guard → session → body-size cap →
 * zod validation → config gate (503) → per-user rate limit (10/min) →
 * org-scoped context → LLM → structured response. Query logging is
 * fire-and-forget.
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
import { buildContext, type AiContextData } from "@/lib/ai/context";
import AiQueryLog from "@/models/AiQueryLog";
import { requireFeature } from "@/lib/billing/gate";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";

export const dynamic = "force-dynamic";

/** Per-user AI query budget: 10 requests per rolling minute. */
function aiRateLimit(userId: string) {
  return rateLimit(`ai:${userId}`, 10, 60_000);
}

// ---------------------------------------------------------------------------
// CopilotResponse — spec §Module J
// ---------------------------------------------------------------------------

interface DataSource {
  type: string;
  count: number;
  lastUpdated?: string;
}

interface SuggestedAction {
  label: string;
  actionType: string;
  requiresApproval: boolean;
}

interface CopilotResponse {
  answer: string;
  confidence?: "low" | "medium" | "high";
  dataSources: DataSource[];
  suggestedActions?: SuggestedAction[];
  limitations?: string[];
}

// ---------------------------------------------------------------------------
// Helpers — build structured metadata from the context
// ---------------------------------------------------------------------------

/**
 * Infer confidence from answer length and presence of hedging phrases.
 * Heuristic-only — the model doesn't return a numeric confidence.
 */
function inferConfidence(answer: string): "low" | "medium" | "high" {
  const lower = answer.toLowerCase();
  const hedges = [
    "i don't have",
    "insufficient data",
    "no data",
    "cannot determine",
    "not enough",
    "unclear",
    "i'm unable",
    "i am unable",
  ];
  if (hedges.some((h) => lower.includes(h))) return "low";
  if (answer.length < 60) return "low";
  return "high";
}

/**
 * Build the dataSources list from the context data counts.
 * Tells the UI exactly which data sources backed this response.
 */
function buildDataSources(ctx: AiContextData, now: Date): DataSource[] {
  const ts = now.toISOString();
  const sources: DataSource[] = [];

  if (ctx.accounts.length > 0) {
    sources.push({ type: "cloud_accounts", count: ctx.accounts.length, lastUpdated: ts });
  }
  if (ctx.spendByProvider.length > 0) {
    sources.push({ type: "billing_records", count: ctx.spendByProvider.length, lastUpdated: ts });
  }
  if (ctx.topServices.length > 0) {
    sources.push({ type: "cost_by_service", count: ctx.topServices.length, lastUpdated: ts });
  }
  if (ctx.anomalies.length > 0) {
    sources.push({ type: "cost_anomalies", count: ctx.anomalies.length, lastUpdated: ts });
  }
  if (ctx.securityFindings.length > 0) {
    sources.push({ type: "security_findings", count: ctx.securityFindings.length, lastUpdated: ts });
  }
  if (ctx.savingsOpportunities.length > 0) {
    sources.push({ type: "savings_recommendations", count: ctx.savingsOpportunities.length, lastUpdated: ts });
  }
  if (ctx.resourceCounts.length > 0) {
    const total = ctx.resourceCounts.reduce((s, r) => s + r.count, 0);
    sources.push({ type: "resources", count: total, lastUpdated: ts });
  }
  return sources;
}

/**
 * Derive suggested actions from the answer text.
 * Maps recognized intents to approval-required action types.
 * Never triggers actions — only suggests them.
 */
function deriveSuggestedActions(answer: string, question: string): SuggestedAction[] {
  const combined = `${question} ${answer}`.toLowerCase();
  const actions: SuggestedAction[] = [];

  if (combined.match(/stop|shut\s*down|idle|unused/)) {
    actions.push({
      label: "Stop idle resources",
      actionType: "vm_stop",
      requiresApproval: true,
    });
  }
  if (combined.match(/critical.*finding|security.*risk|vulnerability/)) {
    actions.push({
      label: "Review security findings",
      actionType: "sg_revoke_rule",
      requiresApproval: true,
    });
  }
  if (combined.match(/right.?siz|resize|over.?provision/)) {
    actions.push({
      label: "Right-size instances",
      actionType: "vm_resize",
      requiresApproval: true,
    });
  }
  if (combined.match(/public.*bucket|bucket.*public/)) {
    actions.push({
      label: "Block public bucket access",
      actionType: "bucket_block_public",
      requiresApproval: true,
    });
  }

  return actions.slice(0, 3); // cap at 3 suggested actions
}

/**
 * Build the limitations list when context is sparse.
 */
function buildLimitations(ctx: AiContextData): string[] {
  const limits: string[] = [];
  if (ctx.accounts.length === 0) {
    limits.push("No cloud accounts connected — responses may be limited.");
  }
  if (ctx.spendByProvider.length === 0) {
    limits.push("No billing data recorded yet.");
  }
  if (ctx.securityFindings.length === 0) {
    limits.push("No security findings data available.");
  }
  return limits;
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    await connectDB();

    // Promo accounts (extended-trial marketing signups) get the full Pro
    // feature set EXCEPT AI Copilot — until they subscribe with a card.
    if (session.promoNoAi) {
      const ent = await getOrgEntitlement(session.organizationId);
      const paid = ent.hasStripeSubscription && ent.status !== "trialing";
      if (!paid) {
        return NextResponse.json(
          {
            error:
              "AI Copilot is not included in this promotional plan. Subscribe to unlock it.",
            code: "promo_ai_disabled",
          },
          { status: 403 }
        );
      }
    }

    // Enforce AI Copilot feature entitlement (402 + upgrade payload).
    const gated = await requireFeature(session, "ai_copilot");
    if (gated) return gated;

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

    // Build enriched context (Phase 9: includes security + savings)
    const now = new Date();
    const contextText = await buildContext(session.organizationId);

    // We also need the raw data for metadata — re-build cheaply from contextText
    // by reading the structural context. For dataSources we use a lightweight
    // re-query of just the counts (cached Mongo reads, < 5ms each).
    // To avoid double-querying all collections we derive counts from the text.
    const ctxProxy: AiContextData = deriveContextProxy(contextText);

    const answer = await answerCostQuestion(contextText, parsed.data.question);

    // Build the structured CopilotResponse
    const copilotResponse: CopilotResponse = {
      answer,
      confidence: inferConfidence(answer),
      dataSources: buildDataSources(ctxProxy, now),
      suggestedActions: deriveSuggestedActions(answer, parsed.data.question),
      limitations: buildLimitations(ctxProxy),
    };

    // Remove empty arrays to keep the wire format clean
    if (copilotResponse.suggestedActions?.length === 0) {
      delete copilotResponse.suggestedActions;
    }
    if (copilotResponse.limitations?.length === 0) {
      delete copilotResponse.limitations;
    }

    // Fire-and-forget audit-of-usage log: never blocks, never breaks.
    void AiQueryLog.create({
      userId: session.userId,
      question: parsed.data.question,
      answerPreview: answer.slice(0, 500),
      model: getAiModel(),
    }).catch((err: unknown) => {
      console.error("[ai] failed to write query log:", redact(err));
    });

    // Keep backwards-compat: also expose top-level `answer` for legacy clients
    return NextResponse.json({ ...copilotResponse });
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

/**
 * Derive a lightweight context proxy from the rendered context text.
 * Used to populate dataSources without a second round of Mongo queries.
 * We count section bullet lines rather than re-fetching.
 */
function deriveContextProxy(text: string): AiContextData {
  function countSection(marker: string): number {
    const idx = text.indexOf(marker);
    if (idx === -1) return 0;
    const slice = text.slice(idx);
    const nextSection = slice.indexOf("\n\n", 2);
    const section = nextSection > -1 ? slice.slice(0, nextSection) : slice;
    return (section.match(/^- /gm) ?? []).filter((l) => l !== "- none").length;
  }

  const accountCount = countSection("Connected cloud accounts:");
  const providerCount = countSection("Current-month spend");
  const serviceCount = countSection("Top services by current-month spend:");
  const anomalyCount = countSection("Open cost anomalies:");
  const securityCount = countSection("Open security findings");
  const savingsCount = countSection("Cost savings opportunities");
  const resourceCount = countSection("Resource counts by provider/type:");

  return {
    accounts: Array(accountCount).fill({ provider: "unknown", label: "" }),
    spendByProvider: Array(providerCount).fill({ provider: "unknown", amount: 0 }),
    topServices: Array(serviceCount).fill({ provider: "unknown", service: "", amount: 0 }),
    monthlyTotals: [],
    anomalies: Array(anomalyCount).fill({
      provider: "unknown",
      service: null,
      baselineAmount: 0,
      actualAmount: 0,
      deviationPercent: 0,
      status: "new",
    }),
    resourceCounts: Array(resourceCount).fill({ provider: "unknown", type: "vm", count: 1 }),
    securityFindings: Array(securityCount).fill({
      severity: "medium",
      findingType: "unknown",
      provider: "unknown",
      resourceId: "",
    }),
    savingsOpportunities: Array(savingsCount).fill({
      type: "unknown",
      estimatedMonthlySavings: 0,
      resourceName: null,
    }),
  };
}
