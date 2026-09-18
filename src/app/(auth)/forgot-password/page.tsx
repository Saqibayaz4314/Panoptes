"use client";

/**
 * /forgot-password — sends a password-reset link to the user's email.
 * Always shows a success message after submission (enumeration defense).
 */

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Cloud, Loader2, MailCheck } from "lucide-react";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (!res.ok && res.status !== 200) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }

      // Always show success — server never reveals if email exists
      setSent(true);
    } catch {
      setError("Network error. Please check your connection and try again.");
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
          {sent ? (
            /* ── Success state ── */
            <CardContent className="pt-6">
              <div className="flex flex-col items-center gap-4 py-4 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10">
                  <MailCheck className="h-7 w-7 text-[#2DD4BF]" />
                </div>
                <div>
                  <p className="text-base font-semibold text-[#E8ECF4]">Check your inbox</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#8B98B8]">
                    If <span className="text-[#E8ECF4]">{email}</span> is registered, you&apos;ll
                    receive a reset link shortly. It expires in 1 hour.
                  </p>
                </div>
                <p className="text-xs text-[#8B98B8]">
                  Didn&apos;t receive it? Check your spam folder or{" "}
                  <button
                    type="button"
                    onClick={() => setSent(false)}
                    className="text-[#2DD4BF] underline-offset-4 hover:underline"
                  >
                    try again
                  </button>
                  .
                </p>
              </div>
            </CardContent>
          ) : (
            /* ── Form state ── */
            <>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-[#E8ECF4]">Reset your password</CardTitle>
                <CardDescription className="text-sm text-[#8B98B8]">
                  Enter your email and we&apos;ll send you a reset link.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <Label htmlFor="email" className="text-[#8B98B8]">
                      Email address
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="you@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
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
                    disabled={loading || !email.trim()}
                    className="w-full bg-[#2DD4BF] text-[#0B1120] hover:bg-[#5EEAD4] focus-visible:ring-[#2DD4BF]"
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                    {loading ? "Sending…" : "Send reset link"}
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
