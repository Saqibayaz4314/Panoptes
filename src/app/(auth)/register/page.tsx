"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Cloud, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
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

      router.push("/");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#0B1120] px-4 py-12 text-[#E8ECF4]">
      {/* ambient background: faint grid + teal glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(34,48,77,0.28)_1px,transparent_1px),linear-gradient(to_bottom,rgba(34,48,77,0.28)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_40%,black,transparent)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 h-72 w-[36rem] -translate-x-1/2 rounded-full bg-[#2DD4BF]/10 blur-[110px]"
      />

      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#2DD4BF]/40 bg-[#131B2E] shadow-[0_0_28px_rgba(45,212,191,0.25)]">
            <Cloud className="h-5 w-5 text-[#2DD4BF]" strokeWidth={1.75} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">
            CloudUnify
          </h1>
          <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.22em] text-[#8B98B8]">
            Multi-cloud console
          </p>
        </div>

        <Card className="border-[#22304D] bg-[#131B2E]/95 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] backdrop-blur">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg text-[#E8ECF4]">
              Create account
            </CardTitle>
            <CardDescription className="text-sm text-[#8B98B8]">
              The first account becomes the workspace admin.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="name" className="text-[#8B98B8]">
                  Name
                </Label>
                <Input
                  id="name"
                  type="text"
                  autoComplete="name"
                  required
                  placeholder="Ada Lovelace"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="border-[#22304D] bg-[#0B1120] text-[#E8ECF4] placeholder:text-[#8B98B8]/60 focus-visible:ring-[#2DD4BF]"
                />
              </div>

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
                <Label htmlFor="password" className="text-[#8B98B8]">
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
                disabled={loading}
                className="w-full bg-[#2DD4BF] text-[#0B1120] hover:bg-[#5EEAD4] focus-visible:ring-[#2DD4BF]"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {loading ? "Creating account…" : "Create account"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-sm text-[#8B98B8]">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-[#2DD4BF] underline-offset-4 transition-colors hover:text-[#5EEAD4] hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
