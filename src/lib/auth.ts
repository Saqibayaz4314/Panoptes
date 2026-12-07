import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { logSecurityEvent } from "@/lib/security/events";
import { loginRateLimit } from "@/lib/rateLimit";
import { clientIpFromHeaders } from "@/lib/http";
import {
  applyFailedLogin,
  clearedLoginState,
  isAccountLocked,
} from "@/lib/lockout";
import {
  generatePasskeyChallenge,
  PASSKEY_LOGIN_CHALLENGE_TTL_MS,
  verifyPasskeyLoginToken,
} from "@/lib/passkeys";
import { requestUserAgent } from "@/lib/requestInfo";
import { ipInAllowlist } from "@/lib/security/ipAllowlist";
import { getOrgIpAllowlist } from "@/lib/orgCache";
import User from "@/models/User";
import type { UserRole } from "@/models/User";
import PasskeyCredential from "@/models/PasskeyCredential";
import UserSession from "@/models/UserSession";
import {
  SESSION_TOUCH_INTERVAL_MS,
  isSessionRowValid,
  revokeSessionBySid,
  touchSessionRow,
} from "@/lib/sessionStore";
import mongoose from "mongoose";
import Organization from "@/models/Organization";
import OrgMembership from "@/models/OrgMembership";
import { startTrial } from "@/lib/billing/subscriptionService";
import { redact } from "@/lib/redact";
import { defaultOrgName, slugify, slugSuffix } from "@/lib/tenancy";

/**
 * Best-effort client IP inside `authorize()` — NextAuth runs the callback
 * inside the /api/auth/callback route handler, so next/headers resolves the
 * request headers. Wrapped defensively: any failure degrades to "unknown"
 * rather than breaking login. Trusts proxy headers only when
 * TRUST_PROXY_HEADERS=true (see clientIpFromHeaders).
 */
function requestClientIp(): string {
  try {
    return clientIpFromHeaders(headers());
  } catch {
    // Outside a request scope (shouldn't happen for login) — fall through.
  }
  return "unknown";
}

/* ---------------------------------------------------------------------------
 * Org IP allowlist (Slice E) — enforcement lives in the session callback:
 * a non-empty allowlist that does not include the request IP fails closed.
 * The org_ip_denied event is debounced in-memory (per user+IP, 5 minutes)
 * so a denied polling client cannot flood the event log.
 * ------------------------------------------------------------------------- */

const IP_DENIED_LOG_WINDOW_MS = 5 * 60_000;
const IP_DENIED_LOG_MAX_ENTRIES = 1000;
const ipDeniedLogAt = new Map<string, number>();

function shouldLogIpDenied(key: string): boolean {
  const now = Date.now();
  const last = ipDeniedLogAt.get(key);
  if (last !== undefined && now - last < IP_DENIED_LOG_WINDOW_MS) return false;
  if (ipDeniedLogAt.size >= IP_DENIED_LOG_MAX_ENTRIES) {
    for (const [k, t] of ipDeniedLogAt) {
      if (now - t > IP_DENIED_LOG_WINDOW_MS) ipDeniedLogAt.delete(k);
    }
  }
  ipDeniedLogAt.set(key, now);
  return true;
}

