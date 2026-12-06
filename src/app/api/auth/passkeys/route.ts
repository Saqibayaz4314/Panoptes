/**
 * /api/auth/passkeys — list the signed-in user's enrolled passkeys (Slice F).
 *
 * GET — session-required. Returns credential METADATA only (id, label,
 * dates, transports, counter): the public key itself never leaves the
 * server, and credentialId is not secret — WebAuthn identifiers are
 * designed to be disclosed.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import PasskeyCredential from "@/models/PasskeyCredential";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const creds = await PasskeyCredential.find({ userId: session.userId })
      .sort({ createdAt: 1 })
      .lean();

    const res = NextResponse.json({
      passkeys: creds.map((c) => ({
        id: String(c._id),
        deviceLabel: c.deviceLabel ?? "",
        transports: c.transports ?? [],
        counter: c.counter ?? 0,
        createdAt:
          c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
      })),
    });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
