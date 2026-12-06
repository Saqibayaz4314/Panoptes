/**
 * /api/auth/passkeys/register/begin — step 1 of passkey enrollment (Slice F).
 *
 * GET — session-required. Issues a WebAuthn registration challenge (kept
 * in-memory, single-use) and returns creation options the browser passes
 * straight to navigator.credentials.create(). Already-enrolled credentials
 * are excluded so the same authenticator cannot be registered twice.
 */

import { NextResponse } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import {
  generatePasskeyChallenge,
  rpConfig,
  storeRegistrationChallenge,
} from "@/lib/passkeys";
import PasskeyCredential from "@/models/PasskeyCredential";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();

    const limit = rateLimit(`passkey-register:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many enrollment attempts — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    const existing = await PasskeyCredential.find({ userId: session.userId })
      .select("credentialId transports")
      .lean();

    const challenge = generatePasskeyChallenge();
    const { rpID } = rpConfig();

    const options = await generateRegistrationOptions({
      rpName: "Panoptes",
      rpID,
      userName: session.email || "user",
      userID: new TextEncoder().encode(session.userId),
      challenge,
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({
        id: c.credentialId,
        transports: c.transports?.length ? c.transports : undefined,
      })),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });

    storeRegistrationChallenge(session.userId, challenge);

    const res = NextResponse.json({ options });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
