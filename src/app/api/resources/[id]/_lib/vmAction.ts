/**
 * Shared handler for POST /api/resources/[id]/{start,stop,restart}.
 *
 * Flow (spec §5 — actions go live, reads stay cached):
 *  1. requireSession → 401; requireWriteAccess → viewers get 403.
 *  2. Load the cached Resource; ownership via its cloud account's org (404,
 *     never 403, so existence of other tenants' resources isn't leaked).
 *  3. Call the live provider SDK through the provider registry.
 *  4. Optimistically update the cached status in Mongo.
 *  5. Write an audit-log entry.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { redact } from "@/lib/redact";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { getProvider } from "@/lib/providers";
import CloudAccount from "@/models/CloudAccount";
import Resource, { type ResourceStatus } from "@/models/Resource";

export type VmAction = "start" | "stop" | "restart";

/** Optimistic cached status after each action succeeds. */
const TARGET_STATUS: Record<VmAction, ResourceStatus> = {
  start: "running",
  stop: "stopped",
  restart: "running",
};

export async function handleVmAction(
  req: NextRequest,
  id: string,
  action: VmAction
): Promise<NextResponse> {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");

    await connectDB();

    // S1: ALL three power actions (start/stop/restart) require a valid TOTP
    // code when the acting user has 2FA enabled — consistent rule, zero
    // change when 2FA is off (see src/lib/twoFactor.ts).
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      `vm_${action}`
    );
    if (twoFactorBlock) return twoFactorBlock;

    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }

    const resource = await Resource.findById(id);
    if (!resource) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }
    if (resource.type !== "vm") {
      return NextResponse.json(
        { error: "Start/stop/restart only apply to VM resources" },
        { status: 400 }
      );
    }

    // Ownership: the resource's cloud account must belong to this org.
    // +encryptedCredentials is required for live (non-mock) providers.
    const account = await CloudAccount.findOne({
      _id: resource.cloudAccountId,
      organizationId: session.organizationId,
    }).select("+encryptedCredentials");
    if (!account) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }

    // Live provider call — failures surface as 502 (upstream provider error).
    try {
      const provider = getProvider(account);
      // Mock accounts keep their fleet in process memory, hydrated by
      // listVMs(). After a server restart (before the next cron sync) the
      // store is empty, so hydrate it here — action routes are the live
      // path anyway, and for real providers this branch never runs.
      if (account.isMock) {
        await provider.listVMs();
      }
      // Pass the resource's region so region-scoped providers (AWS) hit the
      // right endpoint instead of the account default.
      if (action === "start") {
        await provider.startVM(resource.externalId ?? "", resource.region ?? undefined);
      } else if (action === "stop") {
        await provider.stopVM(resource.externalId ?? "", resource.region ?? undefined);
      } else {
        await provider.restartVM(resource.externalId ?? "", resource.region ?? undefined);
      }
    } catch (err) {
      // Raw provider errors can embed internal detail — log redacted and
      // answer the client with a generic message only.
      console.error(
        `[vm-action] ${action} failed for ${resource.externalId}:`,
        redact(err)
      );
      return NextResponse.json(
        { error: `Could not ${action} this VM right now — the cloud provider rejected the request. Try again shortly.` },
        { status: 502 }
      );
    }

    // Optimistically update the cached snapshot so the UI reflects the
    // change immediately; the next sync will reconcile with the cloud.
    resource.status = TARGET_STATUS[action];
    await resource.save();

    await logAudit(
      session.userId,
      `vm_${action}`,
      {
        resourceName: resource.name,
        externalId: resource.externalId,
        provider: resource.provider,
        region: resource.region ?? null,
        accountLabel: account.label,
      },
      String(resource._id)
    );

    return NextResponse.json({
      resource: {
        id: String(resource._id),
        type: resource.type,
        provider: resource.provider,
        externalId: resource.externalId,
        name: resource.name,
        region: resource.region ?? null,
        status: resource.status,
        instanceType: resource.instanceType ?? null,
        sizeBytes: resource.sizeBytes ?? null,
        ipAddress: resource.ipAddress ?? null,
        tags: resource.tags ?? [],
        lastSyncedAt: resource.lastSyncedAt?.toISOString() ?? null,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
