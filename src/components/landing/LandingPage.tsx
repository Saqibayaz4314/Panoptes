"use client";
import * as React from "react";
import Link from "next/link";
import {
  ArrowRight, Check, ChevronDown, Menu, X, Lock, KeyRound, ScrollText, Users,
  Eye, ShieldCheck, GitCompareArrows, TrendingDown, Boxes, Bot, Webhook, Mail, Minus,
  Fingerprint, FileKey, GlobeLock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import Logo from "@/components/Logo";
import ProviderIcon from "@/components/ProviderIcon";
import ProductTour from "@/components/landing/ProductTour";
import Reveal from "@/components/landing/Reveal";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { getPlanLimits, planHasFeature, type FeatureKey, type PlanTier } from "@/lib/billing/entitlements";

interface LandingPageProps {
  isAuthenticated?: boolean;
  userName?: string;
  /** Section id to scroll to on mount (used by the /pricing route). */
  scrollTo?: string;
  /** Live Pro price from Stripe (server-resolved). Falls back to the billing config price. */
  proPrice?: { display: string; interval: string };
}

const SUPPORT_EMAIL = "panoptes.cloud@gmail.com";

const NAV = [
  { label: "Product", href: "#product" },
  { label: "Security", href: "#security" },
  { label: "Pricing", href: "#pricing" },
  { label: "Docs", href: "/docs" },
];

const FAQ = [
  {
    q: "What access does Panoptes need to my cloud?",
    a: "Use a dedicated credential with scoped reads for the supported compute, storage and security checks. Validate billing separately: GCP actual costs require a configured BigQuery billing export with dataset read and query-job permissions; Azure billing coverage depends on scope. The connection test does not prove every service permission. Follow the provider steps in our docs.",
  },
  {
    q: "Can Panoptes change or delete my infrastructure?",
    a: "Provider writes need additional permissions. VM controls, saved auto-stop schedules and supported remediation or Kubernetes actions can change infrastructure when those permissions are granted. Role and optional TOTP checks vary by route; not every direct action requires approval. Validate the workflow in a sandbox first.",
  },
  {
    q: "Where are my credentials stored?",
    a: "Cloud credentials are encrypted at rest with AES-256-GCM before they touch the database, and are excluded from every API response and from the data sent to the AI Copilot.",
  },
  {
    q: "What does the AI Copilot actually see?",
    a: "Your question and selected stored workspace context are sent to Groq. The context builder excludes credential fields and raw provider payloads, but includes labels and selected resource identifiers. Do not put secrets in questions or labels. Answers depend on source coverage and can be incomplete or wrong.",
  },
  {
    q: "Which Terraform setups work for drift detection?",
    a: "Upload local Terraform v4 JSON per cloud account and manually compare selected fields with a stored inventory snapshot. Remote backends and auto-reconciliation are not implemented. Compatible OpenTofu JSON may parse, but full compatibility is unverified. Confirm missing/changed results against the provider, especially for unsupported resource types.",
  },
  {
    q: "The site says Beta. What does that mean?",
    a: "Panoptes is being validated with early teams. Coverage is deliberately focused — VMs, storage, spend, selected network and bucket exposures, Terraform drift, Kubernetes — and some workflows still have known limits. We would rather tell you that now than after you sign up.",
  },
  {
    q: "Can I run it inside my own VPC?",
    a: "Deployment files and operator guidance exist. Contact us to scope a self-hosted evaluation; complete packaging, restore acceptance and any support or SLA terms need separate confirmation. Enterprise SAML/SCIM and custom roles remain in development.",
  },
];

/* ------------------------------------------------------------------ */
/* Plan data — derived from the billing entitlement matrix, so the      */
/* website can never disagree with what the console enforces.           */
/* ------------------------------------------------------------------ */

const lim = (n: number | null) => (n == null ? "Unlimited" : String(n));
const days = (n: number) => `${n} days`;

const TIER: Record<"free" | "pro" | "ent", PlanTier> = { free: "free", pro: "growth", ent: "enterprise" };
const L = { free: getPlanLimits("free"), pro: getPlanLimits("growth"), ent: getPlanLimits("enterprise") };

type Cell = boolean | string;
function feature(key: FeatureKey): { free: Cell; pro: Cell; ent: Cell } {
  return {
    free: planHasFeature(TIER.free, key),
    pro: planHasFeature(TIER.pro, key),
    ent: planHasFeature(TIER.ent, key),
  };
}

const COMPARE: { row: string; free: Cell; pro: Cell; ent: Cell }[] = [
  { row: "Multi-cloud inventory (AWS · Azure · GCP · DigitalOcean · Hetzner · Linode)", free: true, pro: true, ent: true },
  { row: "Cloud accounts", free: lim(L.free.maxCloudAccounts), pro: lim(L.pro.maxCloudAccounts), ent: lim(L.ent.maxCloudAccounts) },
  { row: "Resources tracked", free: lim(L.free.maxResources), pro: lim(L.pro.maxResources), ent: lim(L.ent.maxResources) },
  { row: "Cost analytics & anomaly detection", ...feature("cost_analytics") },
  { row: "Savings recommendations", ...feature("savings_recommendations") },
  { row: "Security scanning", ...feature("security_scanning") },
  { row: "Terraform drift detection", ...feature("iac_drift") },
  { row: "Kubernetes visibility", ...feature("kubernetes") },
  { row: "AI Copilot", ...feature("ai_copilot") },
  { row: "Slack alerts", ...feature("slack_alerts") },
  { row: "Webhook alerts", ...feature("webhook_alerts") },
  { row: "Executive report & Excel export", ...feature("executive_reports") },
  { row: "Approval workflows", ...feature("approval_workflows") },
  { row: "Team members", free: lim(L.free.maxMembers), pro: lim(L.pro.maxMembers), ent: lim(L.ent.maxMembers) },
  { row: "Audit log retention", free: days(L.free.auditLogRetentionDays), pro: days(L.pro.auditLogRetentionDays), ent: days(L.ent.auditLogRetentionDays) },
  { row: "SSO / SAML", free: false, pro: false, ent: "In development" },
];

const PLANS = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    blurb: "See everything you run, across clouds, in one inventory.",
    cta: "Start free",
    href: "/register",
    points: [
      `${lim(L.free.maxCloudAccounts)} cloud account`,
      `Up to ${L.free.maxResources} resources`,
      "Unified inventory",
      `${days(L.free.auditLogRetentionDays)} audit log`,
    ],
  },
  {
    name: "Pro",
    price: "$29",
    period: "per month",
    blurb: "Find what to fix: waste, exposure and drift — with AI to ask about it.",
    cta: "Start free, upgrade anytime",
    href: "/register",
    featured: true,
    points: [
      "Unlimited accounts & resources",
      "Cost analytics, anomalies & savings",
      "Security scans · Terraform drift · Kubernetes",
      "AI Copilot, approval workflows",
      "Slack & webhook alerts, Excel reports",
      `Up to ${lim(L.pro.maxMembers)} team members · ${days(L.pro.auditLogRetentionDays)} audit log`,
    ],
  },
  {
    name: "Enterprise",
    price: "Let’s talk",
    period: "",
    blurb: "For larger orgs with identity, retention and support requirements.",
    cta: "Contact us",
    href: `mailto:${SUPPORT_EMAIL}?subject=Panoptes%20Enterprise`,
    points: ["Everything in Pro", `Unlimited members, ${days(L.ent.auditLogRetentionDays)} audit log`, "Custom roles (in development)", "SSO / SAML (in development)"],
  },
];

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">{children}</p>;
}

