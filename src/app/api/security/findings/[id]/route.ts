/**
 * PATCH /api/security/findings/[id] — acknowledge or resolve a security
 * finding (Phase 2 Module D). Ownership-scoped: the finding's cloud account
 * must belong to the session user (foreign/invalid ids surface as 404 — no
 * existence leaks). Viewers get 403. Every mutation is audit-logged.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import SecurityFinding from "@/models/SecurityFinding";
import { getOrgAccountIds } from "@/lib/orgCache";
import { serializeFinding } from "../_lib/serializer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const patchFindingSchema = z.object({
  /** Only forward transitions exposed to the UI — a finding never returns
   * to "open" via the API (re-opening happens automatically when a later
   * scan detects the problem again). */
  status: z.enum(["acknowledged", "resolved"]),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "security_scanning");
    if (gated) return gated;
    requireWriteAccess(session, "PATCH");

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchFindingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    await connectDB();

    const doc = await SecurityFinding.findById(id);
    if (!doc) {
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    // Phase 6: verify ownership via orgCache rather than a live CloudAccount.exists()
    // call — avoids an extra Mongo round-trip on every finding PATCH.
    const accountIds = await getOrgAccountIds(session.organizationId);
    const isOwned = accountIds.some(
      (id) => String(id) === String(doc.cloudAccountId)
    );
    if (!isOwned) {
      // Same 404 as a missing doc — never reveal foreign findings exist.
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    const previousStatus = doc.status;
    doc.status = parsed.data.status;
    await doc.save();

    await logAudit(
      session.userId,
      parsed.data.status === "acknowledged"
        ? "security_finding_acknowledged"
        : "security_finding_resolved",
      {
        provider: doc.provider,
        findingType: doc.findingType,
        severity: doc.severity,
        resourceExternalId: doc.resourceExternalId,
        previousStatus,
      },
      String(doc._id)
    );

    return NextResponse.json({ finding: serializeFinding(doc.toObject()) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
