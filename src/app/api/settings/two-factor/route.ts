/** Self-service TOTP enrollment and lifecycle. All successful codes are atomic single-use. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticator } from "otplib";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { JSON_BODY_LIMIT, crossOriginGuard, readJsonBody, toHttpErrorResponse } from "@/lib/http";
import { twoFactorVerifyRateLimit } from "@/lib/rateLimit";
import { buildOtpauthUri, consumeTotpCode, encryptTwoFactorSecret, totpCodeSchema } from "@/lib/twoFactor";
import User from "@/models/User";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();
    const user = await User.findById(session.userId).select("twoFactorEnabled twoFactorPending").lean();
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
    return NextResponse.json({ enabled: Boolean(user.twoFactorEnabled), pending: Boolean(user.twoFactorPending) });
  } catch (err) { return toAuthErrorResponse(err); }
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }),
  z.object({ action: z.literal("verify-enable"), code: totpCodeSchema }),
  z.object({ action: z.literal("disable"), code: totpCodeSchema }),
]);

export async function POST(req: NextRequest) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;
  try {
    const session = await requireSession();
    let raw: unknown;
    try { raw = await readJsonBody(req, JSON_BODY_LIMIT); }
    catch (err) { return toHttpErrorResponse(err); }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: "Invalid request body", details: parsed.error.issues.map(i => i.message) }, { status: 400 });
    await connectDB();
    const body = parsed.data;
    const user = await User.findById(session.userId).select("+twoFactorSecret +lastTotpUsed +lastTotpStep").lean();
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    if (body.action === "enroll") {
      if (user.twoFactorEnabled) return NextResponse.json({ error: "2FA is already enabled" }, { status: 409 });
      const secret = authenticator.generateSecret();
      // Enrollment must not race with confirmation and replace an enabled secret.
      const written = await User.updateOne(
        { _id: user._id, twoFactorEnabled: { $ne: true }, twoFactorSecret: user.twoFactorSecret ?? null },
        {
          $set: { twoFactorSecret: encryptTwoFactorSecret(secret), twoFactorPending: true, twoFactorEnabled: false },
          $unset: { lastTotpUsed: "", lastTotpStep: "" },
        }
      );
      if (written.modifiedCount !== 1) return NextResponse.json({ error: "2FA state changed. Refresh and try again." }, { status: 409 });
      await logAudit(session.userId, "two_factor_enrolled", { email: session.email });
      return NextResponse.json({ pending: true, secret, otpauthUri: buildOtpauthUri(secret, session.email || user.email) });
    }

    const limit = twoFactorVerifyRateLimit(session.userId);
    if (limit.limited) return NextResponse.json({ error: "Too many 2FA attempts — try again in a minute" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
    if (body.action === "verify-enable" && (user.twoFactorEnabled || !user.twoFactorPending)) {
      return NextResponse.json({ error: "No pending 2FA enrollment — refresh Settings" }, { status: 409 });
    }
    if (body.action === "disable" && !user.twoFactorEnabled) return NextResponse.json({ error: "2FA is not enabled" }, { status: 409 });
    let consumed: boolean;
    try { consumed = await consumeTotpCode(user, body.code, body.action === "verify-enable" ? "enable" : "disable"); }
    catch (err) {
      console.error("[two-factor] lifecycle write failed:", err);
      return NextResponse.json({ error: "2FA verification is temporarily unavailable" }, { status: 503 });
    }
    if (!consumed) {
      await logAudit(session.userId, "two_factor_verify_failed", { step: body.action });
      return NextResponse.json({ error: "Invalid or already used 2FA code. Wait for the next code." }, { status: 400 });
    }
    const enabled = body.action === "verify-enable";
    await logAudit(session.userId, enabled ? "two_factor_enabled" : "two_factor_disabled", { email: session.email });
    return NextResponse.json({ enabled });
  } catch (err) { return toAuthErrorResponse(err); }
}
