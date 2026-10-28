import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { MEMBER_MANAGER_ROLES, type UserRole } from "@/lib/roles";
import { isPlanRequiredError } from "@/lib/billing/planError";
// Side effect: registers the Kubernetes plan guard for every API route.
import "@/lib/billing/k8sGuard";

export interface SessionUser {
  userId: string;
  /** Tenant the user belongs to — the scoping key for ALL data queries. */
  organizationId: string;
  role: UserRole;
  email: string;
  /**
   * Feature 8: id of the tracked UserSession row backing this JWT
   * ("" for pre-tracking legacy sessions).
   */
  sessionId: string;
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
 *
 * A session with no `organizationId` is rejected: this only happens for
 * accounts created before the Phase 3 multi-tenancy migration. Running
 * scripts/migrate-add-organizations.ts backfills them.
 */
export async function requireSession(): Promise<SessionUser> {
  const session = await getServerSession(authOptions);

  if (!session?.user?.userId) {
    throw new AuthApiError("Authentication required", 401);
  }

  if (!session.user.organizationId) {
    throw new AuthApiError(
      "Your account is not linked to an organization. An administrator must " +
        "run the multi-tenancy migration (migrate-add-organizations).",
      403
    );
  }

  return {
    userId: session.user.userId,
    organizationId: session.user.organizationId,
    role: session.user.role,
    email: session.user.email ?? "",
    sessionId: session.user.sessionId ?? "",
  };
}

/**
 * The tenant filter every data query MUST include. Centralised so routes
 * scope by organization consistently:
 *
 *   const scope = tenantScope(session);
 *   await CloudAccount.find(scope);
 *   await CloudAccount.findOne({ _id: id, ...scope });
 */
export function tenantScope(session: SessionUser): { organizationId: string } {
  return { organizationId: session.organizationId };
}

/**
 * RBAC gate: viewers get read-only access. Throws AuthApiError(403) when a
 * viewer attempts any mutating method. owner/admin/member may write.
 */
export function requireWriteAccess(
  session: SessionUser,
  method: string
): void {
  const m = method.toUpperCase();
  if (session.role === "viewer" && m !== "GET" && m !== "HEAD") {
    // User-facing message: explain how to recover (ask an admin) instead of
    // a bare "read-only" dead end.
    throw new AuthApiError(
      "Write access requires a member, admin, or owner role. Ask an " +
        "organization admin to upgrade your account.",
      403
    );
  }
}

/**
 * RBAC gate for member/organization management (inviting users, changing
 * roles, revoking invites). Only owner/admin qualify. Throws 403 otherwise.
 */
export function requireManageMembers(session: SessionUser): void {
  if (!(MEMBER_MANAGER_ROLES as readonly string[]).includes(session.role)) {
    throw new AuthApiError(
      "Only an organization owner or admin can manage members.",
      403
    );
  }
}

/**
 * RBAC gate for billing (checkout, customer portal, invoices). Only the
 * organization owner qualifies — see roles.ts ("Full control including billing").
 */
export function requireBillingManager(session: SessionUser): void {
  if (session.role !== "owner") {
    throw new AuthApiError(
      "Only the organization owner can manage billing.",
      403
    );
  }
}

/**
 * Convert an AuthApiError (or unknown error) into a NextResponse.
 */
export function toAuthErrorResponse(err: unknown): NextResponse {
  if (isPlanRequiredError(err)) {
    return NextResponse.json(err.payload, { status: 402 });
  }
  if (err instanceof AuthApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("[auth] unexpected error", err);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 }
  );
}