const providers: NextAuthOptions["providers"] = [
  CredentialsProvider({
    name: "Credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
      passkeyLoginToken: { label: "Passkey Login Token", type: "text" },
    },
    async authorize(credentials) {
      const hasPassword =
        typeof credentials?.password === "string" &&
        credentials.password.length > 0;
      const hasPasskeyToken =
        typeof credentials?.passkeyLoginToken === "string" &&
        credentials.passkeyLoginToken.length > 0;
      if (!credentials?.email || (!hasPassword && !hasPasskeyToken)) {
        return null;
      }

      const normalizedEmail = credentials.email.toLowerCase().trim();
      const password = hasPassword ? (credentials.password as string) : "";
      const passkeyLoginToken = hasPasskeyToken
        ? (credentials.passkeyLoginToken as string)
        : "";

      await connectDB();

      // Per-email+IP throttle (5/10min) BEFORE any DB work — blunts
      // credential-stuffing across many accounts from one source.
      const limit = loginRateLimit(normalizedEmail, requestClientIp());
      if (limit.limited) {
        // Generic rejection — indistinguishable from a wrong password.
        return null;
      }

      const user = await User.findOne({
        email: normalizedEmail,
      }).select(
        hasPasskeyToken
          ? "+passkeyLoginTokenHash +passkeyLoginTokenExpiresAt"
          : "+passwordHash"
      );

      if (!user) {
        return null;
      }

      // Slice F: second-step passkey login. The client already proved the
      // WebAuthn assertion to /api/auth/passkeys/auth/verify and holds a
      // single-use token; we compare its sha256 in constant time and consume
      // it atomically (findOneAndUpdate on the stored hash — only one
      // concurrent request wins). Deliberately NOT gated by the password
      // lockout: a valid authenticator is the stronger factor and the
      // lockout must not become a DoS lever against a passkey holder.
      if (hasPasskeyToken) {
        const tokenHash = user.passkeyLoginTokenHash;
        const expiresAt = user.passkeyLoginTokenExpiresAt;
        if (
          !tokenHash ||
          !expiresAt ||
          new Date(expiresAt).getTime() <= Date.now() ||
          !verifyPasskeyLoginToken(passkeyLoginToken, tokenHash)
        ) {
          return null;
        }
        const consumed = await User.findOneAndUpdate(
          { _id: user._id, passkeyLoginTokenHash: tokenHash },
          {
            $unset: {
              passkeyLoginTokenHash: "",
              passkeyLoginTokenExpiresAt: "",
            },
          }
        );
        if (!consumed) return null; // concurrent replay lost the race
        if ((user.failedLoginCount ?? 0) > 0 || user.lockedUntil) {
          try {
            await User.updateOne(
              { _id: user._id },
              { $set: clearedLoginState() }
            );
          } catch (err) {
            console.error("[auth] failed to reset login failure state:", err);
          }
        }
        return {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
          organizationId: String(user.organizationId),
          // Feature 8: the jwt callback snapshots this into the new session row.
          sessionVersion: user.sessionVersion ?? 0,
          promoNoAi: user.promoNoAi === true,
        };
      }

      // Google OAuth users have no passwordHash — reject credentials login.
      if (!user.passwordHash) {
        return null;
      }

      // Temporary lockout in effect — reject without even comparing the
      // password (generic error: never reveal WHICH condition failed).
      if (isAccountLocked(user.lockedUntil)) {
        return null;
      }

      const passwordValid = await bcrypt.compare(password, user.passwordHash);

      if (!passwordValid) {
        const outcome = applyFailedLogin(user.failedLoginCount ?? 0);
        try {
          await User.updateOne(
            { _id: user._id },
            {
              $set: {
                failedLoginCount: outcome.failedLoginCount,
                lockedUntil: outcome.lockedUntil,
              },
            }
          );
          await logAudit(String(user._id), outcome.justLocked ? "account_locked" : "login_failed", {
            email: user.email,
            failedLoginCount: outcome.failedLoginCount,
          });
          // Security event log (Slice B) — same info, org-scoped stream.
          if (user.organizationId) {
            await logSecurityEvent(
              String(user.organizationId),
              {
                type: outcome.justLocked ? "account_locked" : "login_failure",
                sourceIp: requestClientIp(),
                userAgent: requestUserAgent(),
                details: {
                  email: user.email,
                  failedLoginCount: outcome.failedLoginCount,
                },
              },
              String(user._id)
            );
          }
        } catch (err) {
          // Failing to persist lockout state must not block the (already
          // denied) login path; the next attempt re-evaluates.
          console.error("[auth] failed to record login failure:", err);
        }
        return null;
      }

      // Successful login — clear any accumulated failure state.
      if ((user.failedLoginCount ?? 0) > 0 || user.lockedUntil) {
        try {
          await User.updateOne(
            { _id: user._id },
            { $set: clearedLoginState() }
          );
        } catch (err) {
          console.error("[auth] failed to reset login failure state:", err);
        }
      }

      // Slice F: enrolled passkeys demote the password to a first factor.
      // Issue a single-use WebAuthn challenge on the User doc and return
      // needsPasskey — the jwt callback creates NO session for it; the login
      // page completes the assertion, then signs in with the one-time token.
      try {
        const passkeyCount = await PasskeyCredential.countDocuments({
          userId: user._id,
        });
        if (passkeyCount > 0) {
          const challenge = generatePasskeyChallenge();
          await User.updateOne(
            { _id: user._id },
            {
              $set: {
                passkeyChallenge: challenge,
                passkeyChallengeExpiresAt: new Date(
                  Date.now() + PASSKEY_LOGIN_CHALLENGE_TTL_MS
                ),
              },
            }
          );
          return {
            id: String(user._id),
            name: user.name,
            email: user.email,
            role: user.role,
            organizationId: String(user.organizationId),
            sessionVersion: user.sessionVersion ?? 0,
            needsPasskey: true,
            passkeyChallenge: challenge,
            promoNoAi: user.promoNoAi === true,
          };
        }
      } catch (err) {
        // Fail closed: an account that MIGHT require a passkey must not
        // complete on password alone when its passkey state is unreadable.
        console.error("[auth] passkey check failed:", err);
        return null;
      }

      return {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: String(user.organizationId),
        // Feature 8: the jwt callback snapshots this into the new session row.
        sessionVersion: user.sessionVersion ?? 0,
        promoNoAi: user.promoNoAi === true,
      };
    },
  }),
];

