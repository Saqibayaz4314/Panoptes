import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import User from "@/models/User";

/** Best-effort client IP for rate-limit keying (falls back to "local"). */
function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "local";
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password is too long"),
});

export async function POST(req: NextRequest) {
  // Registration is unauthenticated — rate-limit per IP to blunt brute
  // force / mass-signup abuse (10 attempts per minute).
  const limit = rateLimit(`register:${clientIp(req)}`, 10, 60_000);
  if (limit.limited) {
    return NextResponse.json(
      {
        error: "Too many registration attempts — try again shortly",
        retryAfterSec: limit.retryAfterSec,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const { name, email, password } = parsed.data;
  const normalizedEmail = email.toLowerCase().trim();

  try {
    await connectDB();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    // First-admin bootstrap: create everyone as viewer first, then promote
    // the user whose create landed as the very first document. The count
    // check runs AFTER the insert, so two concurrent first registrations
    // cannot BOTH see count 0 — worst case (two inserts interleaved before
    // either count runs) both count >= 2 and neither promotes, which is the
    // safe direction (manual promotion via the users API is the recovery).
    const passwordHash = await bcrypt.hash(password, 10);

    let user;
    try {
      user = await User.create({
        name,
        email: normalizedEmail,
        passwordHash,
        role: "viewer",
      });
    } catch (err) {
      // Unique index race: two concurrent registrations for the same email.
      if ((err as { code?: number }).code === 11000) {
        return NextResponse.json(
          { error: "An account with this email already exists" },
          { status: 409 }
        );
      }
      throw err;
    }

    if ((await User.countDocuments()) === 1) {
      await User.updateOne({ _id: user._id }, { $set: { role: "admin" } });
      user.role = "admin";
    }

    await logAudit(String(user._id), "user_registered", {
      email: normalizedEmail,
      role: user.role,
    });

    return NextResponse.json(
      {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[register] failed", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
