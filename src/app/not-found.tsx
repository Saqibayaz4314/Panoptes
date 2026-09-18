import Link from "next/link";
import { ArrowLeft, Home, BookOpen, Server, Database, DollarSign, ShieldAlert, Bell } from "lucide-react";
import Logo from "@/components/Logo";

export const metadata = {
  title: "404 — Page Not Found | Panoptes",
  description: "The page you requested could not be found.",
};

export default function NotFound() {
  const quickLinks = [
    { name: "Virtual Machines", href: "/vms", icon: Server },
    { name: "Storage Buckets", href: "/storage", icon: Database },
    { name: "Billing & Cost", href: "/billing", icon: DollarSign },
    { name: "Security CSPM", href: "/security", icon: ShieldAlert },
    { name: "Alerts", href: "/alerts", icon: Bell },
  ];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col justify-between selection:bg-[#2DD4BF]/30 selection:text-[#2DD4BF] relative overflow-hidden font-sans">
      {/* Background ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 rounded-full bg-[#2DD4BF]/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 -right-40 w-96 h-96 rounded-full bg-blue-500/10 blur-3xl"
      />

      {/* Top navigation / brand */}
      <header className="px-6 py-6 border-b border-slate-800/80 bg-[#0B1120]/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 group">
            <Logo className="h-9 w-9 rounded-xl shadow-inner border border-slate-700/80 group-hover:border-[#2DD4BF]/50 transition-colors" />
            <span className="text-lg font-semibold tracking-tight text-white group-hover:text-[#2DD4BF] transition-colors">
              Panoptes
            </span>
          </Link>

          <Link
            href="/docs"
            className="text-xs font-medium text-slate-400 hover:text-white flex items-center gap-1.5 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Documentation
          </Link>
        </div>
      </header>

      {/* Main 404 Hero Content */}
      <main className="flex-1 flex items-center justify-center px-6 py-16 relative z-10">
        <div className="max-w-xl w-full text-center space-y-8">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800/90 border border-slate-700/80 text-xs text-[#2DD4BF] font-mono shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[#2DD4BF] animate-pulse" />
            HTTP 404 &middot; Resource Unreachable
          </div>

          {/* Glitch-style 404 Header */}
          <div className="space-y-2">
            <div className="text-8xl md:text-9xl font-extrabold tracking-tighter font-mono bg-clip-text text-transparent bg-gradient-to-b from-white via-slate-200 to-slate-600">
              404
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
              Page Not Found
            </h1>
            <p className="text-slate-400 text-sm md:text-base max-w-md mx-auto leading-relaxed">
              The resource or endpoint you navigated to does not exist, has been decommissioned, or requires higher privileges.
            </p>
          </div>

          {/* Action CTAs */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2DD4BF] text-[#0B1120] font-semibold text-sm hover:bg-[#5EEAD4] transition-colors shadow-lg shadow-[#2DD4BF]/10"
            >
              <Home className="w-4 h-4" />
              Return to Console
            </Link>

            <Link
              href="/docs"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#131B2E] border border-slate-700/80 text-slate-200 font-medium text-sm hover:bg-[#1B2540] hover:text-white transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              Knowledge Base
            </Link>
          </div>

          {/* Quick jump paths */}
          <div className="pt-6 border-t border-slate-800/80">
            <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold mb-3">
              Common Destinations
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#131B2E]/60 border border-slate-800 text-xs text-slate-300 hover:text-[#2DD4BF] hover:border-slate-700 transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-slate-400" />
                    {item.name}
                  </Link>
                );
              })}
            </div>
          </div>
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
