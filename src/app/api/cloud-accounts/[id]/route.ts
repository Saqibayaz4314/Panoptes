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
import { encryptJSON } from "@/lib/crypto";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { redact } from "@/lib/redact";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import CloudAccount from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import Resource from "@/models/Resource";
import VmSchedule from "@/models/VmSchedule";
import { buildProvider } from "@/lib/providers";
import { invalidateOrgCache } from "@/lib/orgCache";
import {
  serializeAccount,
  validateCredentialsShape,
  type CredentialsShape,
} from "../_lib/serializers";

interface RouteContext {
  params: { id: string };
}

/**
 * Load an account scoped to the current org. Returns null for missing ids,
 * malformed ids, or ids owned by another tenant (ownership failures surface
 * as 404 — never 403 — to avoid leaking existence of other tenants' data).
 */
async function findOwnedAccount(id: string, organizationId: string) {
  if (!mongoose.isValidObjectId(id)) {
    return null;
  }
  // +encryptedCredentials so PATCH can detect/reuse the vault blob.
  return CloudAccount.findOne({ _id: id, organizationId }).select(
    "+encryptedCredentials"
  );
}

// ---------------------------------------------------------------------------
// PATCH /api/cloud-accounts/[id] — update label/region, or rotate credentials
// ---------------------------------------------------------------------------

const patchAccountSchema = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
    region: z.string().trim().min(1).max(64).nullable().optional(),
    credentials: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (v) => v.label !== undefined || v.region !== undefined || v.credentials !== undefined,
    { message: "Provide at least one of: label, region, credentials" }
  );

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "PATCH");

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    await connectDB();
    const doc = await findOwnedAccount(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    const { label, region, credentials } = parsed.data;
    const changed: string[] = [];

    if (label !== undefined) {
      doc.label = label;
      changed.push("label");
    }
    if (region !== undefined) {
      // `null` actually clears the field on save — assigning `undefined` to
      // a Mongoose path is a no-op and the old value would survive.
      doc.region = region ?? null;
      changed.push("region");
    }

    if (credentials !== undefined) {
      if (doc.isMock) {
        return NextResponse.json(
          { error: "Mock accounts do not accept credentials" },
          { status: 400 }
        );
      }

      const problems = validateCredentialsShape(doc.provider, credentials);
      if (problems.length > 0) {
        return NextResponse.json(
          { error: "Invalid credentials for this provider", details: problems },
          { status: 400 }
        );
      }

      // Re-verify before re-encrypting, same as initial connect.
      const providerClient = buildProvider({
        accountId: String(doc._id),
        provider: doc.provider,
        label: doc.label ?? "",
        region: doc.region ?? undefined,
        isMock: false,
        credentials: credentials as CredentialsShape,
      });
      try {
        await providerClient.testConnection();
      } catch (err) {
        // Generic client-facing message — raw SDK detail stays server-side
        // only (redacted before logging).
        console.error(
          `[cloud-accounts] credential rotation test failed for account ${String(doc._id)}:`,
          redact(err)
        );
        return NextResponse.json(
          {
            error: `Cloud provider rejected the provided credentials (${doc.provider}). Double-check them and try again.`,
          },
          { status: 502 }
        );
      }

      doc.encryptedCredentials = encryptJSON(credentials);
      doc.syncHealth = undefined; // New identity needs a new inventory/billing check.
      doc.status = "connected"; // rotating creds resets any error state
      changed.push("credentials");
    }

    await doc.save();

    await logAudit(
      session.userId,
      "account_updated",
      { changedFields: changed, provider: doc.provider, label: doc.label },
      String(doc._id)
    );

    return NextResponse.json({ account: serializeAccount(doc.toObject()) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/cloud-accounts/[id] — remove account + cascade its data
// ---------------------------------------------------------------------------

export async function DELETE(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");

    // S1: removing an account cascades deletes — a valid TOTP code is
    // required when the acting user has 2FA enabled (pass-through when off).
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "cloud_account_delete"
    );
    if (twoFactorBlock) return twoFactorBlock;

    await connectDB();
    const doc = await findOwnedAccount(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    // Cascade: schedules reference resource ids, so collect those first.
    const resourceIds = await Resource.find({
      cloudAccountId: doc._id,
    }).distinct("_id");

    const [scheduleResult, resourceResult, costResult] = await Promise.all([
      resourceIds.length > 0
        ? VmSchedule.deleteMany({ resourceId: { $in: resourceIds } })
        : Promise.resolve({ deletedCount: 0 }),
      Resource.deleteMany({ cloudAccountId: doc._id }),
      CostRecord.deleteMany({ cloudAccountId: doc._id }),
    ]);

    await doc.deleteOne();

    await logAudit(
      session.userId,
      "account_deleted",
      {
        provider: doc.provider,
        label: doc.label,
        cascade: {
          resources: resourceResult.deletedCount,
          costRecords: costResult.deletedCount,
          schedules: scheduleResult.deletedCount,
        },
      },
      String(doc._id)
    );

    // Bust the org-level account cache so the next request doesn't serve
    // stale accountIds pointing at this now-deleted account.
    invalidateOrgCache(session.organizationId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
