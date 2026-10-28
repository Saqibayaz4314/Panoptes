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
    } & DefaultSession["user"];
  }

  interface User {
    role?: UserRole;
    organizationId?: string;
    /** Feature 8: User.sessionVersion snapshot at sign-in. */
    sessionVersion?: number;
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
  }
}
