/**
 * requireWriteAccess RBAC gate — Mongo-free, session object mocked inline.
 *
 * Viewers get read-only access (GET/HEAD); every mutating method throws a
 * 403 AuthApiError. Admins are unrestricted.
 */

import { describe, expect, it } from "vitest";
import {
  AuthApiError,
  requireWriteAccess,
  type SessionUser,
} from "@/lib/session";

function makeSession(role: SessionUser["role"]): SessionUser {
  return {
    userId: "user-1",
    organizationId: "org-1",
    role,
    email: `${role}@demo.local`,
    sessionId: "sess-1",
    promoNoAi: false,
  };
}

function expectForbidden(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AuthApiError);
    expect((err as AuthApiError).status).toBe(403);
    // The 403 message is user-facing and must explain how to recover.
    expect((err as AuthApiError).message).toBe(
      "Write access requires a member, admin, or owner role. Ask an organization admin to upgrade your account."
    );
    return;
  }
  throw new Error("expected requireWriteAccess to throw");
}

describe("requireWriteAccess", () => {
  it("blocks viewers on mutating methods (POST/PATCH/DELETE)", () => {
    const viewer = makeSession("viewer");
    expectForbidden(() => requireWriteAccess(viewer, "POST"));
    expectForbidden(() => requireWriteAccess(viewer, "PATCH"));
    expectForbidden(() => requireWriteAccess(viewer, "DELETE"));
    expectForbidden(() => requireWriteAccess(viewer, "PUT"));
  });

  it("allows viewers on read-only methods", () => {
    const viewer = makeSession("viewer");
    expect(() => requireWriteAccess(viewer, "GET")).not.toThrow();
    expect(() => requireWriteAccess(viewer, "HEAD")).not.toThrow();
    // method comparison is case-insensitive
    expect(() => requireWriteAccess(viewer, "get")).not.toThrow();
  });

  it("allows admins on any method", () => {
    const admin = makeSession("admin");
    for (const method of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
      expect(() => requireWriteAccess(admin, method)).not.toThrow();
    }
  });
});
