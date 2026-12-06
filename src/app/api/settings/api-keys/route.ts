/**
 * /api/settings/api-keys — scoped API key management (Slice D).
 *
 * GET  — masked list of the organization's keys (keyId, name, scopes,
 *        last4, lifecycle timestamps). The secret hash is select:false —
 *        it is never selected, echoed or returned.
 * POST — create a key. The FULL PLAINTEXT is returned exactly once in the
 *        response; only its SHA-256 hash is stored. Rate-limited 10/min.
 *
 * Auth: cookie session required (keys cannot create keys). Writes need a
 * write-capable role; listing is open to every member. Audit on both.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard, readJsonBody, JSON_BODY_LIMIT } from "@/lib/http";
import { generateApiKey } from "@/lib/apiKeys";
import ApiKey, { API_KEY_SCOPES, type ApiKeyScope } from "@/models/ApiKey";

export const dynamic = "force-dynamic";

const createKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1)
    .max(API_KEY_SCOPES.length)
    .transform((v) => Array.from(new Set(v)) as ApiKeyScope[]),
});

function serializeKey(key: Record<string, unknown> & { _id: unknown }) {
  return {
    id: String(key._id),
    keyId: key.keyId,
    name: key.name,
    scopes: key.scopes,
    last4: key.last4,
    createdAt: key.createdAt instanceof Date ? key.createdAt.toISOString() : key.createdAt,
    lastUsedAt: key.lastUsedAt instanceof Date ? key.lastUsedAt.toISOString() : null,
    expiresAt: key.expiresAt instanceof Date ? key.expiresAt.toISOString() : null,
    revokedAt: key.revokedAt instanceof Date ? key.revokedAt.toISOString() : null,
  };
}

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const keys = await ApiKey.find({ organizationId: session.organizationId })
      .sort({ createdAt: -1 })
      .lean();

    const res = NextResponse.json({
      keys: keys.map((k) => serializeKey(k)),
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
    requireWriteAccess(session, "POST");

    const limit = rateLimit(`api-key-create:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many API keys created — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = createKeySchema.safeParse(body);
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

    const generated = generateApiKey();
    const doc = await ApiKey.create({
      organizationId: session.organizationId,
      userId: session.userId,
      name: parsed.data.name,
      keyId: generated.keyId,
      keyHash: generated.keyHash,
      last4: generated.last4,
      scopes: parsed.data.scopes,
    });

    await logAudit(
      session.userId,
      "api_key_created",
      {
        keyId: generated.keyId,
        name: parsed.data.name,
        scopes: parsed.data.scopes,
        email: session.email,
      },
      String(doc._id)
    );

    // The plaintext appears exactly once — here. It is not stored, not
    // logged, and can never be recovered.
    return NextResponse.json(
      {
        key: generated.plaintext,
        apiKey: serializeKey(doc.toObject()),
      },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
