import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { loginRateLimit } from "@/lib/rateLimit";
import { clientIpFromHeaders } from "@/lib/http";
import {
  applyFailedLogin,
  clearedLoginState,
  isAccountLocked,
} from "@/lib/lockout";
import User from "@/models/User";
import type { UserRole } from "@/models/User";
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
 * rather than breaking login.
 */
function requestClientIp(): string {
  try {
    return clientIpFromHeaders(headers());
  } catch {
    // Outside a request scope (shouldn't happen for login) — fall through.
  }
  return "unknown";
}

/**
 * Best-effort User-Agent inside NextAuth callbacks (same defensive pattern
 * as requestClientIp) — recorded on UserSession rows for the active-session
 * list (Feature 8).
 */
function requestUserAgent(): string {
  try {
    return headers().get("user-agent") ?? "unknown";
  } catch {
    return "unknown";
  }
}

const providers: NextAuthOptions["providers"] = [
  CredentialsProvider({
    name: "Credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(credentials) {
      if (!credentials?.email || !credentials.password) {
        return null;
      }

      const normalizedEmail = credentials.email.toLowerCase().trim();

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
      }).select("+passwordHash");

      if (!user || !user.passwordHash) {
        return null;
      }

      // Temporary lockout in effect — reject without even comparing the
      // password (generic error: never reveal WHICH condition failed).
      if (isAccountLocked(user.lockedUntil)) {
        return null;
      }

      // Google OAuth users have no passwordHash — reject credentials login.
      if (!user.passwordHash) {
        return null;
      }

      const passwordValid = await bcrypt.compare(
        credentials.password,
        user.passwordHash
      );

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

      return {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: String(user.organizationId),
        // Feature 8: the jwt callback snapshots this into the new session row.
        sessionVersion: user.sessionVersion ?? 0,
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
        token.userId = user.id;
        token.role = (user.role ?? "viewer") as UserRole;
        token.organizationId = user.organizationId;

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
        if (token.userId) {
          try {
            await connectDB();
            const [dbUser, sessionRow] = await Promise.all([
              User.findById(token.userId)
                .select("role organizationId sessionVersion")
                .lean(),
              token.sid
                ? UserSession.findOne({ sessionId: token.sid, userId: token.userId }).lean()
                : Promise.resolve(null),
            ]);
            if (!dbUser) {
              // User deleted — invalidate: requireSession rejects empty userId.
              session.user.userId = "";
            } else {
              const userVersion = dbUser.sessionVersion ?? 0;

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
      }
      return session;
    },
  },
};
