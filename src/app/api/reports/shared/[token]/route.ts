/**
 * Feature 4 (f4-05) — GET /api/reports/shared/[token]
 *
 * Public, unauthenticated read-only executive report view. The URL itself is
 * the credential (opaque 256-bit token), so:
 *   - no session is required,
 *   - revoked / expired / missing links all 404 identically (no existence
 *     oracle for token guessing),
 *   - the response never leaks the organizationId,
 *   - per-IP rate limiting + no-store headers guard casual scraping.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { clientIp, crossOriginGuard, toHttpErrorResponse } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";
import ReportShareLink from "@/models/ReportShareLink";

export const dynamic = "force-dynamic";

/** Public share links: 30 views per IP per minute. */
const SHARED_REPORT_RATE_LIMIT = 30;
const SHARED_REPORT_WINDOW_MS = 60_000;

export async function GET(
  req: NextRequest,
  { params }: { params: { token: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const limit = rateLimit(
      `shared-report:${clientIp(req)}`,
      SHARED_REPORT_RATE_LIMIT,
      SHARED_REPORT_WINDOW_MS
    );
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests, please try again shortly" },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    await connectDB();

    const now = new Date();
    const link = await ReportShareLink.findOne({
      token: params.token,
      revokedAt: null,
      expiresAt: { $gt: now },
    })
      .select("organizationId accentColor")
      .lean();

    // One 404 for missing / revoked / expired — no existence oracle.
    if (!link) {
      return NextResponse.json(
        { error: "Share link not found or expired" },
        { status: 404 }
      );
    }

    const report = await assembleExecutiveReport(
      String(link.organizationId),
      now
    );

    return NextResponse.json(
      {
        report,
        branding: {
          orgName: report.orgName,
          accentColor: link.accentColor ?? "#6366F1",
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, private",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }
    );
  } catch (err) {
    return toHttpErrorResponse(err);
  }
}
