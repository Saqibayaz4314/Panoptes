/**
 * /api/iac-states — Terraform state upload + listing (Phase 2 Module C,
 * spec §3.4/§3.5).
 *
 * GET  — the user's uploaded states as METADATA ONLY (the raw tfstate is
 *        encrypted at rest with the credential vault and `select: false`;
 *        it is never selected, echoed or returned), plus the drift findings
 *        across those states so the /iac-drift page gets everything in one
 *        round-trip.
 * POST — upload: readJsonBody with the 5 MB tfstate budget, zod-validate
 *        the request envelope, parse the tfstate through the whitelisted,
 *        prototype-pollution-proof parser, encrypt the raw state BEFORE
 *        storing, and persist the normalized extract + SHA-256 + count.
 *        Hardened: same-origin guard, viewer 403, rate-limit 5/min/user,
 *        audit `iac_state_uploaded`.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { encryptJSON } from "@/lib/crypto";
import { rateLimit } from "@/lib/rateLimit";
import {
  TFSTATE_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { parseTfState } from "@/lib/drift/parser";
import { serializeDriftFinding, serializeIacState } from "@/lib/drift/serialize";
import {
  labelForSecretType,
  secretTypesInTfState,
} from "@/lib/security/secretScan";
import { logSecurityEvent } from "@/lib/security/events";
import CloudAccount from "@/models/CloudAccount";
import IacState from "@/models/IacState";
import DriftFinding from "@/models/DriftFinding";

export const dynamic = "force-dynamic";

/** Hard ceiling on what one account's state list may return. */
const MAX_STATES_RETURNED = 100;
const MAX_FINDINGS_RETURNED = 500;

