/**
 * Slice F auth-flow tests: the credentials provider's passkey branches
 * (one-time passkey login token; needsPasskey step-up after a valid
 * password) plus the jwt/session callback shapes those branches drive.
 *
 * The REAL passkey token hash + constant-time verify run (importActual of
 * @/lib/passkeys is not needed — this file mocks only bcryptjs, db, models
 * and the lockout/rate-limit helpers; passkey crypto is the real module).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPasskeyLoginToken } from "@/lib/passkeys";
import type { Session } from "next-auth";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  rateLimit: vi.fn(),
  clientIp: vi.fn(),
  compare: vi.fn(),
  userFindOne: vi.fn(),
  userFindOneSelect: vi.fn(),
  userUpdateOne: vi.fn(),
  userFindOneAndUpdate: vi.fn(),
  userFindById: vi.fn(),
  userFindByIdSelect: vi.fn(),
  userFindByIdLean: vi.fn(),
  passkeyCount: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindOne: vi.fn(),
  allowlist: vi.fn(),
  isAccountLocked: vi.fn(),
  applyFailedLogin: vi.fn(),
  clearedLoginState: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ connectDB: mocks.connect }));
vi.mock("@/lib/rateLimit", () => ({
  loginRateLimit: (...a: Parameters<typeof mocks.rateLimit>) => mocks.rateLimit(...a),
}));
vi.mock("@/lib/requestInfo", () => ({
  requestClientIp: (...a: Parameters<typeof mocks.clientIp>) => mocks.clientIp(...a),
  requestUserAgent: () => "test-agent",
}));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare } }));
vi.mock("@/lib/lockout", () => ({
  isAccountLocked: (...a: Parameters<typeof mocks.isAccountLocked>) =>
    mocks.isAccountLocked(...a),
  applyFailedLogin: (...a: Parameters<typeof mocks.applyFailedLogin>) =>
    mocks.applyFailedLogin(...a),
  clearedLoginState: (...a: Parameters<typeof mocks.clearedLoginState>) =>
    mocks.clearedLoginState(...a),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/security/events", () => ({
  logSecurityEvent: vi.fn(async () => undefined),
}));
vi.mock("@/lib/orgCache", () => ({ getOrgIpAllowlist: mocks.allowlist }));

const userId = "507f1f77bcf86cd799439011";
const baseUser = {
  _id: userId,
  name: "Test User",
  email: "user@example.com",
  role: "owner",
  organizationId: "org-1",
  sessionVersion: 2,
  failedLoginCount: 0,
  lockedUntil: null,
};

vi.mock("@/models/User", () => ({
  default: {
    findOne: (...a: unknown[]) => {
      mocks.userFindOne(...a);
      return { select: (...s: unknown[]) => mocks.userFindOneSelect(...s) };
    },
    updateOne: (...a: unknown[]) => mocks.userUpdateOne(...a),
    findOneAndUpdate: (...a: unknown[]) => mocks.userFindOneAndUpdate(...a),
    findById: (...a: unknown[]) => {
      mocks.userFindById(...a);
      return {
        select: (...s: unknown[]) => {
          mocks.userFindByIdSelect(...s);
          return { lean: (...l: unknown[]) => mocks.userFindByIdLean(...l) };
        },
      };
    },
  },
}));

vi.mock("@/models/PasskeyCredential", () => ({
  default: { countDocuments: (...a: unknown[]) => mocks.passkeyCount(...a) },
}));

vi.mock("@/models/UserSession", () => ({
  default: {
    create: (...a: unknown[]) => mocks.sessionCreate(...a),
    findOne: (...a: unknown[]) => mocks.sessionFindOne(...a),
  },
}));

import { authOptions } from "@/lib/auth";

// This next-auth build wraps CredentialsProvider as { ..., authorize: () =>
// null, options: <user config> } — core/lib/providers.js merges `options`
// into the provider at request time. Mirror that here so the tests exercise
// the REAL authorize, not the stub.
const rawProvider = (authOptions.providers as unknown[]).find(
  (p) => (p as { id?: string }).id === "credentials"
) as unknown as {
  authorize?: (...args: unknown[]) => unknown;
  options?: {
    authorize: (
      credentials: Record<string, string | undefined>
    ) => Promise<Record<string, unknown> | null>;
  };
};
const credentialsProvider = {
  authorize: rawProvider.options?.authorize ?? rawProvider.authorize,
} as {
  authorize: (
    credentials: Record<string, string | undefined>
  ) => Promise<Record<string, unknown> | null>;
};

async function runJwt(
  token: Record<string, unknown>,
  user?: Record<string, unknown>
) {
  const cb = authOptions.callbacks!.jwt!;
  const result = await cb({
    token,
    user,
    account: null,
    profile: undefined,
    trigger: undefined,
  } as unknown as Parameters<typeof cb>[0]);
  return result as Record<string, unknown>;
}

async function resolveSession(token: Record<string, unknown>) {
  const cb = authOptions.callbacks!.session!;
  const result = await cb({
    session: { user: { name: "Test" }, expires: "2099-01-01" },
    token,
  } as Parameters<typeof cb>[0]);
  return result as Session;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.connect.mockResolvedValue(undefined);
  mocks.rateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mocks.clientIp.mockReturnValue("203.0.113.9");
  mocks.compare.mockResolvedValue(true);
  mocks.isAccountLocked.mockReturnValue(false);
  mocks.applyFailedLogin.mockReturnValue({
    failedLoginCount: 1,
    lockedUntil: null,
    justLocked: false,
  });
  mocks.clearedLoginState.mockReturnValue({ failedLoginCount: 0, lockedUntil: null });
  mocks.passkeyCount.mockResolvedValue(0);
  mocks.userUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mocks.userFindOneAndUpdate.mockResolvedValue({ _id: userId });
  mocks.allowlist.mockResolvedValue([]);
  mocks.userFindByIdLean.mockResolvedValue({
    role: "owner",
    organizationId: "org-1",
    sessionVersion: 2,
  });
  mocks.sessionFindOne.mockReturnValue({
    lean: async () => ({ sessionVersion: 2, revokedAt: null, lastSeenAt: new Date() }),
  });
});

describe("authorize — passkey login token branch", () => {
  it("accepts a valid one-time token and consumes it atomically", async () => {
    const token = "fresh-login-token";
    mocks.userFindOneSelect.mockResolvedValue({
      ...baseUser,
      passwordHash: "irrelevant",
      passkeyLoginTokenHash: hashPasskeyLoginToken(token),
      passkeyLoginTokenExpiresAt: new Date(Date.now() + 30_000),
    });

    const result = await credentialsProvider.authorize({
      email: "USER@Example.com",
      passkeyLoginToken: token,
    });
    expect(result).toEqual({
      id: userId,
      name: "Test User",
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      sessionVersion: 2,
      promoNoAi: false,
    });

    expect(mocks.userFindOne).toHaveBeenCalledWith({ email: "user@example.com" });
    expect(mocks.userFindOneSelect).toHaveBeenCalledWith(
      "+passkeyLoginTokenHash +passkeyLoginTokenExpiresAt"
    );
    // Atomic single-use consume: the filter pins the stored hash so only one
    // concurrent request can win.
    expect(mocks.userFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: userId, passkeyLoginTokenHash: hashPasskeyLoginToken(token) },
      {
        $unset: { passkeyLoginTokenHash: "", passkeyLoginTokenExpiresAt: "" },
      }
    );
    // bcrypt is never consulted on the passkey path.
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("rejects a wrong token without consuming anything", async () => {
    mocks.userFindOneSelect.mockResolvedValue({
      ...baseUser,
      passkeyLoginTokenHash: hashPasskeyLoginToken("real-token"),
      passkeyLoginTokenExpiresAt: new Date(Date.now() + 30_000),
    });

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      passkeyLoginToken: "wrong-token",
    });
    expect(result).toBeNull();
    expect(mocks.userFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects an expired token", async () => {
    mocks.userFindOneSelect.mockResolvedValue({
      ...baseUser,
      passkeyLoginTokenHash: hashPasskeyLoginToken("stale-token"),
      passkeyLoginTokenExpiresAt: new Date(Date.now() - 1000),
    });

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      passkeyLoginToken: "stale-token",
    });
    expect(result).toBeNull();
  });

  it("rejects when a concurrent request already consumed the token", async () => {
    mocks.userFindOneSelect.mockResolvedValue({
      ...baseUser,
      passkeyLoginTokenHash: hashPasskeyLoginToken("raced-token"),
      passkeyLoginTokenExpiresAt: new Date(Date.now() + 30_000),
    });
    mocks.userFindOneAndUpdate.mockResolvedValue(null);

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      passkeyLoginToken: "raced-token",
    });
    expect(result).toBeNull();
  });

  it("rejects when neither password nor passkey token is provided", async () => {
    const result = await credentialsProvider.authorize({ email: "user@example.com" });
    expect(result).toBeNull();
    expect(mocks.userFindOne).not.toHaveBeenCalled();
  });
});

describe("authorize — needsPasskey step-up after a valid password", () => {
  it("issues a single-use challenge instead of completing sign-in", async () => {
    mocks.userFindOneSelect.mockResolvedValue({ ...baseUser, passwordHash: "hash" });
    mocks.passkeyCount.mockResolvedValue(1);

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      password: "correct-password",
    });
    expect(result).toMatchObject({
      id: userId,
      email: "user@example.com",
      needsPasskey: true,
    });
    expect(result?.passkeyChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const update = mocks.userUpdateOne.mock.calls[0];
    expect(update[0]).toEqual({ _id: userId });
    expect(update[1].$set.passkeyChallenge).toBe(result?.passkeyChallenge);
    expect(update[1].$set.passkeyChallengeExpiresAt.getTime()).toBeGreaterThan(
      Date.now() + 4 * 60_000
    );
    expect(mocks.passkeyCount).toHaveBeenCalledWith({ userId });
  });

  it("completes password-only sign-in when no passkeys are enrolled", async () => {
    mocks.userFindOneSelect.mockResolvedValue({ ...baseUser, passwordHash: "hash" });
    mocks.passkeyCount.mockResolvedValue(0);

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      password: "correct-password",
    });
    expect(result).toEqual({
      id: userId,
      name: "Test User",
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      sessionVersion: 2,
      promoNoAi: false,
    });
    expect(result?.needsPasskey).toBeUndefined();
  });

  it("fails closed when passkey state cannot be determined", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.userFindOneSelect.mockResolvedValue({ ...baseUser, passwordHash: "hash" });
    mocks.passkeyCount.mockRejectedValue(new Error("db down"));

    const result = await credentialsProvider.authorize({
      email: "user@example.com",
      password: "correct-password",
    });
    expect(result).toBeNull();
    logger.mockRestore();
  });
});

describe("jwt callback — needsPasskey tokens", () => {
  it("carries only the challenge — no identity, no session row", async () => {
    const token = await runJwt({}, {
      id: userId,
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      needsPasskey: true,
      passkeyChallenge: "challenge-abc",
    });
    expect(token).toMatchObject({
      needsPasskey: true,
      passkeyChallenge: "challenge-abc",
      email: "user@example.com",
    });
    expect(token.userId).toBeUndefined();
    expect(token.sid).toBeUndefined();
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });

  it("still mints a tracked session for normal sign-ins", async () => {
    const token = await runJwt({}, {
      id: userId,
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      sessionVersion: 2,
    });
    expect(token.userId).toBe(userId);
    expect(token.sid).toBeTruthy();
    expect(mocks.sessionCreate).toHaveBeenCalled();
  });
});

describe("jwt callback — promo AI flag", () => {
  it("snapshots promoNoAi:true into the token", async () => {
    const token = await runJwt({}, {
      id: userId,
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      sessionVersion: 2,
      promoNoAi: true,
    });
    expect(token.promoNoAi).toBe(true);
  });

  it("defaults promoNoAi to false for normal sign-ins", async () => {
    const token = await runJwt({}, {
      id: userId,
      email: "user@example.com",
      role: "owner",
      organizationId: "org-1",
      sessionVersion: 2,
    });
    expect(token.promoNoAi).toBe(false);
  });
});

describe("session callback — needsPasskey tokens", () => {
  it("denies identity but surfaces the pending challenge", async () => {
    const session = await resolveSession({
      needsPasskey: true,
      passkeyChallenge: "challenge-abc",
    });
    expect(session.user).toMatchObject({
      userId: "",
      organizationId: "",
      role: "viewer",
      passkeyChallenge: "challenge-abc",
    });
    // No DB reads — the challenge token never touches the session store.
    expect(mocks.userFindById).not.toHaveBeenCalled();
    expect(mocks.sessionFindOne).not.toHaveBeenCalled();
  });

  it("does not leak passkeyChallenge on normal sessions", async () => {
    const session = await resolveSession({
      userId,
      role: "owner",
      organizationId: "org-1",
      sid: "sid-1",
      sv: 2,
    });
    expect(session.user?.userId).toBe(userId);
    expect(session.user?.passkeyChallenge).toBeUndefined();
  });
});
