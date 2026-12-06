/**
 * /api/auth/passkeys/auth/verify — step 2 of passkey LOGIN (Slice F).
 *
 * POST — PUBLIC (no session). Verifies the WebAuthn assertion against the
 * challenge stored on the User doc, then atomically consumes the challenge
 * AND mints a single-use 60s passkey login token in ONE conditional write
 * (two racing verifications cannot both mint). The client hands that token
 * to signIn("credentials", { email, passkeyLoginToken }) — authorize()
 * compares its sha256 in constant time and consumes it the same way.
 *
 * The signature counter is persisted; a regression (possible cloned
 * authenticator) is flagged as a security event. Rate-limited 5/min per
 * email+IP. Unknown-email and no-challenge responses are identical — no
 * user enumeration.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  verifyAuthenticationResponse,
  type VerifiedAuthenticationResponse,
} from "@simplewebauthn/server";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { logSecurityEvent } from "@/lib/security/events";
import { passkeyLoginRateLimit } from "@/lib/rateLimit";
import { requestClientIp } from "@/lib/requestInfo";
import {
  crossOriginGuard,
  JSON_BODY_LIMIT,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import {
  generatePasskeyLoginToken,
  hashPasskeyLoginToken,
  isAuthenticationResponseJSON,
  parseCredentialPublicKey,
  PASSKEY_LOGIN_TOKEN_TTL_MS,
  rpConfig,
} from "@/lib/passkeys";
import User from "@/models/User";
import PasskeyCredential from "@/models/PasskeyCredential";

const schema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v.includes("@"), "Invalid email"),
  response: z
    .unknown()
    .refine(isAuthenticationResponseJSON, "Malformed WebAuthn authentication response"),
});

const NO_SIGN_IN = "No passkey sign-in in progress";
const VERIFY_FAILED = "Passkey verification failed";

export async function POST(req: NextRequest) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;

  try {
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

    const limit = passkeyLoginRateLimit(parsed.data.email, requestClientIp());
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    const user = await User.findOne({ email: parsed.data.email })
      .select("+passkeyChallenge +passkeyChallengeExpiresAt")
      .lean();

    if (!user || !user.passkeyChallenge || !user.passkeyChallengeExpiresAt) {
      return NextResponse.json({ error: NO_SIGN_IN }, { status: 400 });
    }
    const storedChallenge = user.passkeyChallenge;
    if (new Date(user.passkeyChallengeExpiresAt).getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Passkey sign-in expired — sign in again" },
        { status: 400 }
      );
    }

    const creds = await PasskeyCredential.find({ userId: user._id }).lean();
    const match = creds.find((c) => c.credentialId === parsed.data.response.id);
    if (!match) {
      await logAudit(String(user._id), "passkey_login_failed", {
        email: parsed.data.email,
        reason: "unknown_credential",
      });
      return NextResponse.json({ error: VERIFY_FAILED }, { status: 400 });
    }

    const { rpID, expectedOrigin } = rpConfig();

    let verification: VerifiedAuthenticationResponse;
    try {
      verification = await verifyAuthenticationResponse({
        response: parsed.data.response,
        expectedChallenge: storedChallenge,
        expectedOrigin,
        expectedRPID: rpID,
        credential: {
          id: match.credentialId,
          publicKey: parseCredentialPublicKey(match.publicKey),
          counter: match.counter ?? 0,
          transports: match.transports?.length ? match.transports : undefined,
        },
        requireUserVerification: true,
      });
    } catch (err) {
      console.error("[passkeys] auth/verify rejected:", err);
      await logAudit(String(user._id), "passkey_login_failed", {
        email: parsed.data.email,
        reason: "verification_rejected",
      });
      return NextResponse.json({ error: VERIFY_FAILED }, { status: 400 });
    }

    if (!verification.verified) {
      await logAudit(String(user._id), "passkey_login_failed", {
        email: parsed.data.email,
        reason: "not_verified",
      });
      return NextResponse.json({ error: VERIFY_FAILED }, { status: 400 });
    }

    // Atomic single-use consumption + token mint in ONE conditional write.
    const token = generatePasskeyLoginToken();
    const written = await User.updateOne(
      { _id: user._id, passkeyChallenge: storedChallenge },
      {
        $set: {
          passkeyLoginTokenHash: hashPasskeyLoginToken(token),
          passkeyLoginTokenExpiresAt: new Date(
            Date.now() + PASSKEY_LOGIN_TOKEN_TTL_MS
          ),
        },
        $unset: { passkeyChallenge: "", passkeyChallengeExpiresAt: "" },
      }
    );
    if (written.modifiedCount !== 1) {
      await logAudit(String(user._id), "passkey_login_failed", {
        email: parsed.data.email,
        reason: "challenge_already_consumed",
      });
      return NextResponse.json(
        { error: "Passkey challenge already used — sign in again" },
        { status: 400 }
      );
    }

    // Signature counter: a non-increasing counter suggests a cloned
    // authenticator — flag it (the credential is still usable).
    const newCounter = verification.authenticationInfo.newCounter;
    if (typeof match.counter === "number" && newCounter <= match.counter) {
      await logSecurityEvent(
        String(user.organizationId),
        {
          type: "passkey_counter_anomaly",
          sourceIp: requestClientIp(),
          details: {
            email: parsed.data.email,
            storedCounter: match.counter,
            newCounter,
          },
        },
        String(user._id)
      );
    }
    await PasskeyCredential.updateOne(
      { _id: match._id },
      { $set: { counter: newCounter } }
    );

    await logAudit(String(user._id), "passkey_login_verified", {
      email: parsed.data.email,
    });

    return NextResponse.json({
      ok: true,
      email: parsed.data.email,
      passkeyLoginToken: token,
    });
  } catch (err) {
    console.error("[passkeys] auth/verify error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
