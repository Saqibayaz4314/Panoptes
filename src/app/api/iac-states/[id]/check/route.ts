/**
 * POST /api/iac-states/[id]/check — on-demand drift comparison (Phase 2
 * Module C, spec §3.4: comparison runs when the user clicks "Check for
 * drift", not on a schedule).
 *
 * Loads the state's normalizedEntries (never the encrypted raw state),
 * queries the live cached resources for the owning account, runs the pure
 * comparator, then converges the driftFindings collection:
 *   - detected drafts are upserted (open, fresh details/detectedAt);
 *   - open findings no longer detected are resolved;
 *   - resolved findings detected again are re-opened (security-scan
 *     convergence pattern).
 *
 * Hardened: same-origin guard, viewer 403, rate-limit 5/min/user,
 * audit `drift_check_run`.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import {
  compareStateToResources,
  planFindingSync,
  type LiveResourceLite,
} from "@/lib/drift/comparator";
import type { NormalizedStateEntry } from "@/lib/drift/parser";
import { serializeDriftFinding } from "@/lib/drift/serialize";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import IacState from "@/models/IacState";
import DriftFinding from "@/models/DriftFinding";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

/** Sanity ceiling on the live-resource snapshot pulled into memory. */
const MAX_LIVE_RESOURCES = 5_000;

export async function POST(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

    // 5 drift checks per user per minute (S0 §4 tfstate budget).
    const rl = rateLimit(`iac-check:${session.userId}`, 5, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many drift checks — try again shortly" },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSec) },
        }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    await connectDB();

    const state = await IacState.findById(id).select(
      "cloudAccountId sourceLabel resourceCount normalizedEntries"
    );
    if (!state) {
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    // Ownership: the state's account must belong to the session's org.
    const account = await CloudAccount.findOne({
      _id: state.cloudAccountId,
      organizationId: session.organizationId,
    })
      .select("label provider")
      .lean();
    if (!account) {
      // Same 404 as a missing doc — never reveal foreign states exist.
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    // Live snapshot: the account's cached vm/storage resources (one query,
    // served by the {cloudAccountId, provider, externalId} index prefix).
    // k8s-* rows are deliberately excluded — they belong to clusters, not
    // cloud accounts, and can't drift against a tfstate.
    const liveRaw = await Resource.find({
      cloudAccountId: state.cloudAccountId,
      type: { $in: ["vm", "storage"] },
    })
      .select("externalId type name instanceType region status")
      .sort({ externalId: 1 })
      .limit(MAX_LIVE_RESOURCES)
      .lean<LiveResourceLite[]>();

    // Normalized extract persisted at upload time (whitelisted by the parser).
    const normalized = state.normalizedEntries;
    const stateEntries: NormalizedStateEntry[] = (
      Array.isArray(normalized) ? normalized : []
    ) as NormalizedStateEntry[];

    // Pure comparison (heavily unit-tested: src/lib/__tests__/drift*.test.ts).
    const drafts = compareStateToResources(stateEntries, liveRaw);

    // Convergence plan against what's already stored for this state.
    const existing = await DriftFinding.find({ iacStateId: id })
      .select("_id resourceExternalId driftType status")
      .lean();
    const plan = planFindingSync(
      existing.map((doc) => ({
        id: String(doc._id),
        resourceExternalId: doc.resourceExternalId,
        driftType: doc.driftType,
        status: doc.status,
      })),
      drafts
    );

    const detectedAt = new Date();
    const operations: mongoose.AnyBulkWriteOperation[] = [];

    for (const draft of plan.toUpsert) {
      operations.push({
        updateOne: {
          filter: {
            iacStateId: state._id,
            resourceExternalId: draft.resourceExternalId,
          },
          update: {
            $set: {
              cloudAccountId: state.cloudAccountId,
              driftType: draft.driftType,
              details: draft.details,
              status: "open", // re-detected resolved findings re-open
              detectedAt,
            },
          },
          upsert: true,
        },
      });
    }

    if (plan.toResolveIds.length > 0) {
      operations.push({
        updateOne: {
          filter: { _id: { $in: plan.toResolveIds } },
          update: { $set: { status: "resolved" } },
        },
      });
    }

    if (operations.length > 0) {
      await DriftFinding.bulkWrite(operations, { ordered: false });
    }

    const openCount = await DriftFinding.countDocuments({
      iacStateId: id,
      status: "open",
    });

    await logAudit(
      session.userId,
      "drift_check_run",
      {
        iacStateId: id,
        cloudAccountId: String(state.cloudAccountId),
        provider: account.provider,
        accountLabel: account.label,
        sourceLabel: state.sourceLabel,
        stateResources: stateEntries.length,
        liveResources: liveRaw.length,
        detected: plan.toUpsert.length,
        resolved: plan.toResolveIds.length,
        reopened: plan.toReopenIds.length,
        openAfter: openCount,
      },
      id
    );

    // Current findings for this state so the UI can refresh in place.
    const findings = await DriftFinding.find({ iacStateId: id })
      .sort({ detectedAt: -1 })
      .limit(500)
      .lean();

    return NextResponse.json({
      report: {
        stateId: id,
        sourceLabel: state.sourceLabel,
        checkedAt: detectedAt.toISOString(),
        stateResources: stateEntries.length,
        liveResources: liveRaw.length,
        detected: plan.toUpsert.length,
        resolved: plan.toResolveIds.length,
        reopened: plan.toReopenIds.length,
        open: openCount,
      },
      findings: findings.map((doc) => ({
        ...serializeDriftFinding(doc),
        stateLabel: state.sourceLabel,
      })),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