// Optional Google OAuth — only registered when credentials are configured.
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  );
}

// Cookie hardening: the JWT session token is httpOnly (no JS access),
// sameSite=lax (CSRF-safe default), and scoped to the whole app.
//
// Secure handling is derived from the NEXTAUTH_URL SCHEME (not NODE_ENV):
// the `Secure` attribute and the `__Secure-` name prefix must always agree
// — a Secure-only cookie on a plain-http origin is rejected by browsers and
// breaks login. https deployments get both (matching the browser's
// cookie-prefix rules); http deployments get neither (matches next-auth's
// Phase 1 auto-behavior). NOTE: prod deployments should still prefer an
// https:// NEXTAUTH_URL (README → Deployment).
const useSecureCookies = (process.env.NEXTAUTH_URL ?? "").startsWith(
  "https://"
);

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days
  },
  // Cookie hardening: the JWT session token is httpOnly (no JS access),
  // sameSite=lax (CSRF-safe default), and Secure iff NEXTAUTH_URL is
  // https (see useSecureCookies above — the name prefix and the Secure
  // flag are ALWAYS derived from the same scheme check).
  cookies: {
    sessionToken: {
      name: `${useSecureCookies ? "__Secure-" : ""}next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: useSecureCookies,
        path: "/",
      },
    },
  },
  pages: {
    signIn: "/login",
  },
  providers,
  events: {
    // Audit-log session end. login_failed/account_locked are recorded in
    // authorize() where the user document is reachable. Feature 8 also
    // revokes the UserSession row so the active-session list stays accurate.
    async signOut({ token }) {
      const userId = token?.userId ? String(token.userId) : "";
      if (!userId) return;
      await logAudit(userId, "sign_out", {});
      if (token?.sid) {
        await revokeSessionBySid(String(token.sid));
      }
    },
  },
  callbacks: {
    // Google supports self-signup, like credentials registration. New
    // organizations receive the same trial; existing users keep their plan.
    // Replace the provider identity with our Mongo ID and current DB role.
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") {
        return true; // credentials flow already validated against the DB
      }
      const email = user.email?.toLowerCase().trim();
      const googleProfile = profile as { email_verified?: boolean; email?: string } | undefined;
      if (!email || !googleProfile?.email_verified || googleProfile.email?.toLowerCase().trim() !== email) {
        return false;
      }
      try {
        await connectDB();
        let dbUser = await User.findOne({ email });
        if (!dbUser) {
          // Unknown Google account — auto-register them
          const userId = new mongoose.Types.ObjectId();
          const name = user.name || (user.email?.split("@")[0] ?? "User");
          const orgName = defaultOrgName(name);
          const base = slugify(orgName);
          const slug = `${base}-${slugSuffix()}`;
          
          const org = await Organization.create({ name: orgName, slug, ownerId: userId });
          
          dbUser = await User.create({
            _id: userId,
            name,
            email,
            role: "owner",
            organizationId: org._id,
            authProvider: "google",
          });

          // Membership row for the auto-created org (Feature 8 multi-org).
          await OrgMembership.create({
            userId,
            organizationId: org._id,
            role: "owner",
          });
          // Same failure policy as /api/auth/register: signup remains usable
          // on Free if trial provisioning is temporarily unavailable.
          try {
            await startTrial(String(org._id));
          } catch (trialErr) {
            console.error("[auth] could not start Google signup trial (ignored):", redact(trialErr));
          }
        }
        user.id = String(dbUser._id);
        user.role = dbUser.role;
        user.organizationId = String(dbUser.organizationId);
        // Feature 8: the jwt callback snapshots this into the new session row.
        user.sessionVersion = dbUser.sessionVersion ?? 0;
        user.promoNoAi = dbUser.promoNoAi === true;
        return true;
      } catch (err) {
        console.error("[auth] Google sign-in error:", redact(err));
        // Never put raw database/provider errors into a public redirect URL.
        return "/login?error=google_signin_failed";
      }
    },
    async jwt({ token, user }) {
      // On sign-in, propagate identity + role + tenant into the JWT.
      if (user) {
        // Slice F: a needsPasskey sign-in is only a challenge carrier — the
        // JWT holds NO identity and no UserSession row is minted. The
        // session callback denies it but surfaces the challenge.
        if (user.needsPasskey) {
          token.needsPasskey = true;
          token.passkeyChallenge = user.passkeyChallenge ?? "";
          token.email = user.email ?? undefined;
          return token;
        }
        token.userId = user.id;
        token.role = (user.role ?? "viewer") as UserRole;
        token.organizationId = user.organizationId;
        token.promoNoAi = user.promoNoAi === true;

        // Feature 8: mint a tracked session. Every sign-in gets a fresh
        // sessionId recorded in the JWT AND a UserSession row; the session
        // callback validates each request against that row, so revocation
        // and "sign out everywhere" take effect immediately.
        const sid = randomUUID();
        const sv = user.sessionVersion ?? 0;
        token.sid = sid;
        token.sv = sv;
        try {
          await connectDB();
          await UserSession.create({
            userId: token.userId,
            sessionId: sid,
            sessionVersion: sv,
            userAgent: requestUserAgent(),
            ip: requestClientIp(),
          });
        } catch (err) {
          // Keep sid: a missing row makes this token invalid (fail closed).
          console.error("[auth] failed to record UserSession row:", err);
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        // Slice F: needsPasskey tokens are denied as sessions (empty userId
        // makes requireSession 401) but the pending WebAuthn challenge is
        // surfaced so the login page can complete the assertion flow.
        if (token.needsPasskey) {
          session.user.userId = "";
          session.user.organizationId = "";
          session.user.role = "viewer";
          session.user.passkeyChallenge = token.passkeyChallenge ?? "";
          return session;
        }
        session.user.userId = token.userId ?? "";
        session.user.organizationId = token.organizationId ?? "";
        session.user.role = token.role ?? "viewer";
        session.user.sessionId = token.sid ?? "";

        // JWTs live up to 7 days — refresh role + org from the DB so
        // demotions / promotions (and, defensively, a re-homed org) take
        // effect without waiting for re-login. One cheap projected findById
        // per session resolution. Feature 8 adds the UserSession row check:
        // a revoked row or a stale sessionVersion (after "sign out
        // everywhere") invalidates the session immediately.
        // Allowlist for the JWT's org is fetched alongside the user/session
        // row lookups (same Promise.all → one round-trip wait instead of a
        // serial one). It is only reused below when the DB-refreshed org
        // still matches the token org; otherwise it is re-fetched.
        let tokenOrgAllowlist: string[] | null = null;
        if (token.userId) {
          try {
            await connectDB();
            const [dbUser, sessionRow, allowlistResult] = await Promise.all([
              User.findById(token.userId)
                .select("role organizationId sessionVersion promoNoAi")
                .lean(),
              token.sid
                ? UserSession.findOne({ sessionId: token.sid, userId: token.userId }).lean()
                : Promise.resolve(null),
              token.organizationId
                ? getOrgIpAllowlist(String(token.organizationId))
                : Promise.resolve<string[] | null>(null),
            ]);
            tokenOrgAllowlist = allowlistResult;
            if (!dbUser) {
              // User deleted — invalidate: requireSession rejects empty userId.
              session.user.userId = "";
            } else {
              const userVersion = dbUser.sessionVersion ?? 0;
              session.user.promoNoAi = dbUser.promoNoAi === true;

              if (token.sid) {
                // Tracked session — the row is the source of truth.
                if (!isSessionRowValid(sessionRow, userVersion)) {
                  // Revoked, gone, or killed by "sign out everywhere".
                  session.user.userId = "";
                } else {
                  session.user.role = dbUser.role;
                  session.user.organizationId = dbUser.organizationId
                    ? String(dbUser.organizationId)
                    : "";
                  // Debounced activity touch (no write when seen recently).
                  const lastSeenAt = sessionRow?.lastSeenAt;
                  if (
                    lastSeenAt &&
                    Date.now() - new Date(lastSeenAt).getTime() >
                      SESSION_TOUCH_INTERVAL_MS
                  ) {
                    void touchSessionRow(token.sid);
                  }
                }
              } else if (
                (typeof token.sv === "number" ? token.sv : 0) !== userVersion
              ) {
                // Defensive: version-only token that no longer matches.
                session.user.userId = "";
              } else {
                // Password rotation and sign-out-everywhere revoke legacy
                // JWTs too: absent sv means original version zero.
                session.user.role = dbUser.role;
                session.user.organizationId = dbUser.organizationId
                  ? String(dbUser.organizationId)
                  : "";
              }
            }
          } catch (err) {
            // Never authorize a stale role or revoked token during DB failure.
            session.user.userId = "";
            session.user.organizationId = "";
            session.user.role = "viewer";
            console.error("[auth] session role refresh failed:", err);
          }
        }

        // Slice E: org IP allowlist — fail closed. Runs only when the
        // session otherwise resolved; a non-empty allowlist that does not
        // include this request's IP invalidates it (requireSession 401s).
        if (session.user.userId && session.user.organizationId) {
          const userId = session.user.userId;
          const organizationId = session.user.organizationId;
          try {
            const allowlist =
              tokenOrgAllowlist !== null &&
              token.organizationId &&
              String(token.organizationId) === organizationId
                ? tokenOrgAllowlist
                : await getOrgIpAllowlist(organizationId);
            if (allowlist.length > 0) {
              const clientIp = requestClientIp();
              if (!ipInAllowlist(clientIp, allowlist)) {
                session.user.userId = "";
                session.user.organizationId = "";
                session.user.role = "viewer";
                if (shouldLogIpDenied(`${userId}:${clientIp}`)) {
                  void logSecurityEvent(
                    organizationId,
                    {
                      type: "org_ip_denied",
                      sourceIp: clientIp,
                      details: { email: session.user.email ?? "" },
                    },
                    userId
                  );
                  void logAudit(userId, "session_ip_denied", {
                    ip: clientIp,
                    organizationId,
                  });
                }
              }
            }
          } catch (err) {
            // An allowlist we cannot read must not authorize the session.
            session.user.userId = "";
            session.user.organizationId = "";
            session.user.role = "viewer";
            console.error("[auth] IP allowlist check failed:", err);
          }
        }
      }
      return session;
    },
  },
};
