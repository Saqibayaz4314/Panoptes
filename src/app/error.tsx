"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";
import Logo from "@/components/Logo";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log the error to an error reporting service
    console.error("Panoptes caught unhandled error:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col justify-between selection:bg-[#F87171]/30 selection:text-[#F87171] relative overflow-hidden font-sans">
      {/* Background ambient glows - error variant (red/orange) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 rounded-full bg-[#F87171]/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 -right-40 w-96 h-96 rounded-full bg-orange-500/10 blur-3xl"
      />

      {/* Top navigation / brand */}
      <header className="px-6 py-6 border-b border-slate-800/80 bg-[#0B1120]/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 group">
            <Logo className="h-9 w-9 rounded-xl" />
            <span className="text-lg font-semibold tracking-tight text-white">
              Panoptes
            </span>
          </Link>
        </div>
      </header>

      {/* Main 500 Hero Content */}
      <main className="flex-1 flex items-center justify-center px-6 py-16 relative z-10">
        <div className="max-w-xl w-full text-center space-y-8">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800/90 border border-slate-700/80 text-xs text-[#F87171] font-mono shadow-sm">
            <AlertTriangle className="w-3.5 h-3.5" />
            HTTP 500 &middot; Internal Server Error
          </div>

          <div className="space-y-2">
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-white">
              Something went wrong
            </h1>
            <p className="text-slate-400 text-sm md:text-base max-w-md mx-auto leading-relaxed pt-2">
              Panoptes encountered an unexpected error while processing this request. Our systems have logged the incident.
            </p>
          </div>

          {/* Action CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => reset()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#131B2E] border border-slate-700/80 text-white font-semibold text-sm hover:bg-[#1B2540] hover:border-slate-600 transition-colors shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Try again
            </button>

            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2DD4BF] text-[#0B1120] font-semibold text-sm hover:bg-[#5EEAD4] transition-colors shadow-lg shadow-[#2DD4BF]/10"
            >
              <Home className="w-4 h-4" />
              Return to Console
            </Link>
          </div>

          {process.env.NODE_ENV === "development" && (
            <div className="mt-8 p-4 rounded-lg bg-[#131B2E]/80 border border-red-900/50 text-left overflow-auto max-h-64">
              <p className="text-xs text-red-400 font-mono font-semibold mb-2">Development Error Details:</p>
              <pre className="text-xs text-slate-300 font-mono whitespace-pre-wrap">
                {error.message || "Unknown error"}
              </pre>
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="px-6 py-6 border-t border-slate-800/80 text-center text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>&copy; {new Date().getFullYear()} Panoptes Cloud Technologies. All rights reserved.</span>
          <span className="font-mono text-slate-600">panoptes-node-v1.0</span>
        </div>
      </footer>
    </div>
  );
}
