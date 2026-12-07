"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getSession, signIn } from "next-auth/react";
import { startAuthentication } from "@simplewebauthn/browser";
import { CheckCircle2, Eye, EyeOff, Fingerprint, Loader2 } from "lucide-react";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const justReset = searchParams.get("reset") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    if (res?.error) {
      setLoading(false);
      setError("Invalid email or password. Please try again.");
      return;
    }

    // Passkey step-up (Slice F): when the account has enrolled passkeys the
    // password sign-in yields a challenge-carrying session with NO identity.
    // Complete the WebAuthn assertion, then sign in again with the one-time
    // token the verify endpoint returns.
    const session = await getSession();
    const challenge = session?.user?.passkeyChallenge;
    if (!challenge) {
      setLoading(false);
      router.push("/dashboard");
      router.refresh();
      return;
    }

    setPasskeyLoading(true);
    try {
      const beginRes = await fetch(
        `/api/auth/passkeys/auth/begin?email=${encodeURIComponent(email)}`,
        { cache: "no-store" }
      );
      if (!beginRes.ok) {
        const data = (await beginRes.json().catch(() => null)) as {
          error?: string;
        } | null;
        setLoading(false);
        setPasskeyLoading(false);
        setError(
          data?.error ?? "Passkey sign-in expired. Sign in again to retry."
        );
        return;
      }
      const { options } = (await beginRes.json()) as { options: Parameters<typeof startAuthentication>[0]["optionsJSON"] };

      let assertion: Awaited<ReturnType<typeof startAuthentication>>;
      try {
        assertion = await startAuthentication({ optionsJSON: options });
      } catch {
        // User cancelled the authenticator dialog — quietly reset.
        setLoading(false);
        setPasskeyLoading(false);
        return;
      }

      const verifyRes = await fetch("/api/auth/passkeys/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, response: assertion }),
      });
      if (!verifyRes.ok) {
        const data = (await verifyRes.json().catch(() => null)) as {
          error?: string;
        } | null;
        setLoading(false);
        setPasskeyLoading(false);
        setError(data?.error ?? "Passkey verification failed. Please try again.");
        return;
      }

      const { passkeyLoginToken } = (await verifyRes.json()) as {
        passkeyLoginToken: string;
      };

      const finalRes = await signIn("credentials", {
        email,
        passkeyLoginToken,
        redirect: false,
      });
      if (finalRes?.error) {
        setLoading(false);
        setPasskeyLoading(false);
        setError("Passkey sign-in failed. Please try again.");
        return;
      }

      setLoading(false);
      setPasskeyLoading(false);
      router.push("/dashboard");
      router.refresh();
    } catch {
      setLoading(false);
      setPasskeyLoading(false);
      setError("Something went wrong during passkey sign-in. Please try again.");
    }
  }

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

        {/* Password-reset success banner */}
        {justReset && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm text-primary">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Password updated successfully. Sign in with your new password.
          </div>
        )}

        <Card className="border-border bg-card shadow-popover">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg text-foreground">Sign in</CardTitle>
            <CardDescription className="text-sm text-muted-foreground">
              Access your unified AWS, GCP, Azure, DigitalOcean, Hetzner and Linode view.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-muted-foreground">
                  Email
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@company.com"
                  value={email}
                  disabled={loading || passkeyLoading}
                  onChange={(e) => setEmail(e.target.value)}
                  className="text-foreground placeholder:text-muted-foreground focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-muted-foreground">
                    Password
                  </Label>
                  <Link
                    href="/forgot-password"
                    className="text-xs text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    placeholder="••••••••"
                    value={password}
                    disabled={loading || passkeyLoading}
                    onChange={(e) => setPassword(e.target.value)}
                    className="border-border bg-background pr-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring"
                  />
                  <button
                    type="button"
                    aria-label={showPw ? "Hide password" : "Show password"}
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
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
                disabled={loading || passkeyLoading}
                className="w-full bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:ring-ring"
              >
                {passkeyLoading ? (
                  <>
                    <Fingerprint className="h-4 w-4" />
                    Use your passkey…
                  </>
                ) : loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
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

        <p className="mt-6 text-center text-sm text-muted-foreground">
          No account yet?{" "}
          <Link
            href="/register"
            className="font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
          >
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
