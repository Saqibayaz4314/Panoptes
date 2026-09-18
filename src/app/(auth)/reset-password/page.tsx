"use client";

/**
 * /reset-password?token=...&email=...
 *
 * Reads token + email from URL search params, lets the user set a new
 * password, calls POST /api/auth/reset-password, then redirects to /login
 * with a success message on success.
 */

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const email = searchParams.get("email") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isInvalidLink = !token || !email;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email, password }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string };

      if (!res.ok || !data.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }

      setDone(true);
      // Redirect to login after 2.5s
      setTimeout(() => router.push("/login?reset=1"), 2500);
    } catch {
      setError("Network error. Please check your connection.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#0B1120] px-4 py-12 text-[#E8ECF4]">
      <div className="relative w-full max-w-sm">
        {/* Logo */}
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="w-11 h-11 rounded-xl shadow-sm" />
          <h1 className="text-xl font-semibold tracking-tight">Panoptes</h1>
          <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.22em] text-[#8B98B8]">
            Multi-cloud console
          </p>
        </div>

        <Card className="border-[#22304D] bg-[#131B2E]/95 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] backdrop-blur">
          {/* Invalid link */}
          {isInvalidLink ? (
            <CardContent className="pt-6">
              <div className="py-4 text-center">
                <p className="text-sm font-semibold text-[#F87171]">Invalid reset link</p>
                <p className="mt-2 text-sm text-[#8B98B8]">
                  This link is missing required parameters. Please request a new one.
                </p>
                <Link
                  href="/forgot-password"
                  className="mt-4 inline-block text-sm font-medium text-[#2DD4BF] underline-offset-4 hover:underline"
                >
                  Request a new link
                </Link>
              </div>
            </CardContent>
          ) : done ? (
            /* ── Success state ── */
            <CardContent className="pt-6">
              <div className="flex flex-col items-center gap-4 py-4 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10">
                  <CheckCircle2 className="h-7 w-7 text-[#2DD4BF]" />
                </div>
                <div>
                  <p className="text-base font-semibold text-[#E8ECF4]">Password updated!</p>
                  <p className="mt-1.5 text-sm text-[#8B98B8]">
                    Redirecting you to sign in…
                  </p>
                </div>
              </div>
            </CardContent>
          ) : (
            /* ── Form state ── */
            <>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-[#E8ECF4]">Set new password</CardTitle>
                <CardDescription className="text-sm text-[#8B98B8]">
                  Choose a strong password for{" "}
                  <span className="text-[#E8ECF4]">{email}</span>
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  {/* New password */}
                  <div className="space-y-1.5">
                    <Label htmlFor="password" className="text-[#8B98B8]">
                      New password
                    </Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPw ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        placeholder="At least 8 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="border-[#22304D] bg-[#0B1120] pr-10 text-[#E8ECF4] placeholder:text-[#8B98B8]/60 focus-visible:ring-[#2DD4BF]"
                      />
                      <button
                        type="button"
                        aria-label={showPw ? "Hide password" : "Show password"}
                        onClick={() => setShowPw((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8B98B8] transition-colors hover:text-[#E8ECF4]"
                      >
                        {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm password */}
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm" className="text-[#8B98B8]">
                      Confirm password
                    </Label>
                    <Input
                      id="confirm"
                      type={showPw ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      placeholder="Repeat the password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      className="border-[#22304D] bg-[#0B1120] text-[#E8ECF4] placeholder:text-[#8B98B8]/60 focus-visible:ring-[#2DD4BF]"
                    />
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-md border border-[#F87171]/30 bg-[#F87171]/10 px-3 py-2 text-sm text-[#F87171]"
                    >
                      {error}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={loading || !password || !confirm}
                    className="w-full bg-[#2DD4BF] text-[#0B1120] hover:bg-[#5EEAD4] focus-visible:ring-[#2DD4BF]"
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                    {loading ? "Updating…" : "Update password"}
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>

        <p className="mt-6 text-center text-sm text-[#8B98B8]">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 font-medium text-[#2DD4BF] underline-offset-4 transition-colors hover:text-[#5EEAD4] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

// Wrap in Suspense for useSearchParams
import { Suspense } from "react";

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#0B1120]">
          <Loader2 className="h-6 w-6 animate-spin text-[#2DD4BF]" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
