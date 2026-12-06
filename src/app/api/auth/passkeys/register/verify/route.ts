/**
 * /api/auth/passkeys/register/verify — step 2 of passkey enrollment (Slice F).
 *
 * POST — session-required. Verifies the attestation response against the
 * single-use in-memory challenge (consumed only on a MATCH — a wrong
 * challenge cannot burn an in-flight enrollment). On success the credential
 * is stored (public key base64url-encoded) and audit-logged.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  verifyRegistrationResponse,
  type VerifiedRegistrationResponse,
} from "@simplewebauthn/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  crossOriginGuard,
  JSON_BODY_LIMIT,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import {
  consumeRegistrationChallenge,
  isRegistrationResponseJSON,
  rpConfig,
  serializeCredentialPublicKey,
} from "@/lib/passkeys";
import PasskeyCredential from "@/models/PasskeyCredential";

const schema = z.object({
  response: z
    .unknown()
    .refine(isRegistrationResponseJSON, "Malformed WebAuthn registration response"),
  deviceLabel: z.string().trim().max(80).optional(),
});

export async function POST(req: NextRequest) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;

  try {
    const session = await requireSession();

    const limit = rateLimit(`passkey-register:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many enrollment attempts — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let raw: unknown;
    try {
      raw = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = schema.safeParse(raw);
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

    const { rpID, expectedOrigin } = rpConfig();

    let verification: VerifiedRegistrationResponse;
    try {
      verification = await verifyRegistrationResponse({
        response: parsed.data.response,
        // Single-use: the callback consumes the stored challenge only when
        // it matches — a replay or wrong challenge fails verification.
        expectedChallenge: (challenge) =>
          consumeRegistrationChallenge(session.userId, challenge),
        expectedOrigin,
        expectedRPID: rpID,
      });
    } catch (err) {
      // Any library-level rejection (bad signature, wrong origin, replay,
      // malformed attestation) is a failed enrollment — never 500.
      console.error("[passkeys] registration verification failed:", err);
      await logAudit(session.userId, "passkey_enroll_failed", {
        email: session.email,
      });
      return NextResponse.json(
        { error: "Passkey registration failed — try again" },
        { status: 400 }
      );
    }

    if (!verification.verified) {
      await logAudit(session.userId, "passkey_enroll_failed", {
        email: session.email,
      });
      return NextResponse.json(
        { error: "Passkey registration failed — try again" },
        { status: 400 }
      );
    }

    const credential = verification.registrationInfo.credential;

    await PasskeyCredential.create({
      userId: session.userId,
      credentialId: credential.id,
      publicKey: serializeCredentialPublicKey(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      deviceLabel: parsed.data.deviceLabel ?? "",
    });

    await logAudit(session.userId, "passkey_enrolled", {
      email: session.email,
      deviceLabel: parsed.data.deviceLabel ?? "",
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
