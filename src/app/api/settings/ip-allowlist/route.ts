/**
 * /api/settings/ip-allowlist — org sign-in IP allowlist (Slice E).
 *
 * GET  — current entries + the caller's resolved IP (so the UI can warn
 *        before a change that would lock the org out).
 * POST — { action: "add" | "remove", cidr, confirmLockout? } owner-only,
 *        zod-validated, rate-limited 10/min, audited. Empty list =
 *        feature disabled.
 *
 * Lockout protection: if applying the change would leave a non-empty list
 * that does NOT include the caller's IP, the request is refused with 409
 * { code: "lockout_risk" } unless the owner explicitly passes
 * `confirmLockout: true` — a stray API call cannot lock the org out.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireOwner,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard, readJsonBody, JSON_BODY_LIMIT } from "@/lib/http";
import { requestClientIp } from "@/lib/requestInfo";
import { ipInAllowlist, isValidCidr } from "@/lib/security/ipAllowlist";
import { invalidateIpAllowlistCache } from "@/lib/orgCache";
import Organization from "@/models/Organization";

export const dynamic = "force-dynamic";

const MAX_ENTRIES = 50;

const cidrSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidCidr, {
    message: "Not a valid CIDR — use IPv4 (203.0.113.0/24) or IPv6 (2001:db8::/32)",
  });

const updateSchema = z.object({
  action: z.enum(["add", "remove"]),
  cidr: cidrSchema,
  confirmLockout: z.boolean().optional(),
});

function lockoutRiskResponse(currentIp: string) {
  return NextResponse.json(
    {
      error:
        "This change would block your current IP from signing in. Confirm to proceed.",
      code: "lockout_risk",
      currentIp,
    },
    { status: 409 }
  );
}

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();
    const org = await Organization.findById(session.organizationId)
      .select("allowedIpCidrs")
      .lean();
    const res = NextResponse.json({
      allowedIpCidrs: org?.allowedIpCidrs ?? [],
      currentIp: requestClientIp(),
    });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireOwner(session);

    const limit = rateLimit(`ip-allowlist:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = updateSchema.safeParse(body);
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

    const org = await Organization.findById(session.organizationId)
      .select("allowedIpCidrs")
      .lean();
    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const current = org.allowedIpCidrs ?? [];
    const { action, cidr, confirmLockout } = parsed.data;

    if (action === "add") {
      if (!current.includes(cidr) && current.length >= MAX_ENTRIES) {
        return NextResponse.json(
          { error: `Allowlist is limited to ${MAX_ENTRIES} entries` },
          { status: 400 }
        );
      }
    }

    const nextList =
      action === "add"
        ? current.includes(cidr)
          ? current
          : [...current, cidr]
        : current.filter((entry) => entry !== cidr);

    // Lockout protection: an active (non-empty) allowlist that no longer
    // matches the caller's IP would sign every member out — require an
    // explicit confirmation for that specific change.
    const currentIp = requestClientIp();
    if (nextList.length > 0 && !ipInAllowlist(currentIp, nextList) && !confirmLockout) {
      return lockoutRiskResponse(currentIp);
    }

    const updated = await Organization.findByIdAndUpdate(
      session.organizationId,
      action === "add"
        ? { $addToSet: { allowedIpCidrs: cidr } }
        : { $pull: { allowedIpCidrs: cidr } },
      { new: true }
    )
      .select("allowedIpCidrs")
      .lean();

    invalidateIpAllowlistCache(session.organizationId);

    await logAudit(
      session.userId,
      action === "add" ? "ip_allowlist_added" : "ip_allowlist_removed",
      {
        cidr,
        confirmLockout: confirmLockout === true,
        email: session.email,
      }
    );

    return NextResponse.json({
      allowedIpCidrs: updated?.allowedIpCidrs ?? [],
      currentIp,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
