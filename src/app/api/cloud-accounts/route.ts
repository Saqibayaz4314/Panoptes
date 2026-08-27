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
import CloudAccount, { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import { buildProvider } from "@/lib/providers";
import {
  serializeAccount,
  validateCredentialsShape,
  type CredentialsShape,
} from "./_lib/serializers";

// ---------------------------------------------------------------------------
// GET /api/cloud-accounts — list the current user's connected accounts
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    // +encryptedCredentials is selected ONLY to compute the hasCredentials
    // mask — it is stripped by serializeAccount before responding.
    const accounts = await CloudAccount.find({ userId: session.userId })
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
  provider: z.enum(CLOUD_PROVIDERS),
  label: z.string().trim().min(1).max(120),
  region: z.string().trim().min(1).max(64).optional(),
  isMock: z.boolean().default(false),
  credentials: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      );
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
        const message =
          err instanceof Error ? err.message : "Connection test failed";
        return NextResponse.json(
          { error: `Could not connect to ${provider}: ${message}` },
          { status: 502 }
        );
      }

      encryptedCredentials = encryptJSON(credentials);
    }

    await connectDB();
    const doc = await CloudAccount.create({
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

    return NextResponse.json(
      { account: serializeAccount(doc.toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
