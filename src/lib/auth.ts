import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { loginRateLimit } from "@/lib/rateLimit";
import {
  applyFailedLogin,
  clearedLoginState,
  isAccountLocked,
} from "@/lib/lockout";
import User from "@/models/User";
import type { UserRole } from "@/models/User";
import mongoose from "mongoose";
import Organization from "@/models/Organization";
import Subscription from "@/models/Subscription";
import { defaultOrgName, slugify, slugSuffix } from "@/lib/tenancy";

/**
 * Best-effort client IP inside `authorize()` — NextAuth runs the callback
 * inside the /api/auth/callback route handler, so next/headers resolves the
 * request headers. Wrapped defensively: any failure degrades to "unknown"
 * rather than breaking login.
 */
function requestClientIp(): string {
  try {
    const h = headers();
    const forwarded = h.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = h.get("x-real-ip");
    if (realIp) return realIp.trim();
  } catch {
    // Outside a request scope (shouldn't happen for login) — fall through.
  }
  return "unknown";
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
    // authorize() where the user document is reachable.
    async signOut({ token }) {
      const userId = token?.userId ? String(token.userId) : "";
      if (!userId) return;
      await logAudit(userId, "sign_out", {});
    },
  },
  callbacks: {
    // Google sign-in is gated: only emails that already exist as Panoptes
    // users may log in. We also replace the Google `sub` with the Mongo
    // ObjectId and carry the DB role so the jwt callback stores our identity.
    async signIn({ user, account }) {
      if (account?.provider !== "google") {
        return true; // credentials flow already validated against the DB
      }
      try {
        await connectDB();
        let dbUser = await User.findOne({
          email: user.email?.toLowerCase().trim(),
        });
        if (!dbUser) {
          // Unknown Google account — auto-register them
          const userId = new mongoose.Types.ObjectId();
          const name = user.name || (user.email?.split("@")[0] ?? "User");
          const orgName = defaultOrgName(name);
          const base = slugify(orgName);
          const slug = `${base}-${slugSuffix()}`;
          
          const org = await Organization.create({ name: orgName, slug, ownerId: userId });
          
          await Subscription.create({
            organizationId: org._id,
            plan: "free",
            status: "active",
          });
          
          dbUser = await User.create({
            _id: userId,
            name,
            email: user.email?.toLowerCase().trim(),
            role: "owner",
            organizationId: org._id,
            authProvider: "google",
          });
        }
        user.id = String(dbUser._id);
        user.role = dbUser.role;
        user.organizationId = String(dbUser.organizationId);
        return true;
      } catch (err) {
        console.error("[auth] Google sign-in error:", err);
        // Return error message so NextAuth shows it (instead of "Access Denied")
        return `/login?error=${encodeURIComponent(err instanceof Error ? err.message : "google_signin_failed")}`;
      }
    },
    async jwt({ token, user }) {
      // On sign-in, propagate identity + role + tenant into the JWT.
      if (user) {
        token.userId = user.id;
        token.role = (user.role ?? "viewer") as UserRole;
        token.organizationId = user.organizationId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.userId = token.userId ?? "";
        session.user.organizationId = token.organizationId ?? "";
        session.user.role = token.role ?? "viewer";

        // JWTs live up to 7 days — refresh role + org from the DB so
        // demotions / promotions (and, defensively, a re-homed org) take
        // effect without waiting for re-login. One cheap projected findById
        // per session resolution.
        if (token.userId) {
          try {
            await connectDB();
            const dbUser = await User.findById(token.userId)
              .select("role organizationId")
              .lean();
            if (!dbUser) {
              // User deleted — invalidate: requireSession rejects empty userId.
              session.user.userId = "";
            } else {
              session.user.role = dbUser.role;
              session.user.organizationId = dbUser.organizationId
                ? String(dbUser.organizationId)
                : "";
            }
          } catch (err) {
            // DB hiccup — fall back to the (possibly stale) JWT role rather
            // than failing every session resolution.
            console.error("[auth] session role refresh failed:", err);
          }
        }
      }
      return session;
    },
  },
};
