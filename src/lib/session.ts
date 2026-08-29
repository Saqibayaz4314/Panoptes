import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import type { UserRole } from "@/models/User";

export interface SessionUser {
  userId: string;
  role: UserRole;
  email: string;
}

/**
 * Typed error carrying an HTTP status so API routes can convert it into a
 * NextResponse without guessing.
 */
export class AuthApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "AuthApiError";
  }
}

/**
 * Resolve the current session for an API route. Throws AuthApiError(401)
 * when no authenticated session exists. Explicit helper — no middleware magic.
 */
export async function requireSession(): Promise<SessionUser> {
  const session = await getServerSession(authOptions);

  if (!session?.user?.userId) {
    throw new AuthApiError("Authentication required", 401);
  }

  return {
    userId: session.user.userId,
    role: session.user.role,
    email: session.user.email ?? "",
  };
}

/**
 * RBAC gate: viewers get read-only access. Throws AuthApiError(403) when a
 * viewer attempts any mutating method.
 */
export function requireWriteAccess(
  session: SessionUser,
  method: string
): void {
  const m = method.toUpperCase();
  if (session.role === "viewer" && m !== "GET" && m !== "HEAD") {
    // User-facing message: explain how to recover (ask an admin / sign in
    // as admin) instead of a bare "read-only" dead end.
    throw new AuthApiError(
      "Write access requires the admin role. Ask an organization admin to " +
        "upgrade your account, or sign in with an admin account.",
      403
    );
  }
}

/**
 * Convert an AuthApiError (or unknown error) into a NextResponse.
 */
export function toAuthErrorResponse(err: unknown): NextResponse {
  if (err instanceof AuthApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("[auth] unexpected error", err);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 }
  );
}
