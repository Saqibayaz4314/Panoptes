import type { DefaultSession } from "next-auth";
import type { UserRole } from "@/lib/roles";

declare module "next-auth" {
  interface Session {
    user: {
      userId: string;
      organizationId: string;
      role: UserRole;
      /** Feature 8: the tracked session id ("" for pre-tracking JWTs). */
      sessionId?: string;
      /** Slice F: pending WebAuthn challenge surfaced during passkey login. */
      passkeyChallenge?: string;
      /** Promo signups: AI Copilot stays off while they are on the promo trial. */
      promoNoAi?: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    role?: UserRole;
    organizationId?: string;
    /** Feature 8: User.sessionVersion snapshot at sign-in. */
    sessionVersion?: number;
    /** Slice F: set by authorize() when a valid password still requires a passkey. */
    needsPasskey?: boolean;
    /** Slice F: the single-use WebAuthn challenge issued with needsPasskey. */
    passkeyChallenge?: string;
    /** Promo signups: carried so the jwt callback can snapshot it. */
    promoNoAi?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    organizationId?: string;
    role?: UserRole;
    /** Feature 8: per-sign-in session id recorded in the UserSession row. */
    sid?: string;
    /** Feature 8: User.sessionVersion at sign-in (defensive, sid is primary). */
    sv?: number;
    /** Slice F: token carries only a pending passkey challenge, no identity. */
    needsPasskey?: boolean;
    passkeyChallenge?: string;
    /** Promo signups: snapshotted at sign-in, refreshed from the DB in the session callback. */
    promoNoAi?: boolean;
  }
}
