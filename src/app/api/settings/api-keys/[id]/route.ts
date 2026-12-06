/**
 * DELETE /api/settings/api-keys/[id] — revoke an organization API key
 * (Slice D). Org-scoped: a key id from another organization behaves as
 * not-found. Revocation is a soft delete (`revokedAt`) so audits and the
 * key list keep showing history.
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
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import ApiKey from "@/models/ApiKey";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");

    const limit = rateLimit(`api-key-revoke:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "API key not found" }, { status: 404 });
    }

    await connectDB();

    const key = await ApiKey.findOneAndUpdate(
      { _id: params.id, organizationId: session.organizationId },
      { $set: { revokedAt: new Date() } },
      { new: true }
    ).lean();

    if (!key) {
      return NextResponse.json({ error: "API key not found" }, { status: 404 });
    }

    await logAudit(
      session.userId,
      "api_key_revoked",
      { keyId: key.keyId, name: key.name, email: session.email },
      String(key._id)
    );

    return NextResponse.json({ ok: true, id: String(key._id) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
