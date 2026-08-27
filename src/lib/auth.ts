import bcrypt from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { connectDB } from "@/lib/db";
import User from "@/models/User";
import type { UserRole } from "@/models/User";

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

      await connectDB();

      const user = await User.findOne({
        email: credentials.email.toLowerCase().trim(),
      }).select("+passwordHash");

      if (!user || !user.passwordHash) {
        return null;
      }

      const passwordValid = await bcrypt.compare(
        credentials.password,
        user.passwordHash
      );
      if (!passwordValid) {
        return null;
      }

      return {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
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

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days
  },
  pages: {
    signIn: "/login",
  },
  providers,
  callbacks: {
    // Google sign-in is gated: only emails that already exist as CloudUnify
    // users may log in. We also replace the Google `sub` with the Mongo
    // ObjectId and carry the DB role so the jwt callback stores our identity.
    async signIn({ user, account }) {
      if (account?.provider !== "google") {
        return true; // credentials flow already validated against the DB
      }
      try {
        await connectDB();
        const dbUser = await User.findOne({
          email: user.email?.toLowerCase().trim(),
        });
        if (!dbUser) {
          // Unknown Google account — deny sign-in.
          return false;
        }
        user.id = String(dbUser._id);
        user.role = dbUser.role;
        return true;
      } catch (err) {
        console.error("[auth] Google sign-in DB lookup failed:", err);
        return false;
      }
    },
    async jwt({ token, user }) {
      // On sign-in, propagate identity + role into the JWT.
      if (user) {
        token.userId = user.id;
        token.role = (user.role ?? "viewer") as UserRole;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.userId = token.userId ?? "";
        session.user.role = token.role ?? "viewer";

        // JWTs live up to 7 days — refresh role from the DB so demotions /
        // promotions take effect without waiting for re-login. One cheap
        // projected findById per session resolution.
        if (token.userId) {
          try {
            await connectDB();
            const dbUser = await User.findById(token.userId)
              .select("role")
              .lean();
            if (!dbUser) {
              // User deleted — invalidate: requireSession rejects empty userId.
              session.user.userId = "";
            } else {
              session.user.role = dbUser.role;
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
