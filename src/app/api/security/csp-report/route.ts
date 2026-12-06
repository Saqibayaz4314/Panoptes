/**
 * POST /api/security/csp-report — browser-fired Content-Security-Policy
 * violation collector (SECURITY_UPGRADE_SPEC Slice B).
 *
 * PUBLIC by design: browsers send these reports without any auth header,
 * so there is no session requirement. The body is fully attacker-
 * controlled, hence:
 *  - zod-validated `{csp-report}` envelope with bounded field lengths
 *  - per-IP rate limit (30/min) — reports are cheap to forge, so the
 *    collector must be cheap to flood
 *  - org attribution only when the reporting browser holds a valid
 *    session cookie; otherwise the row is stored under the anonymous
 *    sentinel org (never shown in any tenant's events list, but kept
 *    for diagnostics)
 *  - `script-sample` / `original-policy` are deliberately NOT stored
 *    (samples can leak inline-code fragments; policies are redundant)
 *
 * Returns 204 on success (standard for report endpoints — browsers ignore
 * the body anyway), 400 on an invalid envelope, 429 when rate-limited.
 */

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { logSecurityEvent } from "@/lib/security/events";

export const dynamic = "force-dynamic";

/** Sentinel org for reports from logged-out browsers — never matches a real org id. */
const ANONYMOUS_ORG_ID = "000000000000000000000000";

const cspReportSchema = z.object({
  "csp-report": z
    .object({
      "document-uri": z.string().max(2048).optional(),
      "blocked-uri": z.string().max(2048).optional(),
      "violated-directive": z.string().max(300).optional(),
      "effective-directive": z.string().max(300).optional(),
      "original-policy": z.string().max(8000).optional(),
      disposition: z.string().max(32).optional(),
      "status-code": z.number().int().min(100).max(599).optional(),
      "script-sample": z.string().max(40).optional(),
      "source-file": z.string().max(2048).optional(),
      "line-number": z.number().int().optional(),
      "column-number": z.number().int().optional(),
    })
    .passthrough()
    .refine(
      (r) =>
        typeof r["document-uri"] === "string" ||
        typeof r["blocked-uri"] === "string" ||
        typeof r["violated-directive"] === "string" ||
        typeof r["effective-directive"] === "string",
      "CSP report carries no identifying fields"
    ),
});

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);

  const limit = rateLimit(`csp-report:${ip}`, 30, 60_000);
  if (limit.limited) {
    return NextResponse.json(
      { error: "Too many CSP reports from this address" },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  let body: unknown;
  try {
    body = await readJsonBody(req, 64 * 1024);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = cspReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid CSP report" }, { status: 400 });
  }

  const report = parsed.data["csp-report"] ?? {};
  // Some older browsers use `violated-directive` (ends with the directive
  // name); `effective-directive` is the modern field.
  const violatedDirective =
    report["effective-directive"] || report["violated-directive"];

  // Optional attribution: a logged-in user's same-origin report carries the
  // session cookie. Anonymous reports go to the sentinel org.
  let organizationId = ANONYMOUS_ORG_ID;
  let userId: string | null = null;
  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.userId && session.user.organizationId) {
      organizationId = session.user.organizationId;
      userId = session.user.userId;
    }
  } catch {
    // Session resolution must never block report ingestion.
  }

  await logSecurityEvent(
    organizationId,
    {
      type: "csp_violation",
      sourceIp: ip,
      userAgent: req.headers.get("user-agent"),
      documentUri: report["document-uri"],
      blockedUri: report["blocked-uri"],
      violatedDirective,
      details: {
        statusCode: report["status-code"],
        disposition: report.disposition,
        sourceFile: report["source-file"],
        lineNumber: report["line-number"],
        columnNumber: report["column-number"],
      },
    },
    userId
  );

  return new NextResponse(null, { status: 204 });
}
