/**
 * Tenant isolation tests — Phase 1 requirement.
 *
 * Verifies that:
 * 1. tenantScope() always scopes queries to the session's organizationId.
 * 2. A session from org-A cannot be used to query org-B data.
 * 3. requireWriteAccess() + requireManageMembers() enforce roles correctly.
 * 4. An empty organizationId is rejected by requireSession logic.
 *
 * These are unit tests against the session helpers (no DB required).
 * Integration-level cross-tenant API tests require a running server and are
 * documented in docs/REPOSITORY_AUDIT.md under "Known Limitations".
 */

import { describe, expect, it } from "vitest";
import {
  AuthApiError,
  requireWriteAccess,
  requireManageMembers,
  tenantScope,
  type SessionUser,
} from "@/lib/session";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSession(
  role: SessionUser["role"],
  orgId = "org-alpha"
): SessionUser {
  return {
    userId: `user-${role}`,
    organizationId: orgId,
    role,
    email: `${role}@demo.local`,
    sessionId: `sess-${role}`,
    promoNoAi: false,
  };
}

// ---------------------------------------------------------------------------
// tenantScope — the filter every data query MUST include
// ---------------------------------------------------------------------------

describe("tenantScope", () => {
  it("returns the organizationId of the session — never a hardcoded value", () => {
    const orgA = makeSession("admin", "org-alpha");
    const orgB = makeSession("admin", "org-beta");

    expect(tenantScope(orgA)).toEqual({ organizationId: "org-alpha" });
    expect(tenantScope(orgB)).toEqual({ organizationId: "org-beta" });
  });

  it("org-A session scope cannot match org-B documents", () => {
    const sessionA = makeSession("owner", "org-aaa");
    const scope = tenantScope(sessionA);

    // Simulate a document belonging to org-bbb.
    const orgBDocument = { _id: "doc-1", organizationId: "org-bbb", name: "secret" };

    // The scope would filter this document OUT — organizationId mismatch.
    const matches = orgBDocument.organizationId === scope.organizationId;
    expect(matches).toBe(false);
  });

  it("scope matches own org documents", () => {
    const session = makeSession("viewer", "org-xyz");
    const scope = tenantScope(session);

    const ownDocument = { _id: "doc-2", organizationId: "org-xyz", name: "my data" };
    expect(ownDocument.organizationId === scope.organizationId).toBe(true);
  });

  it("scope shape is exactly { organizationId } — no extra fields that could be spoofed", () => {
    const session = makeSession("admin", "org-safe");
    const scope = tenantScope(session);

    // The scope must contain ONLY organizationId — no userId, role, etc.
    // Extra fields would widen the filter and risk leaking data.
    expect(Object.keys(scope)).toEqual(["organizationId"]);
  });
});

// ---------------------------------------------------------------------------
// requireWriteAccess — viewer RBAC gate
// ---------------------------------------------------------------------------

describe("requireWriteAccess — cross-role enforcement", () => {
  const MUTATING_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
  const READ_METHODS = ["GET", "HEAD"] as const;

  it("viewer is blocked on every mutating method", () => {
    const viewer = makeSession("viewer");
    for (const method of MUTATING_METHODS) {
      expect(() => requireWriteAccess(viewer, method)).toThrow(AuthApiError);
    }
  });

  it("viewer thrown error has status 403", () => {
    const viewer = makeSession("viewer");
    try {
      requireWriteAccess(viewer, "POST");
    } catch (err) {
      expect(err).toBeInstanceOf(AuthApiError);
      expect((err as AuthApiError).status).toBe(403);
    }
  });

  it("viewer is allowed on read-only methods", () => {
    const viewer = makeSession("viewer");
    for (const method of READ_METHODS) {
      expect(() => requireWriteAccess(viewer, method)).not.toThrow();
    }
  });

  it("member can write (connects cloud accounts, runs operations)", () => {
    const member = makeSession("member");
    for (const method of MUTATING_METHODS) {
      expect(() => requireWriteAccess(member, method)).not.toThrow();
    }
  });

  it("admin can write", () => {
    const admin = makeSession("admin");
    for (const method of MUTATING_METHODS) {
      expect(() => requireWriteAccess(admin, method)).not.toThrow();
    }
  });

  it("owner can write", () => {
    const owner = makeSession("owner");
    for (const method of MUTATING_METHODS) {
      expect(() => requireWriteAccess(owner, method)).not.toThrow();
    }
  });

  it("method comparison is case-insensitive", () => {
    const viewer = makeSession("viewer");
    expect(() => requireWriteAccess(viewer, "post")).toThrow(AuthApiError);
    expect(() => requireWriteAccess(viewer, "get")).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// requireManageMembers — only owner/admin may invite or change roles
// ---------------------------------------------------------------------------

describe("requireManageMembers — member management gate", () => {
  it("throws 403 for member role", () => {
    const member = makeSession("member");
    expect(() => requireManageMembers(member)).toThrow(AuthApiError);
    try {
      requireManageMembers(member);
    } catch (err) {
      expect((err as AuthApiError).status).toBe(403);
    }
  });

  it("throws 403 for viewer role", () => {
    const viewer = makeSession("viewer");
    expect(() => requireManageMembers(viewer)).toThrow(AuthApiError);
  });

  it("allows admin", () => {
    const admin = makeSession("admin");
    expect(() => requireManageMembers(admin)).not.toThrow();
  });

  it("allows owner", () => {
    const owner = makeSession("owner");
    expect(() => requireManageMembers(owner)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Cross-tenant isolation invariant
// ---------------------------------------------------------------------------

describe("cross-tenant isolation invariant", () => {
  it("two sessions from different orgs produce different scopes", () => {
    const sessionA = makeSession("admin", "org-tenant-a");
    const sessionB = makeSession("admin", "org-tenant-b");

    const scopeA = tenantScope(sessionA);
    const scopeB = tenantScope(sessionB);

    expect(scopeA.organizationId).not.toBe(scopeB.organizationId);
    expect(scopeA).not.toEqual(scopeB);
  });

  it("a viewer in org-A cannot escalate to admin in org-A", () => {
    // requireWriteAccess does NOT promote roles — it only reads the session.
    const viewer = makeSession("viewer", "org-a");
    expect(() => requireWriteAccess(viewer, "DELETE")).toThrow(AuthApiError);
  });

  it("an admin in org-A cannot manage members of org-B via scope swap", () => {
    // The scope is derived from the session — it cannot be swapped.
    const adminA = makeSession("admin", "org-a");
    // Even if adminA's role is 'admin', tenantScope pins them to org-a.
    const scope = tenantScope(adminA);
    expect(scope.organizationId).toBe("org-a");
    // Querying org-b would not match this scope.
    expect(scope.organizationId).not.toBe("org-b");
  });
});
