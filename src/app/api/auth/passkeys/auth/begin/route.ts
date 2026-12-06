/**
 * /api/auth/passkeys/auth/begin — step 1 of passkey LOGIN (Slice F).
 *
 * GET — PUBLIC (no session: the user has only completed the password step).
 * The challenge read here was stored on the User doc by authorize() after a
 * valid password, so this endpoint works for exactly the in-flight sign-in.
 * Responses are deliberately generic — no user enumeration. Rate-limited
 * per email+IP (5/min).
 */

import { NextRequest, NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { connectDB } from "@/lib/db";
import { passkeyLoginRateLimit } from "@/lib/rateLimit";
import { requestClientIp } from "@/lib/requestInfo";
import { rpConfig } from "@/lib/passkeys";
import User from "@/models/User";
import PasskeyCredential from "@/models/PasskeyCredential";

export const dynamic = "force-dynamic";

const NO_SIGN_IN = "No passkey sign-in in progress";

export async function GET(req: NextRequest) {
  try {
    const email = (req.nextUrl.searchParams.get("email") ?? "")
      .toLowerCase()
      .trim();
    if (!email || email.length > 254 || !email.includes("@")) {
      return NextResponse.json({ error: NO_SIGN_IN }, { status: 400 });
    }

    const limit = passkeyLoginRateLimit(email, requestClientIp());
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    const user = await User.findOne({ email })
      .select("+passkeyChallenge +passkeyChallengeExpiresAt")
      .lean();

    if (!user || !user.passkeyChallenge || !user.passkeyChallengeExpiresAt) {
      return NextResponse.json({ error: NO_SIGN_IN }, { status: 400 });
    }
    if (new Date(user.passkeyChallengeExpiresAt).getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Passkey sign-in expired — sign in again" },
        { status: 400 }
      );
    }

    const creds = await PasskeyCredential.find({ userId: user._id })
      .select("credentialId transports")
      .lean();
    if (creds.length === 0) {
      return NextResponse.json({ error: NO_SIGN_IN }, { status: 400 });
    }

    const { rpID } = rpConfig();
    const options = await generateAuthenticationOptions({
      rpID,
      challenge: user.passkeyChallenge,
      allowCredentials: creds.map((c) => ({
        id: c.credentialId,
        transports: c.transports?.length ? c.transports : undefined,
      })),
      userVerification: "preferred",
    });

    const res = NextResponse.json({ options });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    console.error("[passkeys] auth/begin failed:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
