"use client";

/**
 * /register — two distinct signup paths, decided by the URL:
 *
 *  1. No ?invite= → the registrant creates a NEW organization and becomes its
 *     owner. They name the company; every account they later connect belongs
 *     to that organization, not to them personally.
 *
 *  2. ?invite=<token> → they JOIN an existing organization with the role the
 *     inviter chose. The token is looked up first so we can show which company
 *     they're joining and lock the email to the invited address (the API
 *     rejects a mismatch anyway — this just avoids a confusing 400).
 *
 * useSearchParams() lives in an inner component wrapped in <Suspense> so the
 * shell can still be statically rendered.
 */

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { Loader2, Sparkles, Users } from "lucide-react";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLE_LABELS, isRole } from "@/lib/roles";

const FIELD_CLASSES =
  "text-foreground placeholder:text-muted-foreground focus-visible:ring-ring";

interface InviteInfo {
  organizationName: string;
  email: string;
  role: string;
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get("invite")?.trim() || null;
  // ?promo= — a shareable promotional signup link (extended Pro trial).
  const promoToken = searchParams.get("promo")?.trim() || null;

  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Invite lookup: "checking" until we know whether the token is usable.
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [inviteState, setInviteState] = useState<"none" | "checking" | "ok" | "invalid">(
    inviteToken ? "checking" : "none"
  );

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    fetch(`/api/invitations/lookup?token=${encodeURIComponent(inviteToken)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("invalid");
        return (await res.json()) as { invitation: InviteInfo };
      })
      .then((data) => {
        if (cancelled) return;
        setInvite(data.invitation);
        setEmail(data.invitation.email);
        setInviteState("ok");
      })
      .catch(() => {
        if (!cancelled) setInviteState("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const joining = inviteState === "ok";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          joining
            ? { name, email, password, inviteToken }
            : { name, email, password, organizationName, ...(promoToken ? { promoToken } : {}) }
        ),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setError(data.error ?? "Registration failed. Please try again.");
        setLoading(false);
        return;
      }

      // Auto sign-in right after a successful registration.
      const signInRes = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      setLoading(false);

      if (signInRes?.error) {
        // Account created but auto sign-in failed — send them to login.
        router.push("/login");
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  const roleLabel =
    invite && isRole(invite.role) ? ROLE_LABELS[invite.role] : invite?.role;

  return (
    <Card className="border-border bg-card shadow-popover">
      <CardHeader className="pb-4">
        <CardTitle className="text-lg text-foreground">
          {joining ? "Join your team" : "Create your workspace"}
        </CardTitle>
        <CardDescription className="text-sm text-muted-foreground">
          {inviteState === "checking"
            ? "Checking your invitation…"
            : joining
              ? `You'll join ${invite?.organizationName} as ${roleLabel?.toLowerCase()}.`
              : "You'll own this workspace and can invite your team afterwards."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {joining ? (
          <div className="mb-4 flex items-start gap-2.5 rounded-md border border-border bg-muted px-3 py-2.5 text-sm text-foreground">
            <Users aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <strong className="font-medium">{invite?.organizationName}</strong>{" "}
              invited you as <strong className="font-medium">{roleLabel}</strong>.
            </span>
          </div>
        ) : null}

        {inviteState === "invalid" ? (
          <div
            role="alert"
            className="mb-4 rounded-md border border-warning-border bg-warning-muted px-3 py-2.5 text-sm text-warning"
          >
            That invitation link is invalid or has expired — ask your admin for a
            fresh one. You can still create your own workspace below.
          </div>
        ) : null}

        {promoToken && !joining ? (
          <div className="mb-4 flex items-start gap-2.5 rounded-md border border-border bg-muted px-3 py-2.5 text-sm text-foreground">
            <Sparkles aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              You were invited with a promo link — new accounts get{" "}
              <strong className="font-medium">2 months of Pro free</strong>,
              no card required.
            </span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="name" className="text-muted-foreground">
              Your name
            </Label>
            <Input
              id="name"
              type="text"
              autoComplete="name"
              required
              placeholder="Ada Lovelace"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={FIELD_CLASSES}
            />
          </div>

          {!joining ? (
            <div className="space-y-1.5">
              <Label htmlFor="organizationName" className="text-muted-foreground">
                Company / workspace name
              </Label>
              <Input
                id="organizationName"
                type="text"
                autoComplete="organization"
                required
                minLength={2}
                placeholder="Acme Inc"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className={FIELD_CLASSES}
              />
              <p className="text-xs text-muted-foreground">
                Your team&apos;s cloud accounts and spend live here.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-muted-foreground">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              // The invite is bound to one address; the API enforces the match.
              readOnly={joining}
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={
                joining ? `${FIELD_CLASSES} cursor-not-allowed opacity-70` : FIELD_CLASSES
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-muted-foreground">
              Password
            </Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={FIELD_CLASSES}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-error-border bg-error-muted px-3 py-2 text-sm text-error"
            >
              {error}
            </div>
          )}

          <Button
            type="submit"
            disabled={loading || inviteState === "checking"}
            className="w-full bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:ring-ring"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading
              ? "Creating account…"
              : joining
                ? "Join workspace"
                : "Create workspace"}
          </Button>
          
          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">Or</span>
            </div>
          </div>
          
          <Button
            type="button"
            variant="outline"
            className="w-full border-border bg-background text-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring"
            onClick={() => signIn("google", { callbackUrl: "/dashboard" })}
          >
            <svg className="mr-2 h-4 w-4" aria-hidden="true" focusable="false" data-prefix="fab" data-icon="google" role="img" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 512">
              <path fill="currentColor" d="M488 261.8C488 403.3 391.1 504 248 504 110.8 504 0 393.2 0 256S110.8 8 248 8c66.8 0 123 24.5 166.3 64.9l-67.5 64.9C258.5 52.6 94.3 116.6 94.3 256c0 86.5 69.1 156.6 153.7 156.6 98.2 0 135-70.4 140.8-106.9H248v-85.3h236.1c2.3 12.7 3.9 24.9 3.9 41.4z"></path>
            </svg>
            Continue with Google
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="w-11 h-11 rounded-lg" />
          <h1 className="text-xl font-semibold tracking-tight">
            Panoptes
          </h1>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Multi-cloud console
          </p>
        </div>

        <Suspense
          fallback={
            <div className="flex h-64 items-center justify-center rounded-lg border border-border bg-card">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          }
        >
          <RegisterForm />
        </Suspense>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
