import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { parseBearerApiKey, verifyApiKeySecret } from "@/lib/apiKeys";
import ApiKey, { type ApiKeyScope } from "@/models/ApiKey";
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
  /** Promo signups: AI Copilot stays off while they are on the promo trial. */
  promoNoAi: boolean;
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
    promoNoAi: session.user.promoNoAi === true,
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
 * Owner-only gate (Slice E). Org-level security settings that could lock
 * the whole organization out (IP allowlist) are restricted to the owner —
 * a hijacked admin session must not be able to.
 */
export function requireOwner(session: SessionUser): void {
  if (session.role !== "owner") {
    throw new AuthApiError(
      "Only the organization owner can change this setting.",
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

/**
 * Authenticate a request by cookie session OR by scoped API key
 * (Slice D). Cookie flows are unchanged: a valid session always wins and
 * skips any key work. Without a session, a well-formed Bearer key is
 * resolved to its org/user; the resulting identity is read-only
 * (`viewer`), so fail-closed rules (requireWriteAccess) keep applying.
 *
 * Throws AuthApiError: 401 for missing/invalid/revoked/expired keys,
 * 403 for a valid key whose scopes do not include `scope`.
 */
export async function requireSessionOrApiKey(
  req: Request,
  scope: ApiKeyScope
): Promise<SessionUser> {
  const session = await getServerSession(authOptions);
  if (session?.user?.userId && session.user.organizationId) {
    return {
      userId: session.user.userId,
      organizationId: session.user.organizationId,
      role: session.user.role,
      email: session.user.email ?? "",
      sessionId: session.user.sessionId ?? "",
      promoNoAi: session.user.promoNoAi === true,
    };
  }

  const parsed = parseBearerApiKey(req.headers.get("authorization"));
  if (!parsed) {
    throw new AuthApiError("Authentication required", 401);
  }

  await connectDB();

  const key = await ApiKey.findOne({ keyId: parsed.keyId })
    .select("+keyHash")
    .lean();
  if (
    !key ||
    !key.keyHash ||
    !verifyApiKeySecret(parsed.secret, key.keyHash)
  ) {
    throw new AuthApiError("Invalid API key", 401);
  }
  if (key.revokedAt) {
    throw new AuthApiError("API key has been revoked", 401);
  }
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) {
    throw new AuthApiError("API key has expired", 401);
  }
  if (!Array.isArray(key.scopes) || !key.scopes.includes(scope)) {
    throw new AuthApiError(
      `This API key lacks the "${scope}" scope`,
      403
    );
  }

  // Fire-and-forget last-used touch — must never fail the request.
  void ApiKey.updateOne({ _id: key._id }, { $set: { lastUsedAt: new Date() } });

  return {
    userId: String(key.userId),
    organizationId: String(key.organizationId),
    role: "viewer",
    email: "",
    sessionId: "",
    promoNoAi: false,
  };
}
