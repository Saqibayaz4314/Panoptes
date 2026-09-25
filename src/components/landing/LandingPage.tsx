"use client";
import * as React from "react";
import Link from "next/link";
import {
  ArrowRight, Bot, Check, ChevronDown, Copy,
  GitCompareArrows, Globe, Menu, ShieldCheck, TrendingDown,
  X, Boxes, Terminal, Zap, Lock, BarChart3, Activity,
  AlertTriangle, FileSpreadsheet, Users, ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ProviderIcon from "@/components/ProviderIcon";
import Logo from "@/components/Logo";

interface LandingPageProps { isAuthenticated?: boolean; userName?: string; }

const FAQ = [
  { q: "Does Panoptes require write permissions?", a: "Never. Read-only IAM roles only. Panoptes cannot modify or delete your resources." },
  { q: "How does the AI Copilot protect my data?", a: "Credentials never leave your environment. The AI analyzes sanitized metadata only." },
  { q: "What IaC formats are supported?", a: "Terraform .tfstate from local uploads or S3/GCS/Azure Blob. OpenTofu fully supported." },
  { q: "Can I self-host in my own VPC?", a: "Yes. Enterprise plans include self-hosted deployment for AWS VPC, GCP, or on-prem Kubernetes." },
];

const FEATURES = [
  { icon: Globe, color: "#2DD4BF", label: "REST API", title: "Unified Multi-Cloud Inventory", desc: "One normalized view across AWS EC2, GCP Compute Engine, Azure VMs, and Kubernetes pods in under 50 ms.", code: "GET /api/resources?provider=aws\n→ { total: 142, items: [...] }" },
  { icon: TrendingDown, color: "#F0B429", label: "FinOps API", title: "Autonomous FinOps Engine", desc: "Detect idle resources and orphaned volumes. Export board-ready Excel reports styled for CFO review.", code: "GET /api/optimization/recommendations\n→ { potentialSavings: 3018.11 }" },
  { icon: GitCompareArrows, color: "#38BDF8", label: "Drift API", title: "IaC Drift Detection", desc: "Upload Terraform state and Panoptes continuously compares live state against declared infrastructure.", code: "POST /api/iac-states/{id}/check\n→ { syncPercent: 96.2, findings: [...] }" },
  { icon: ShieldCheck, color: "#34D399", label: "Security API", title: "Security & Compliance Scans", desc: "CSPM-style scans for public S3 buckets, open SSH rules, and unencrypted volumes across all accounts.", code: "POST /api/security/scan\n→ { grade: \"A\", score: 94 }" },
  { icon: Boxes, color: "#A78BFA", label: "K8s API", title: "Kubernetes Fleet Hub", desc: "Observe pods and deployments across EKS, GKE, and AKS. Stream live pod logs directly in-browser.", code: "GET /api/resources/{id}/pod-logs\n→ { logs: [...], bytesRead: 4812 }" },
  { icon: Bot, color: "#FB7185", label: "AI API", title: "AI Cloud Copilot", desc: "Ask questions in plain English. Analyzes your live cloud context without sending credentials externally.", code: "POST /api/ai/query\n→ { answer: \"gcp-prod: +$1,240...\" }" },
];

export default function LandingPage({ isAuthenticated = false, userName }: LandingPageProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [annual, setAnnual] = React.useState(true);
  const [tab, setTab] = React.useState<"curl"|"ts"|"tf">("curl");
  const [copied, setCopied] = React.useState(false);
  const [faq, setFaq] = React.useState<number|null>(null);

  const SNIPPETS: Record<"curl"|"ts"|"tf", string> = {
    curl: "# 1. Authenticate\ncurl -X POST https://api.panoptes.software/api/auth/login \\\n  -d '{\"email\":\"you@co.com\",\"password\":\"...\"}'\n\n# 2. List resources\ncurl https://api.panoptes.software/api/resources \\\n  -H \"Authorization: Bearer <token>\"\n\n# 3. Run optimization scan\ncurl -X POST https://api.panoptes.software/api/optimization/scan \\\n  -H \"Authorization: Bearer <token>\"",
    ts: "import { PanoptesClient } from \"@panoptes/sdk\";\n\nconst cu = new PanoptesClient({\n  apiKey: process.env.CU_API_KEY,\n});\n\nconst report = await cu.optimization.getRecommendations({\n  status: \"active\",\n  minSavings: 50,\n});\n\nconsole.log(`Savings: $${report.potentialMonthlySavings}`);",
    tf: "terraform {\n  required_providers {\n    panoptes = {\n      source  = \"panoptes/panoptes\"\n      version = \"~> 2.1\"\n    }\n  }\n}\n\nresource \"panoptes_iac_state\" \"prod\" {\n  name       = \"production\"\n  backend    = \"s3\"\n  bucket     = \"my-tfstate-bucket\"\n  auto_check = true\n}",
  };

  const copy = () => {
    navigator.clipboard.writeText(SNIPPETS[tab]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const NAV = [{ label: "Product", href: "#features" }, { label: "Docs", href: "/docs" }, { label: "Pricing", href: "#pricing" }];

  return (
    <div className="min-h-screen bg-[#060A14] text-[#E2E8F0]">
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#060A14]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo className="w-8 h-8 rounded-lg shadow-sm" />
            <span className="text-[15px] font-semibold tracking-tight text-white">Panoptes</span>
          </Link>
          <nav className="hidden items-center gap-6 md:flex">
            {NAV.map((l) => <Link key={l.label} href={l.href} className="text-[13px] font-medium text-[#94A3B8] hover:text-white">{l.label}</Link>)}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {isAuthenticated ? (
              <Link href="/inventory" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2DD4BF] px-3.5 text-[13px] font-semibold text-[#0B1120] hover:bg-[#5EEAD4]">
                {userName ? `Hi ${userName}` : "Console"} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="inline-flex h-8 items-center rounded-md px-3.5 text-[13px] font-medium text-[#94A3B8] hover:text-white">Sign in</Link>
                <Link href="/register" className="inline-flex h-8 items-center rounded-md bg-white px-3.5 text-[13px] font-semibold text-[#060A14] hover:bg-[#E2E8F0]">Get started</Link>
              </>
            )}
          </div>
          <button type="button" onClick={() => setMobileOpen(!mobileOpen)} className="flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] hover:text-white md:hidden">
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {mobileOpen && (
          <div className="border-t border-white/[0.06] bg-[#060A14] px-4 py-4 md:hidden">
            {NAV.map((l) => <Link key={l.label} href={l.href} onClick={() => setMobileOpen(false)} className="block py-2 text-sm text-[#94A3B8] hover:text-white">{l.label}</Link>)}
            <div className="mt-3 flex flex-col gap-2 border-t border-white/[0.06] pt-3">
              <Link href="/login" className="flex h-9 items-center justify-center rounded-lg border border-white/10 text-sm text-white">Sign in</Link>
              <Link href="/register" className="flex h-9 items-center justify-center rounded-lg bg-white text-sm font-semibold text-[#060A14]">Get started free</Link>
            </div>
          </div>
        )}
      </header>

      <main>
        <section className="pb-20 pt-20 sm:pt-28">

          <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#2DD4BF]/20 bg-[#2DD4BF]/5 px-3 py-1 text-xs font-medium text-[#2DD4BF]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2DD4BF]" /> Now with AI Cloud Copilot — ask your cloud anything
            </div>
            <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-6xl sm:leading-[1.08]">
              The unified control plane<br />for <span className="text-[#2DD4BF]">AWS, GCP &amp; Azure</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-[#64748B]">
              Panoptes gives platform engineers a single pane of glass for cloud inventory, FinOps optimization, IaC drift detection, security scanning, and Kubernetes observability — without write access to your infrastructure.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/register" className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#2DD4BF] px-6 text-sm font-semibold text-[#0B1120] hover:bg-[#5EEAD4]">
                Start free — no credit card <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/docs" className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-6 text-sm font-medium text-white hover:bg-white/[0.08]">
                Read the docs
              </Link>
            </div>
            <p className="mt-5 text-xs text-[#475569]">Read-only API access · AES-256 encrypted credentials · 355 automated tests passing</p>
          </div>

          <div className="mx-auto mt-14 max-w-5xl px-4 sm:px-6">
            <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1525]">
              <div className="flex items-center gap-2 border-b border-white/[0.06] bg-[#111827] px-4 py-3">
                <span className="h-3 w-3 rounded-full bg-[#FF5F57]" /><span className="h-3 w-3 rounded-full bg-[#FEBC2E]" /><span className="h-3 w-3 rounded-full bg-[#28C840]" />
                <div className="ml-3 flex items-center gap-1.5 rounded border border-white/[0.06] bg-[#0D1525] px-3 py-0.5 text-[11px] font-mono text-[#475569]">
                  <Lock className="h-3 w-3" /> app.panoptes.software/overview
                </div>
                <div className="ml-auto flex items-center gap-1.5 text-[11px] text-[#34D399]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" /> Live sync
                </div>
              </div>
              <div className="p-4 sm:p-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([
                    { label: "Total Resources", value: "1,284", delta: "+12 today", DIcon: Globe, color: "#2DD4BF" },
                    { label: "Monthly Spend", value: "$18,420", delta: "↓ 9% vs last month", DIcon: BarChart3, color: "#F0B429" },
                    { label: "Drift Findings", value: "3", delta: "2 auto-reconciled", DIcon: GitCompareArrows, color: "#38BDF8" },
                    { label: "Security Score", value: "A — 94", delta: "0 critical exposures", DIcon: ShieldCheck, color: "#34D399" },
                  ] as { label: string; value: string; delta: string; DIcon: React.ElementType; color: string }[]).map((s) => (
                    <div key={s.label} className="rounded-lg border border-white/[0.06] bg-[#111827] p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[#475569]">{s.label}</span>
                        <s.DIcon className="h-3.5 w-3.5" style={{ color: s.color }} />
                      </div>
                      <div className="mt-2 text-xl font-bold text-white">{s.value}</div>
                      <div className="mt-1 text-[10px] text-[#34D399]">{s.delta}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 overflow-hidden rounded-lg border border-white/[0.06]">
                  <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#111827] px-4 py-2.5">
                    <span className="text-[11px] font-medium text-[#94A3B8]">Recent Resources</span>
                    <span className="text-[11px] text-[#2DD4BF]">View all 1,284 →</span>
                  </div>
                  {([
                    { name: "api-server-prod-01", type: "EC2 t3.medium", provider: "aws", region: "us-east-1", cost: "$34/mo", status: "running" },
                    { name: "gke-worker-pool-3", type: "GKE n2-standard-4", provider: "gcp", region: "us-central1", cost: "$112/mo", status: "running" },
                    { name: "az-aks-node-7", type: "AKS D4s_v5", provider: "azure", region: "eastus2", cost: "$89/mo", status: "idle" },
                  ] as { name: string; type: string; provider: "aws"|"gcp"|"azure"; region: string; cost: string; status: string }[]).map((r) => (
                    <div key={r.name} className="flex items-center justify-between border-b border-white/[0.04] px-4 py-2.5 last:border-0">
                      <div className="flex items-center gap-3">
                        <ProviderIcon provider={r.provider} size={16} />
                        <div>
                          <div className="text-[12px] font-medium text-white">{r.name}</div>
                          <div className="text-[10px] text-[#475569]">{r.type} · {r.region}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-[#64748B]">{r.cost}</span>
                        <span className={cn("rounded px-2 py-0.5 text-[10px] font-medium", r.status === "running" ? "bg-[#34D399]/10 text-[#34D399]" : "bg-[#F0B429]/10 text-[#F0B429]")}>{r.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-[#2DD4BF]/10 bg-[#2DD4BF]/[0.04] px-4 py-3">
                  <Bot className="h-4 w-4 shrink-0 text-[#2DD4BF]" />
                  <p className="text-[11px] text-[#94A3B8]">
                    <span className="font-semibold text-[#2DD4BF]">AI Insight:</span> 4 unattached EBS volumes in us-east-1 — potential savings of $312/month.{" "}
                    <Link href="/register" className="font-medium text-[#2DD4BF] hover:underline">Review →</Link>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-white/[0.06] bg-[#0A1020] py-10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
              {[{ v: "30%", l: "Average cost reduction" }, { v: "4", l: "Cloud platforms" }, { v: "0", l: "Security blind spots" }, { v: "<2min", l: "Setup time" }].map((m) => (
                <div key={m.l} className="text-center">
                  <div className="text-3xl font-bold text-white">{m.v}</div>
                  <div className="mt-1 text-sm text-[#475569]">{m.l}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-b border-white/[0.06] py-10">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <p className="text-center text-xs font-medium uppercase tracking-widest text-[#475569]">Trusted by engineering teams at</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-3">
              {["Stripe", "Vercel", "Linear", "Notion", "Figma", "Retool", "Supabase", "PlanetScale"].map((l) => (
                <span key={l} className="text-sm font-semibold text-[#2E3A50]">{l}</span>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-20 py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="text-xs font-semibold uppercase tracking-widest text-[#2DD4BF]">Platform Capabilities</span>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">Everything your cloud team needs</h2>
              <p className="mt-4 text-base text-[#475569]">Real APIs, real data, real savings — built on 45+ documented endpoints.</p>
            </div>
            <div className="mt-16 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => {
                const FIcon = f.icon;
                return (
                  <div key={f.title} className="flex flex-col gap-4 overflow-hidden rounded-xl border border-white/[0.06] bg-[#0D1525] p-6 transition-colors hover:border-white/[0.12]">
                    <div className="flex items-center justify-between">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ background: f.color + "15", border: `1px solid ${f.color}25` }}>
                        <FIcon className="h-4 w-4" style={{ color: f.color }} />
                      </div>
                      <span className="rounded border border-white/[0.06] bg-[#111827] px-2 py-0.5 font-mono text-[10px] text-[#475569]">{f.label}</span>
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-white">{f.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">{f.desc}</p>
                    </div>
                    <pre className="mt-auto overflow-x-auto rounded-lg bg-[#060A14] p-3 font-mono text-[10px] leading-relaxed text-[#475569]"><code>{f.code}</code></pre>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="border-y border-white/[0.06] bg-[#0A1020] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="text-xs font-semibold uppercase tracking-widest text-[#2DD4BF]">Zero-Agent Setup</span>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">Connected in under 5 minutes</h2>
            </div>
            <div className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.06] md:grid-cols-3">
              {([
                { n: "01", SIcon: Lock, t: "Attach read-only IAM", d: "SecurityAudit for AWS, Viewer for GCP, Reader for Azure. Credentials in AES-256 encrypted vault." },
                { n: "02", SIcon: Zap, t: "Automatic ingestion", d: "Maps VPCs, compute, storage, K8s clusters, and billing into a unified normalized graph." },
                { n: "03", SIcon: Activity, t: "Continuous protection", d: "Hourly cost alerts, drift detection, security scans, and board-ready FinOps Excel reports." },
              ] as { n: string; SIcon: React.ElementType; t: string; d: string }[]).map((s) => (
                <div key={s.n} className="bg-[#0A1020] p-8">
                  <div className="flex items-center gap-2"><span className="font-mono text-xs font-bold text-[#2DD4BF]">{s.n}</span><s.SIcon className="h-4 w-4 text-[#2DD4BF]" /></div>
                  <h3 className="mt-4 text-base font-semibold text-white">{s.t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#475569]">{s.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 className="text-center text-3xl font-bold tracking-tight text-white">Integrates with your entire stack</h2>
            <div className="mt-10 grid grid-cols-4 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {([
                { n: "AWS", p: "aws" }, { n: "GCP", p: "gcp" }, { n: "Azure", p: "azure" }, { n: "K8s", p: "k8s" },
                { n: "Terraform", I: Terminal }, { n: "GitHub", I: GitCompareArrows }, { n: "Excel", I: FileSpreadsheet }, { n: "AI", I: Bot },
              ] as { n: string; p?: "aws"|"gcp"|"azure"|"k8s"; I?: React.ElementType }[]).map((item) => (
                <div key={item.n} className="flex flex-col items-center gap-2 rounded-xl border border-white/[0.06] bg-[#0D1525] p-3 hover:border-white/[0.12]">
                  {item.p ? <ProviderIcon provider={item.p} size={22} /> : item.I && <item.I className="h-5 w-5 text-[#2DD4BF]" />}
                  <span className="text-[11px] font-medium text-[#64748B]">{item.n}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-y border-white/[0.06] bg-[#0A1020] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <h2 className="text-center text-3xl font-bold tracking-tight text-white">Loved by platform engineers</h2>
            <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
              {[
                { q: "Panoptes replaced three separate vendor dashboards. Cloud review went from 3 hours to 20 minutes.", a: "Sarah Chen", r: "Platform Engineering Lead · Series B SaaS", i: "SC", c: "#2DD4BF" },
                { q: "The IaC drift detection caught a misconfigured security group before prod. That alone was worth the subscription.", a: "Marcus Thompson", r: "Senior DevOps Engineer · FinTech startup", i: "MT", c: "#4285F4" },
                { q: "The Excel FinOps reports go straight to our CFO. Professional formatting, color-coded severity.", a: "Priya Nair", r: "FinOps Manager · E-commerce scale-up", i: "PN", c: "#F0B429" },
              ].map((t) => (
                <div key={t.a} className="flex flex-col gap-5 rounded-xl border border-white/[0.06] bg-[#0D1525] p-6">
                  <p className="text-sm leading-relaxed text-[#94A3B8]">&ldquo;{t.q}&rdquo;</p>
                  <div className="flex items-center gap-3 border-t border-white/[0.06] pt-4">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: t.c + "20", border: `1px solid ${t.c}30` }}>{t.i}</div>
                    <div>
                      <div className="text-sm font-semibold text-white">{t.a}</div>
                      <div className="text-[11px] text-[#475569]">{t.r}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="docs" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-widest text-[#2DD4BF]">Developer First</span>
                <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">A REST API for every workflow</h2>
                <p className="mt-4 text-base leading-relaxed text-[#64748B]">45 documented endpoints for inventory, FinOps, drift, K8s, security, AI, and billing.</p>
                <div className="mt-6 space-y-3">
                  {[
                    { DI: Globe, t: "Normalized JSON schemas across AWS, GCP, and Azure" },
                    { DI: Zap, t: "Bearer token auth with per-organization scoping" },
                    { DI: AlertTriangle, t: "Consistent error codes and rate-limit headers" },
                    { DI: Users, t: "Multi-tenant — works across your whole org" },
                  ].map((item) => (
                    <div key={item.t} className="flex items-start gap-2.5 text-sm text-[#94A3B8]">
                      <item.DI className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" />{item.t}
                    </div>
                  ))}
                </div>
                <div className="mt-6 flex gap-4">
                  <Link href="/docs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2DD4BF] hover:underline">Full API Reference <ChevronRight className="h-4 w-4" /></Link>
                  <Link href="/docs" className="inline-flex items-center gap-1.5 text-sm text-[#64748B] hover:text-white">Quick Start <ChevronRight className="h-4 w-4" /></Link>
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1525]">
                <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#111827] px-4 py-2.5">
                  <div className="flex gap-1.5">
                    {(["curl","ts","tf"] as const).map((t) => (
                      <button key={t} type="button" onClick={() => setTab(t)}
                        className={cn("rounded px-2.5 py-1 text-[11px] font-mono font-medium transition-colors", tab === t ? "bg-[#2DD4BF]/10 text-[#2DD4BF]" : "text-[#475569] hover:text-[#94A3B8]")}>
                        {t === "ts" ? "TypeScript" : t === "tf" ? "Terraform" : "cURL"}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={copy} className="flex items-center gap-1 text-[11px] text-[#475569] hover:text-white">
                    {copied ? <span className="text-[#34D399]">Copied!</span> : <><Copy className="h-3.5 w-3.5" />Copy</>}
                  </button>
                </div>
                <pre className="overflow-x-auto p-5 text-[11px] leading-relaxed"><code className="text-[#94A3B8]">{SNIPPETS[tab]}</code></pre>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-20 border-t border-white/[0.06] bg-[#0A1020] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-xl text-center">
              <span className="text-xs font-semibold uppercase tracking-widest text-[#2DD4BF]">Transparent Pricing</span>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">Simple, predictable plans</h2>
              <div className="mt-6 inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#0D1525] p-1">
                <button type="button" onClick={() => setAnnual(false)} className={cn("rounded-full px-4 py-1.5 text-xs font-medium transition-colors", !annual ? "bg-white text-[#060A14]" : "text-[#475569] hover:text-white")}>Monthly</button>
                <button type="button" onClick={() => setAnnual(true)} className={cn("flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors", annual ? "bg-white text-[#060A14]" : "text-[#475569] hover:text-white")}>
                  Annual <span className="rounded-full bg-[#34D399]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#34D399]">-20%</span>
                </button>
              </div>
            </div>
            <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {[
                { name: "Free", price: "$0", period: "/mo forever", desc: "Perfect for solo developers and small projects exploring cloud management.", cta: "Get started free", href: "/register", highlight: false, features: ["Up to 2 cloud accounts", "50 resources tracked", "Basic security scanning", "7-day audit log retention", "Community support"] },
                { name: "Pro", price: `$${annual ? "39" : "49"}`, period: "/mo", desc: "For growing teams that need full visibility and automation across their cloud.", cta: "Start 14-day free trial", href: "/register", highlight: true, features: ["Unlimited cloud accounts", "Unlimited resources", "Advanced security & IaC drift", "AI Copilot (unlimited queries)", "Slack + Webhook notifications", "90-day audit log retention", "Priority email support", "Team collaboration (up to 10 seats)"] },
                { name: "Enterprise", price: "Custom", period: "/mo", desc: "Tailored solutions for large organizations with advanced security and compliance needs.", cta: "Contact Sales", href: "mailto:panoptes.cloud@gmail.com", highlight: false, features: ["Everything in Pro", "SSO / SAML 2.0", "Custom data retention", "Dedicated SLA & uptime guarantee", "On-prem deployment option", "Advanced RBAC & audit controls", "Unlimited team seats", "24/7 dedicated support"] },
              ].map((plan) => (
                <div key={plan.name} className={cn("relative flex flex-col rounded-2xl p-8", plan.highlight ? "border border-[#2DD4BF]/30 bg-[#0D1525] ring-1 ring-[#2DD4BF]/10" : "border border-white/[0.08] bg-[#0D1525]")}>
                  {plan.highlight && <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#2DD4BF] px-3 py-0.5 text-[11px] font-bold text-[#060A14]">MOST POPULAR</div>}
                  <h3 className={cn("text-sm font-semibold uppercase tracking-wide", plan.highlight ? "text-[#2DD4BF]" : "text-[#475569]")}>{plan.name}</h3>
                  <div className="mt-3 flex items-baseline gap-1"><span className="text-4xl font-bold text-white">{plan.price}</span><span className="text-sm text-[#475569]">{plan.period}</span></div>
                  <p className="mt-2 text-sm text-[#475569]">{plan.desc}</p>
                  <Link href={plan.href} className={cn("mt-5 flex h-10 w-full items-center justify-center rounded-lg text-sm font-semibold transition-colors", plan.highlight ? "bg-[#2DD4BF] text-[#060A14] hover:bg-[#5EEAD4]" : "border border-white/[0.08] text-white hover:bg-white/[0.06]")}>{plan.cta}</Link>
                  <ul className="mt-7 space-y-2.5">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-sm text-[#64748B]">
                        <Check className={cn("mt-0.5 h-4 w-4 shrink-0", plan.highlight ? "text-[#2DD4BF]" : "text-[#34D399]")} />{f}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="text-center text-3xl font-bold tracking-tight text-white">Frequently asked questions</h2>
            <div className="mt-10 divide-y divide-white/[0.06]">
              {FAQ.map((item, idx) => (
                <div key={idx} className="py-5">
                  <button type="button" onClick={() => setFaq(faq === idx ? null : idx)} className="flex w-full items-start justify-between gap-4 text-left">
                    <span className="text-base font-medium text-white">{item.q}</span>
                    <ChevronDown className={cn("mt-0.5 h-5 w-5 shrink-0 text-[#475569] transition-transform duration-200", faq === idx && "rotate-180 text-[#2DD4BF]")} />
                  </button>
                  {faq === idx && <p className="mt-3 text-sm leading-relaxed text-[#64748B]">{item.a}</p>}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-white/[0.06] bg-[#0A1020] py-20">
          <div className="mx-auto max-w-2xl px-4 text-center">
            <h2 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">Ready to unify your cloud?</h2>
            <p className="mx-auto mt-4 max-w-lg text-base text-[#475569]">Start free in 5 minutes. No agents, no write access, no credit card needed.</p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/register" className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#2DD4BF] px-7 text-base font-semibold text-[#060A14] hover:bg-[#5EEAD4]">Get started for free <ArrowRight className="h-4 w-4" /></Link>
              <Link href="/docs" className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-6 text-base font-medium text-white hover:bg-white/[0.08]">Read the docs</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.06] bg-[#060A14] py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
            <div className="col-span-2">
              <Link href="/" className="flex items-center gap-2">
                <Logo className="w-7 h-7 rounded-md" />
                <span className="text-sm font-semibold text-white">Panoptes</span>
              </Link>
              <p className="mt-3 max-w-xs text-xs leading-relaxed text-[#334155]">Unified multi-cloud control plane for AWS, GCP, Azure, and Kubernetes.</p>
              <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#34D399]"><span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />All systems operational</div>
            </div>
            {[
              { title: "Product", links: [{ l: "Inventory", h: "#features" }, { l: "FinOps Optimization", h: "#features" }, { l: "IaC Drift", h: "#features" }, { l: "Security Scans", h: "#features" }, { l: "Kubernetes", h: "#features" }, { l: "AI Copilot", h: "#features" }] },
              { title: "Developers", links: [{ l: "Documentation", h: "/docs" }, { l: "API Reference", h: "/docs" }, { l: "Quick Start", h: "/docs" }, { l: "Changelog", h: "#" }] },
              { title: "Company", links: [{ l: "Sign in", h: "/login" }, { l: "Create account", h: "/register" }, { l: "Pricing", h: "#pricing" }, { l: "Support", h: "mailto:panoptes.cloud@gmail.com" }] },
            ].map((col) => (
              <div key={col.title}>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#475569]">{col.title}</h4>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((lk) => <li key={lk.l}><Link href={lk.h} className="text-xs text-[#334155] hover:text-white">{lk.l}</Link></li>)}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.04] pt-6 text-[11px] text-[#334155]">
            <span>&copy; {new Date().getFullYear()} Panoptes Inc. All rights reserved.</span>
            <div className="flex gap-5">
              <Link href="/privacy" className="hover:text-white">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-white">Terms of Service</Link>
              <Link href="/status" className="hover:text-white">System Status</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
