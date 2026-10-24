import { NextRequest, NextResponse } from "next/server";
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
import CloudAccount, { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import { buildProvider } from "@/lib/providers";
import { invalidateOrgCache } from "@/lib/orgCache";
import {
  serializeAccount,
  validateCredentialsShape,
  type CredentialsShape,
} from "./_lib/serializers";
import { checkUsageLimit } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";

// ---------------------------------------------------------------------------
// GET /api/cloud-accounts — list the current user's connected accounts
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    // +encryptedCredentials is selected ONLY to compute the hasCredentials
    // mask — it is stripped by serializeAccount before responding.
    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("+encryptedCredentials")
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({ accounts: accounts.map(serializeAccount) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/cloud-accounts — connect a new cloud account
// ---------------------------------------------------------------------------

const createAccountSchema = z.object({
  // k8s clusters connect via /api/k8s-clusters — not cloud accounts.
  provider: z.enum(BILLABLE_PROVIDERS),
  label: z.string().trim().min(1).max(120),
  region: z.string().trim().min(1).max(64).optional(),
  isMock: z.boolean().default(false),
  credentials: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { provider, label, region, isMock, credentials } = parsed.data;

    // Mock/demo accounts are not offered in the product — the seed script is
    // the only supported way to create demo data. Gate the API path so a
    // direct request can't bypass the removed UI option.
    if (isMock && process.env.ALLOW_MOCK_ACCOUNTS !== "true") {
      return NextResponse.json(
        { error: "Demo accounts are not enabled on this deployment." },
        { status: 403 }
      );
    }

    await connectDB();

    // -----------------------------------------------------------------------
    // Plan limit check — must run before any write.
    // -----------------------------------------------------------------------
    const [entitlement, currentAccountCount] = await Promise.all([
      getOrgEntitlement(session.organizationId),
      CloudAccount.countDocuments({ organizationId: session.organizationId }),
    ]);

    const effectiveTier = entitlement.effectiveTier;
    const limitCheck = checkUsageLimit(effectiveTier, "maxCloudAccounts", currentAccountCount);
    if (!limitCheck.allowed) {
      return NextResponse.json(
        { error: limitCheck.reason, code: "plan_limit", upgradeToTier: limitCheck.upgradeToTier, requiredPlan: "pro" },
        { status: limitCheck.status }
      );
    }

    let encryptedCredentials: string | undefined;

    if (isMock) {
      // Demo mode: no credentials stored, nothing to encrypt.
    } else {
      const problems = validateCredentialsShape(provider, credentials);
      if (problems.length > 0) {
        return NextResponse.json(
          { error: "Invalid credentials for this provider", details: problems },
          { status: 400 }
        );
      }

      // Verify credentials work BEFORE persisting anything.
      const providerClient = buildProvider({
        accountId: "pending",
        provider,
        label,
        region,
        isMock: false,
        credentials: credentials as CredentialsShape,
      });
      try {
        await providerClient.testConnection();
      } catch (err) {
        // Generic client-facing message — raw SDK errors can embed
        // endpoints, account ids or worse, so they stay server-side only
        // (redacted before logging).
        console.error(
          `[cloud-accounts] connection test failed for provider ${provider}:`,
          redact(err)
        );
        return NextResponse.json(
          {
            error: `Cloud provider rejected the provided credentials (${provider}). Double-check them and try again.`,
          },
          { status: 502 }
        );
      }

      encryptedCredentials = encryptJSON(credentials);
    }

    await connectDB();
    const doc = await CloudAccount.create({
      organizationId: session.organizationId,
      userId: session.userId,
      provider,
      label,
      region: region ?? undefined,
      isMock,
      encryptedCredentials,
      status: "connected",
    });

    await logAudit(
      session.userId,
      "account_connected",
      { provider, label, isMock, email: session.email },
      String(doc._id)
    );

    // Invalidate the org-level account cache immediately so the next
    // /api/resources or billing request picks up the new account.
    invalidateOrgCache(session.organizationId);

    return NextResponse.json(
      { account: serializeAccount(doc.toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
