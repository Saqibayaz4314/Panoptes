"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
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

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setLoading(false);

    if (res?.error) {
      setError("Invalid email or password. Please try again.");
      return;
    }

    router.push("/dashboard");
    router.refresh();
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#0B1120] px-4 py-12 text-[#E8ECF4]">
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="w-11 h-11 rounded-xl shadow-sm" />
          <h1 className="text-xl font-semibold tracking-tight">
            Panoptes
          </h1>
          <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.22em] text-[#8B98B8]">
            Multi-cloud console
          </p>
        </div>

        {/* Password-reset success banner */}
        {justReset && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-3 py-2.5 text-sm text-[#2DD4BF]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Password updated successfully. Sign in with your new password.
          </div>
        )}

        <Card className="border-[#22304D] bg-[#131B2E]/95 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] backdrop-blur">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg text-[#E8ECF4]">Sign in</CardTitle>
            <CardDescription className="text-sm text-[#8B98B8]">
              Access your unified AWS, GCP and Azure view.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-[#8B98B8]">
                  Email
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-[#8B98B8]">
                    Password
                  </Label>
                  <Link
                    href="/forgot-password"
                    className="text-xs text-[#2DD4BF] underline-offset-4 transition-colors hover:text-[#5EEAD4] hover:underline"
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
                disabled={loading}
                className="w-full bg-[#2DD4BF] text-[#0B1120] hover:bg-[#5EEAD4] focus-visible:ring-[#2DD4BF]"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {loading ? "Signing in…" : "Sign in"}
              </Button>
              
              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-[#22304D]" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-[#131B2E] px-2 text-[#8B98B8]">Or</span>
                </div>
              </div>
              
              <Button
                type="button"
                variant="outline"
                className="w-full border-[#22304D] bg-[#0B1120] text-[#E8ECF4] hover:bg-[#1C2740] hover:text-white focus-visible:ring-[#2DD4BF]"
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

        <p className="mt-6 text-center text-sm text-[#8B98B8]">
          No account yet?{" "}
          <Link
            href="/register"
            className="font-medium text-[#2DD4BF] underline-offset-4 transition-colors hover:text-[#5EEAD4] hover:underline"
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
        <div className="flex min-h-screen items-center justify-center bg-[#0B1120]">
          <Loader2 className="h-6 w-6 animate-spin text-[#2DD4BF]" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