// ---------------------------------------------------------------------------
// GET /api/iac-states — states (metadata only) + their drift findings
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    await connectDB();

    // Ownership root: states are only visible through the user's accounts
    // (same pattern as the overview route).
    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id label provider isMock")
      .lean();
    const accountIds = accounts.map((a) => a._id);
    const accountMeta = new Map(
      accounts.map((a) => [
        String(a._id),
        { label: a.label, provider: a.provider, isMock: a.isMock },
      ])
    );

    const empty = accountIds.length === 0;

    const [states, findings, openAgg] = await Promise.all([
      empty
        ? Promise.resolve([])
        : IacState.find({ cloudAccountId: { $in: accountIds } })
            .sort({ uploadedAt: -1 })
            .limit(MAX_STATES_RETURNED)
            .lean(),
      empty
        ? Promise.resolve([])
        : DriftFinding.find({ cloudAccountId: { $in: accountIds } })
            .sort({ detectedAt: -1 })
            .limit(MAX_FINDINGS_RETURNED)
            .lean(),
      empty
        ? Promise.resolve([])
        : DriftFinding.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                status: "open",
              },
            },
            { $group: { _id: "$iacStateId", count: { $sum: 1 } } },
          ]),
    ]);

    const openByState = new Map<string, number>();
    for (const row of openAgg as { _id: unknown; count: number }[]) {
      openByState.set(String(row._id), row.count);
    }

    // State context joined onto findings (sourceLabel for the table).
    const labelByState = new Map<string, string>();
    for (const doc of states) {
      labelByState.set(String(doc._id), doc.sourceLabel ?? "");
    }

    return NextResponse.json({
      // NOTE: serializeIacState reads metadata fields only — the encrypted
      // raw state is never selected (select:false) nor serialized.
      states: states.map((doc) => {
        const meta = accountMeta.get(String(doc.cloudAccountId));
        return {
          ...serializeIacState(doc),
          accountLabel: meta?.label ?? null,
          provider: meta?.provider ?? null,
          isMock: meta?.isMock ?? false,
          openFindingCount: openByState.get(String(doc._id)) ?? 0,
        };
      }),
      findings: findings.map((doc) => ({
        ...serializeDriftFinding(doc),
        stateLabel: labelByState.get(String(doc.iacStateId)) ?? null,
      })),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/iac-states — upload a tfstate snapshot
// ---------------------------------------------------------------------------

const uploadSchema = z.object({
  cloudAccountId: z.string().min(1).max(64),
  sourceLabel: z.string().trim().min(1).max(120),
  /** Parsed tfstate JSON (object). Validated by the drift parser. */
  tfstate: z.unknown(),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

    // 5 uploads per user per minute (S0 §4 tfstate budget).
    const rl = rateLimit(`iac-upload:${session.userId}`, 5, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many state uploads — try again shortly" },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSec) },
        }
      );
    }

    // 5 MB body cap — enforced BEFORE JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, TFSTATE_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = uploadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { cloudAccountId, sourceLabel, tfstate } = parsed.data;

    if (!mongoose.isValidObjectId(cloudAccountId)) {
      return NextResponse.json(
        { error: "Cloud account not found" },
        { status: 404 }
      );
    }

    await connectDB();

    // Ownership: never reveal foreign accounts exist.
    const account = await CloudAccount.findOne({
      _id: cloudAccountId,
      organizationId: session.organizationId,
    })
      .select("label provider")
      .lean();
    if (!account) {
      return NextResponse.json(
        { error: "Cloud account not found" },
        { status: 404 }
      );
    }

    // Whitelisted, prototype-pollution-proof tfstate validation.
    const state = parseTfState(tfstate);
    if (!state.ok) {
      return NextResponse.json(
        { error: "Invalid Terraform state file", details: state.problems },
        { status: 400 }
      );
    }

    // Secrets gate (Slice C): reject the upload when the state carries
    // anything that looks like a live credential. The state is a common
    // leak vector (full attribute dumps) — failing here is far cheaper
    // than a leaked key. Only types are surfaced, never values, and the
    // raw state is NEVER persisted on rejection.
    const secretTypes = secretTypesInTfState(tfstate);
    if (secretTypes.length > 0) {
      await logAudit(
        session.userId,
        "iac_state_rejected_secrets",
        {
          cloudAccountId,
          provider: account.provider,
          accountLabel: account.label,
          sourceLabel,
          secretTypes,
          email: session.email,
        },
        null
      );
      await logSecurityEvent(
        session.organizationId,
        {
          type: "security_scan",
          severity: "high",
          sourceIp: null,
          details: {
            sourceLabel,
            secretTypes: secretTypes.join(", "),
          },
        },
        session.userId
      );
      return NextResponse.json(
        {
          error: `Upload rejected: state contains ${secretTypes
            .map((t) => labelForSecretType(t))
            .join(", ")}. Redact the value(s) and try again.`,
          code: "secrets_found",
          secretTypes,
        },
        { status: 422 }
      );
    }

    // The tfstate is credentials-grade: encrypt BEFORE persisting, and only
    // ever store the vault wire format. The normalized extract + hash are
    // the only plaintext derivatives kept.
    const encryptedRawState = encryptJSON(tfstate);
    const sha256Hash = crypto
      .createHash("sha256")
      .update(JSON.stringify(tfstate))
      .digest("hex");

    const doc = await IacState.create({
      organizationId: session.organizationId,
      cloudAccountId,
      sourceLabel,
      encryptedRawState,
      sha256Hash,
      resourceCount: state.resourceCount,
      normalizedEntries: state.entries,
      uploadedAt: new Date(),
    });

    await logAudit(
      session.userId,
      "iac_state_uploaded",
      {
        cloudAccountId,
        provider: account.provider,
        accountLabel: account.label,
        sourceLabel,
        resourceCount: state.resourceCount,
        sha256Hash,
        email: session.email,
      },
      String(doc._id)
    );

    return NextResponse.json(
      {
        state: {
          ...serializeIacState(doc.toObject()),
          accountLabel: account.label,
          provider: account.provider,
          isMock: false,
          openFindingCount: 0,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