function CtaLink({
  href,
  children,
  variant = "default",
  arrow = true,
  className,
}: {
  href: string;
  children: React.ReactNode;
  variant?: "default" | "outline";
  arrow?: boolean;
  className?: string;
}) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant, size: "lg" }), "group transition-all active:scale-[0.98]", className)}>
      {children}
      {arrow && <ArrowRight className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />}
    </Link>
  );
}

function SectionHeading({ id, eyebrow, title, lead }: { id: string; eyebrow: string; title: React.ReactNode; lead?: string }) {
  return (
    <div className="max-w-3xl">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 id={id} className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {lead && <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{lead}</p>}
    </div>
  );
}

const SECTION = "scroll-mt-16 py-16 sm:py-20";
const WRAP = "mx-auto max-w-6xl px-5 lg:px-8";

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function LandingPage({ isAuthenticated = false, userName, scrollTo, proPrice }: LandingPageProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const plans = PLANS.map((p) =>
    p.name === "Pro"
      ? {
          ...p,
          price: proPrice?.display ?? p.price,
          period: `per ${proPrice?.interval ?? "month"}`,
          cta: isAuthenticated ? "See plans" : `Start ${TRIAL_DAYS}-day Pro trial`,
          href: isAuthenticated ? "/plans" : "/register",
        }
      : p,
  );

  React.useEffect(() => {
    if (!scrollTo) return;
    document.getElementById(scrollTo)?.scrollIntoView({ block: "start" });
  }, [scrollTo]);

  return (
    <div className="min-h-screen overflow-x-clip bg-background font-sans text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-md focus:border focus:border-input focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        Skip to content
      </a>

      {/* ───────── Header ───────── */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className={cn(WRAP, "flex h-14 items-center justify-between")}>
          <Link href="/" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Panoptes home">
            <Logo className="h-8 w-8" />
            <span className="text-[17px] font-semibold tracking-tight">Panoptes</span>
            <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Beta</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            {NAV.map((l) => (
              <Link key={l.label} href={l.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            <ThemeToggle compact />
            {isAuthenticated ? (
              <Link href="/" className={buttonVariants({ size: "sm" })}>{userName ? `Open console, ${userName}` : "Open console"}</Link>
            ) : (
              <>
                <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>Sign in</Link>
                <Link href="/register" className={buttonVariants({ size: "sm" })}>Start free</Link>
              </>
            )}
          </div>
          <div className="flex items-center gap-1 md:hidden">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              className="flex h-11 w-11 items-center justify-center rounded-md text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div id="mobile-nav" className="border-t border-border bg-background px-5 pb-6 pt-2 md:hidden">
            {NAV.map((l) => (
              <Link key={l.label} href={l.href} onClick={() => setMobileOpen(false)} className="block border-b border-border py-3.5 text-base font-medium">
                {l.label}
              </Link>
            ))}
            <div className="mt-5 grid gap-3">
              {isAuthenticated ? (
                <CtaLink href="/">Open console</CtaLink>
              ) : (
                <>
                  <CtaLink href="/register">Start free</CtaLink>
                  <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg" })}>Sign in</Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main id="main">
        {/* ───────── Hero ───────── */}
        <section className="relative overflow-hidden pb-16 pt-14 sm:pt-20">
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div className="absolute -top-32 left-[8%] h-[26rem] w-[26rem] animate-float-slow rounded-full bg-primary/[0.07] blur-3xl" />
            <div className="absolute -top-10 right-[4%] h-[20rem] w-[20rem] animate-float-slow rounded-full bg-accent-info/[0.09] blur-3xl [animation-delay:-9s]" />
          </div>
          <div className={cn(WRAP, "relative")}>
            <Reveal>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Eyebrow>Panoptes Cloud Software · Cost · Security · Drift</Eyebrow>
                <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <ProviderIcon provider="aws" size={16} /><ProviderIcon provider="azure" size={16} /><ProviderIcon provider="gcp" size={16} /><ProviderIcon provider="digitalocean" size={16} /><ProviderIcon provider="hetzner" size={16} /><ProviderIcon provider="linode" size={16} /><ProviderIcon provider="k8s" size={16} />
                  AWS, Azure, Google Cloud, DigitalOcean, Hetzner, Linode &amp; Kubernetes
                </span>
              </div>
            </Reveal>

            <Reveal delay={80}>
              <h1 className="mt-5 max-w-4xl text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
                Stop opening six consoles to answer one question.
              </h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                Panoptes connects your AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode accounts and shows what you are spending, what is exposed to the internet, and what drifted from Terraform — in one place, for teams too small to hire a FinOps analyst.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <CtaLink href={isAuthenticated ? "/" : "/register"}>{isAuthenticated ? "Open your console" : "Start free"}</CtaLink>
                <a href="#tour" className={buttonVariants({ variant: "outline", size: "lg" })}>See it in action</a>
              </div>
            </Reveal>
            <Reveal delay={320}>
              <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                {["Free plan, no card", "Starts with read-only access", "No agents to install"].map((t) => (
                  <li key={t} className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-success" aria-hidden />{t}</li>
                ))}
              </ul>
            </Reveal>

            <Reveal variant="zoom" delay={420}>
              <div id="tour" className="mt-12 scroll-mt-20">
                <ProductTour />
              </div>
            </Reveal>
          </div>
        </section>

        {/* ───────── Who it's for ───────── */}
        <section className="border-y border-border bg-muted/40 py-12" aria-labelledby="built-for">
          <div className={cn(WRAP, "grid gap-8 lg:grid-cols-12")}>
            <Reveal className="lg:col-span-4">
              <Eyebrow>Built for</Eyebrow>
              <h2 id="built-for" className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">Small teams with a real cloud bill.</h2>
            </Reveal>
            <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-3 lg:col-span-8">
              {[
                { t: "Startups, 5–50 engineers", d: "Real cloud complexity, no dedicated FinOps or security hire." },
                { t: "DevOps & platform teams", d: "One inventory across accounts, regions, providers and clusters." },
                { t: "Agencies & consultancies", d: "Keep each client’s estate in its own tenant-isolated workspace." },
              ].map((x, i) => (
                <Reveal key={x.t} delay={i * 100}>
                  <dt className="text-base font-semibold">{x.t}</dt>
                  <dd className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{x.d}</dd>
                </Reveal>
              ))}
            </dl>
          </div>
        </section>

        {/* ───────── The questions ───────── */}
        <section id="product" className={SECTION} aria-labelledby="questions">
          <div className={WRAP}>
            <Reveal>
              <SectionHeading id="questions" eyebrow="The Monday-morning questions" title="Three questions every cloud team can’t answer fast enough." />
            </Reveal>

            <div className="mt-12 divide-y divide-border border-y border-border">
              {[
                {
                  n: "01",
                  q: "Why did the bill go up?",
                  a: "Spend is stored by provider, service and account, so a jump is traced to where it came from — a new service, a spike, or a forgotten environment. Anomalies are flagged against a baseline, and idle or oversized resources come with a monthly price tag.",
                  pts: ["Cost by provider & service, with trends", "Anomaly detection and budget alerts", "Idle, orphaned and right-size recommendations"],
                },
                {
                  n: "02",
                  q: "What is exposed to the internet?",
                  a: "Panoptes re-scans your accounts on a schedule for publicly accessible storage and security rules that leave SSH, RDP or database ports open to the world. Each finding says what is wrong and how to fix it, and re-opens itself if the problem returns.",
                  pts: ["Public buckets and open sensitive ports", "Ranked critical → low, with remediation steps", "Acknowledge, resolve, and keep an audit trail"],
                },
                {
                  n: "03",
                  q: "What changed outside Terraform?",
                  a: "Upload a Terraform state file and Panoptes compares it with what is actually running: resources nobody declared, resources that vanished, and settings that were changed by hand in a console.",
                  pts: ["Unmanaged, missing and changed resources", "Raw state encrypted at rest, never returned", "Export drift findings to Excel"],
                },
              ].map((r, i) => (
                <Reveal as="article" key={r.n} delay={i * 90} className="grid gap-5 py-10 lg:grid-cols-12 lg:gap-12">
                  <div className="lg:col-span-5">
                    <span className="font-mono text-sm text-primary">{r.n}</span>
                    <h3 className="mt-1.5 text-2xl font-semibold leading-tight tracking-tight">{r.q}</h3>
                  </div>
                  <div className="lg:col-span-7">
                    <p className="text-base leading-relaxed text-muted-foreground">{r.a}</p>
                    <ul className="mt-5 grid gap-2.5">
                      {r.pts.map((p) => (
                        <li key={p} className="flex items-start gap-3 text-[15px]">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden />{p}
                        </li>
                      ))}
                    </ul>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Capabilities ───────── */}
        <section className={cn(SECTION, "border-y border-border bg-muted/40")} aria-labelledby="capabilities">
          <div className={WRAP}>
            <Reveal>
              <SectionHeading
                id="capabilities"
                eyebrow="What’s inside"
                title="Everything you need to run a cloud without guessing."
                lead="One normalized data model underneath, so the same screen works for an EC2 instance, a Compute Engine VM, an Azure VM, a DigitalOcean Droplet and a Linode instance."
              />
            </Reveal>

            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  I: TrendingDown,
                  t: "Find the waste before the invoice does.",
                  d: "Idle VMs, orphaned volumes, oversized instances and untagged resources — each with the monthly saving attached, plus a forecast and an Excel report for whoever signs the bill.",
                  tags: ["Idle", "Orphaned", "Right-size", "Forecast"],
                },
                {
                  I: ShieldCheck,
                  t: "Close the doors you left open.",
                  d: "Public buckets and world-open SSH, RDP and database ports, found, ranked and tracked until resolved.",
                  tags: ["Critical", "High", "Medium", "Low"],
                },
                {
                  I: Boxes,
                  t: "See your clusters without kubectl.",
                  d: "Namespaces, deployments and pods across EKS, GKE and AKS — read pod logs right in the browser.",
                  tags: ["EKS", "GKE", "AKS", "Self-managed"],
                },
                {
                  I: GitCompareArrows,
                  t: "Trust your Terraform again.",
                  d: "Catch console edits and unmanaged resources before they become outages.",
                  tags: ["Unmanaged", "Missing", "Changed"],
                },
                {
                  I: Bot,
                  t: "Ask, don’t dig.",
                  d: "Plain-English questions answered from your own synced data, with the arithmetic shown — for example, “Which region costs the most?”",
                  tags: ["Synced data only", "Shows its working"],
                },
                {
                  I: Mail,
                  t: "Gets the right people the news.",
                  d: "Budget and security alerts go where your team already works, and reports go to whoever signs the bill.",
                  tags: ["Slack", "Signed webhooks", "Email", "Excel"],
                },
              ].map(({ I, t, d, tags }, i) => (
                <Reveal key={t} delay={i * 70} className="h-full">
                  <div className="group flex h-full flex-col rounded-lg border border-border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg">
                    <I className="h-5 w-5 text-primary transition-transform duration-300 group-hover:scale-110" aria-hidden />
                  <h3 className="mt-4 text-lg font-semibold leading-snug tracking-tight">{t}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{d}</p>
                  <ul className="mt-auto flex flex-wrap gap-1.5 pt-5">
                    {tags.map((tag) => (
                      <li key={tag} className="rounded border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">{tag}</li>
                    ))}
                  </ul>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Connect ───────── */}
        <section className={SECTION} aria-labelledby="connect">
          <div className={cn(WRAP, "grid gap-12 lg:grid-cols-12")}>
            <div className="lg:col-span-6">
              <Reveal>
                <Eyebrow>How it connects</Eyebrow>
                <h2 id="connect" className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Connect in minutes. No agents, no installs.</h2>
              </Reveal>
              <ol className="mt-10 space-y-8">
                {[
                  { t: "Create a read-only credential", d: "A dedicated IAM user, service account or app registration — scoped to look, not touch." },
                  { t: "Paste it into Panoptes", d: "It is tested live, then encrypted with AES-256-GCM before it is stored." },
                  { t: "Watch your estate appear", d: "Resources, storage, spend and findings are synced into one normalized view, and refreshed on a schedule." },
                ].map((s, i) => (
                  <Reveal as="li" key={s.t} delay={i * 120} className="flex gap-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted font-mono text-sm font-semibold">{i + 1}</span>
                    <div>
                      <h3 className="text-base font-semibold">{s.t}</h3>
                      <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{s.d}</p>
                    </div>
                  </Reveal>
                ))}
              </ol>
            </div>

            <Reveal variant="right" delay={150} className="lg:col-span-6">
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="border-b border-border px-5 py-3 text-xs font-medium text-muted-foreground">Permissions Panoptes asks for</div>
                {([
                  { p: "aws" as const, n: "AWS", r: ["EC2ReadOnlyAccess", "AmazonS3ReadOnlyAccess", "Cost Explorer (read)"] },
                  { p: "gcp" as const, n: "Google Cloud", r: ["Compute Viewer", "Storage Viewer", "Billing Viewer"] },
                  { p: "azure" as const, n: "Azure", r: ["Reader on the subscription"] },
                  { p: "digitalocean" as const, n: "DigitalOcean", r: ["Read personal access token"] },
                  { p: "hetzner" as const, n: "Hetzner", r: ["Read API token"] },
                  { p: "linode" as const, n: "Linode", r: ["Read API token"] },
                ]).map((x) => (
                  <div key={x.n} className="flex flex-col gap-3 border-b border-border px-5 py-4 last:border-b-0 sm:flex-row sm:items-start sm:gap-6">
                    <div className="flex w-36 shrink-0 items-center gap-2.5 text-sm font-semibold"><ProviderIcon provider={x.p} size={18} />{x.n}</div>
                    <div className="flex flex-wrap gap-2">
                      {x.r.map((role) => <span key={role} className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs">{role}</span>)}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                That is the whole list to get started. Write actions like starting or stopping a VM are optional, role-gated and audit-logged — never required for visibility.
              </p>
            </Reveal>
          </div>
        </section>

        {/* ───────── Security ───────── */}
        <section id="security" className={cn(SECTION, "border-y border-border bg-muted/40")} aria-labelledby="security-h">
          <div className={WRAP}>
            <Reveal>
              <SectionHeading id="security-h" eyebrow="Security, in plain terms" title="You are handing us cloud keys. Here is exactly what happens to them." />
            </Reveal>

            <ol className="mt-10 grid gap-3 md:grid-cols-4" aria-label="How your data flows">
              {[
                { t: "Your cloud", d: "Read-only role", I: Eye },
                { t: "Encrypted vault", d: "AES-256-GCM at rest", I: Lock },
                { t: "Synced snapshot", d: "Normalized, tenant-isolated", I: ScrollText },
                { t: "Console & Copilot", d: "Never sees credentials", I: Bot },
              ].map(({ t, d, I }, i) => (
                <Reveal as="li" key={t} delay={i * 100} className="relative rounded-lg border border-border bg-card p-5 transition-colors duration-300 hover:border-primary/40">
                  <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                  <I className="mt-3 h-5 w-5 text-primary" aria-hidden />
                  <div className="mt-3 text-base font-semibold">{t}</div>
                  <div className="mt-1 text-sm text-muted-foreground">{d}</div>
                  {i < 3 && <ArrowRight className="absolute -right-3.5 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 animate-pulse rounded-full bg-muted text-muted-foreground motion-reduce:animate-none md:block" aria-hidden />}
                </Reveal>
              ))}
            </ol>

            <div className="mt-12 grid gap-x-12 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
              {[
                { I: KeyRound, t: "Two-factor authentication", d: "TOTP 2FA for accounts, and as an extra gate on risky operations." },
                { I: Fingerprint, t: "Passkeys", d: "Sign in with your device's passkey (WebAuthn) instead of a password; TOTP stays available." },
                { I: Users, t: "Role-based access", d: "Owner, admin, member and viewer roles; viewers are read-only for everything that mutates." },
                { I: ScrollText, t: "Audit log", d: "Sensitive actions are recorded — who, what and when — and exportable." },
                { I: ShieldCheck, t: "Brute-force protection", d: "Login rate limiting and account lockout, same-origin checks on every mutating route." },
                { I: GlobeLock, t: "IP allowlist", d: "Owners can restrict organization sign-in to approved IP ranges, with a lockout-risk guard on changes." },
                { I: FileKey, t: "Scoped API keys", d: "Read-only server keys for a limited set of endpoints, revocable and audit-logged." },
                { I: Lock, t: "Organization scope", d: "Session and membership checks scope supported data access. Automated tests do not replace full tenant-boundary and provider acceptance checks." },
                { I: Webhook, t: "Signed webhooks", d: "Outbound webhooks carry an HMAC signature so receivers can verify them." },
              ].map(({ I, t, d }, i) => (
                <Reveal key={t} delay={(i % 3) * 80} className="flex gap-4">
                  <I className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <div>
                    <h3 className="text-base font-semibold">{t}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{d}</p>
                  </div>
                </Reveal>
              ))}
            </div>

            <Reveal className="mt-12 rounded-lg border border-warning-border bg-warning-muted p-5 sm:p-6">
              <h3 className="text-base font-semibold text-warning">What we do not claim</h3>
              <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-foreground/80">
                Panoptes is in beta. It is not a compliance certification, a full CSPM or a SIEM, and we have not published third-party audit reports yet. Its security checks cover selected storage and network exposures — useful, but not every risk in your cloud.
              </p>
            </Reveal>
          </div>
        </section>

        {/* ───────── Pricing ───────── */}
        <section id="pricing" className={SECTION} aria-labelledby="pricing-h">
          <div className={WRAP}>
            <Reveal>
              <SectionHeading id="pricing-h" eyebrow="Pricing" title="Free shows you what you have. Pro tells you what to fix." />
            </Reveal>

            <div className="mt-10 grid items-stretch gap-4 lg:grid-cols-3">
              {plans.map((p, i) => (
                <Reveal key={p.name} delay={i * 120} className="h-full">
                <div
                  className={cn(
                    "flex h-full flex-col rounded-lg border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg sm:p-8",
                    p.featured ? "border-primary ring-1 ring-primary" : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold">{p.name}</h3>
                    {p.featured && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">Most teams pick this</span>}
                  </div>
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-4xl font-semibold tracking-tight">{p.price}</span>
                    {p.period && <span className="text-sm text-muted-foreground">{p.period}</span>}
                  </div>
                  <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{p.blurb}</p>
                  <ul className="mt-6 space-y-2.5">
                    {p.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-3 text-[15px]">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />{pt}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-8">
                    <Link
                      href={p.href}
                      className={cn(buttonVariants({ variant: p.featured ? "default" : "outline", size: "lg" }), "w-full")}
                    >
                      {p.cta}
                    </Link>
                    {p.featured && !isAuthenticated && (
                      <p className="mt-3 text-center text-sm text-muted-foreground">No credit card. Moves to Free if you don’t subscribe.</p>
                    )}
                  </div>
                </div>
                </Reveal>
              ))}
            </div>

            {/* comparison */}
            <div className="mt-16">
              <h3 className="text-2xl font-semibold tracking-tight">What each plan unlocks</h3>
              <Reveal delay={80}>
              <div className="relative mt-5 overflow-x-auto rounded-lg border border-border bg-card">
                <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
                  <caption className="sr-only">Plan comparison</caption>
                  <thead>
                    <tr className="border-b border-border text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <th scope="col" className="sticky left-0 bg-card px-5 py-3.5">Feature</th>
                      <th scope="col" className="px-5 py-3.5">Free</th>
                      <th scope="col" className="bg-primary/5 px-5 py-3.5 text-primary">Pro</th>
                      <th scope="col" className="px-5 py-3.5">Enterprise</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COMPARE.map((r) => (
                      <tr key={r.row} className="border-b border-border last:border-b-0">
                        <th scope="row" className="sticky left-0 min-w-[11rem] bg-card px-5 py-3 font-medium">{r.row}</th>
                        {([r.free, r.pro, r.ent] as Cell[]).map((c, i) => (
                          <td key={i} className={cn("px-5 py-3", i === 1 && "bg-primary/5")}>
                            {c === true ? <><Check className="h-4 w-4 text-success" aria-hidden /><span className="sr-only">Included</span></>
                              : c === false ? <><Minus className="h-4 w-4 text-muted-foreground" aria-hidden /><span className="sr-only">Not included</span></>
                              : <span className={cn(c === "In development" && "text-muted-foreground")}>{c}</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </Reveal>
              <p className="mt-3 text-sm text-muted-foreground">Billing is handled in the console. Prices in USD. Limits shown here come from the same plan configuration the console enforces.</p>
            </div>
          </div>
        </section>

        {/* ───────── FAQ ───────── */}
        <section id="faq" className={cn(SECTION, "border-t border-border bg-muted/40")} aria-labelledby="faq-h">
          <div className={cn(WRAP, "grid gap-10 lg:grid-cols-12")}>
            <Reveal className="lg:col-span-4">
              <Eyebrow>Before you sign up</Eyebrow>
              <h2 id="faq-h" className="mt-3 text-balance text-3xl font-semibold tracking-tight">The questions security teams ask first.</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
                Something missing? Email <a className="font-medium text-primary underline-offset-4 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> — a person answers.
              </p>
            </Reveal>
            <div className="lg:col-span-8">
              {FAQ.map((item, i) => (
                <Reveal key={item.q} delay={i * 60}>
                <details className="group border-b border-border first:border-t">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-6 py-5 text-left text-base font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <ChevronDown className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                  </summary>
                  <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 ease-out group-open:grid-rows-[1fr] motion-reduce:transition-none">
                    <div className="overflow-hidden">
                      <p className="max-w-3xl pb-5 text-[15px] leading-relaxed text-muted-foreground">{item.a}</p>
                    </div>
                  </div>
                </details>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Final CTA ───────── */}
        <section className="py-16 sm:py-20" aria-labelledby="final-cta">
          <div className={WRAP}>
            <Reveal variant="zoom" className="flex flex-col gap-8 rounded-lg border border-border bg-card p-8 sm:p-10 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <h2 id="final-cta" className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">See your whole cloud today, not after the next invoice.</h2>
                <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                  Connect one account with scoped credentials, run a sync and verify a known resource. Setup time depends on your provider and permissions. The initial trial does not require a payment card.
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col lg:items-stretch">
                <CtaLink href={isAuthenticated ? "/" : "/register"}>{isAuthenticated ? "Open your console" : "Create a free account"}</CtaLink>
                <Link href="/docs" className={buttonVariants({ variant: "outline", size: "lg" })}>Read the docs first</Link>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      {/* ───────── Footer ───────── */}
      <footer className="border-t border-border bg-background pb-10 pt-12">
        <div className={WRAP}>
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-5">
              <Link href="/" className="flex items-center gap-2.5" aria-label="Panoptes home">
                <Logo className="h-8 w-8" />
                <span className="text-[17px] font-semibold tracking-tight">Panoptes</span>
              </Link>
              <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-muted-foreground">One calm view of your AWS, Azure, Google Cloud, DigitalOcean, Hetzner, Linode and Kubernetes — spend, exposure and drift.</p>
            </div>
            <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
              {[
                { title: "Product", links: [{ l: "Overview", h: "#product" }, { l: "Security", h: "#security" }, { l: "Pricing", h: "#pricing" }, { l: "FAQ", h: "#faq" }] },
                { title: "Developers", links: [{ l: "Documentation", h: "/docs" }] },
                { title: "Company", links: [{ l: "Sign in", h: "/login" }, { l: "Create account", h: "/register" }, { l: "Contact", h: `mailto:${SUPPORT_EMAIL}` }] },
              ].map((col) => (
                <div key={col.title}>
                  <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{col.title}</h2>
                  <ul className="mt-4 space-y-2.5">
                    {col.links.map((lk) => (
                      <li key={lk.l}><Link href={lk.h} className="text-[15px] text-foreground/90 hover:text-primary">{lk.l}</Link></li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-sm text-muted-foreground">
            <span>&copy; {new Date().getFullYear()} Panoptes. All rights reserved.</span>
            <div className="flex gap-6">
              <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
              <Link href="/terms" className="hover:text-foreground">Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
