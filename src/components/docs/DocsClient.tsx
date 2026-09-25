"use client";
import * as React from "react";
import Link from "next/link";
import {
  Cloud, Globe, TrendingDown, GitCompareArrows,
  ShieldCheck, Boxes, Bot, BookOpen, Zap,
  AlertTriangle, Users, Settings, Menu, X,
  ArrowRight, Search, FileSpreadsheet, Bell,
  Activity, BarChart3, Clock, PieChart, Download, CheckCircle2
} from "lucide-react";
import { cn } from "@/lib/utils";
import ProviderIcon from "@/components/ProviderIcon";

const NAV = [
  {
    group: "Getting Started",
    items: [
      { id: "what-is", label: "What is Panoptes?", icon: BookOpen },
      { id: "quickstart", label: "Quick Start", icon: Zap },
      { id: "connect-accounts", label: "Connect Cloud Accounts", icon: Cloud },
    ],
  },
  {
    group: "Core Features",
    items: [
      { id: "inventory", label: "Cloud Inventory", icon: Globe },
      { id: "billing", label: "Billing & Forecasts", icon: PieChart },
      { id: "finops", label: "FinOps & Cost Optimization", icon: TrendingDown },
      { id: "drift", label: "IaC Drift Detection", icon: GitCompareArrows },
      { id: "security", label: "Security Scanning", icon: ShieldCheck },
      { id: "kubernetes", label: "Kubernetes", icon: Boxes },
      { id: "ai-copilot", label: "AI Cloud Copilot", icon: Bot },
    ],
  },
  {
    group: "Management",
    items: [
      { id: "alerts", label: "Alerts & Anomalies", icon: Bell },
      { id: "reports", label: "Reports & Automation", icon: Clock },
      { id: "team", label: "Team & Roles", icon: Users },
      { id: "settings", label: "Settings & Security", icon: Settings },
    ],
  },
];

function Section({ id, icon: Icon, color, title, children }: {
  id: string; icon: React.ElementType; color: string; title: string; children: React.ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-20 py-10 border-b border-white/[0.06] last:border-0">
      <div className="flex items-center gap-3 mb-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ background: color + "15", border: `1px solid ${color}25` }}>
          <Icon className="h-4 w-4" style={{ color }} />
        </div>
        <h2 className="text-2xl font-bold text-white">{title}</h2>
      </div>
      <div className="space-y-5">{children}</div>
    </div>
  );
}

function Para({ children }: { children: React.ReactNode }) {
  return <p className="text-sm leading-relaxed text-[#64748B]">{children}</p>;
}

function H3({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-6 mb-3 text-base font-semibold text-white">{children}</h3>;
}

function StepCard({ n, title, desc }: { n: string; title: string; desc: string }) {
  return (
    <div className="flex gap-4 rounded-xl border border-white/[0.06] bg-[#0D1525] p-5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2DD4BF]/10 font-mono text-sm font-bold text-[#2DD4BF]">{n}</div>
      <div>
        <div className="text-sm font-semibold text-white">{title}</div>
        <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{desc}</p>
      </div>
    </div>
  );
}

function Callout({ type = "note", children }: { type?: "note" | "warn" | "tip"; children: React.ReactNode }) {
  const styles = {
    note: { border: "#38BDF8", bg: "#38BDF8", icon: "ℹ" },
    warn: { border: "#F0B429", bg: "#F0B429", icon: "⚠" },
    tip:  { border: "#34D399", bg: "#34D399", icon: "✓" },
  };
  const s = styles[type];
  return (
    <div className="flex gap-3 rounded-xl border p-4" style={{ borderColor: s.border + "30", background: s.bg + "08" }}>
      <span className="mt-0.5 text-sm font-bold" style={{ color: s.border }}>{s.icon}</span>
      <p className="text-sm leading-relaxed text-[#94A3B8]">{children}</p>
    </div>
  );
}

function ProviderStep({ provider, role, where }: { provider: "aws"|"gcp"|"azure"; role: string; where: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-white/[0.06] bg-[#0D1525] px-4 py-3">
      <ProviderIcon provider={provider} size={18} />
      <div>
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-white capitalize">{provider.toUpperCase()}</span>
          <code className="rounded bg-white/[0.06] px-1.5 text-[11px] text-[#2DD4BF]">{role}</code>
        </div>
        <p className="mt-0.5 text-xs text-[#475569]">{where}</p>
      </div>
    </div>
  );
}

function FeatureRow({ icon: Icon, color, title, desc }: { icon: React.ElementType; color: string; title: string; desc: string }) {
  return (
    <div className="flex gap-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md" style={{ background: color + "15" }}>
        <Icon className="h-3.5 w-3.5" style={{ color }} />
      </div>
      <div>
        <div className="text-sm font-medium text-white">{title}</div>
        <p className="mt-0.5 text-xs text-[#64748B]">{desc}</p>
      </div>
    </div>
  );
}

export default function DocsClient() {
  const [active, setActive] = React.useState("what-is");
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  const scrollTo = (id: string) => {
    setActive(id);
    setSidebarOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-[#060A14] text-[#E2E8F0]">
      {/* Top nav */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#060A14]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2DD4BF]/10 ring-1 ring-[#2DD4BF]/20">
              <Cloud className="h-4 w-4 text-[#2DD4BF]" strokeWidth={2} />
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-white">Panoptes</span>
            <span className="hidden text-[#475569] sm:inline">/</span>
            <span className="hidden text-[13px] font-medium text-[#94A3B8] sm:inline">Documentation</span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0D1525] px-3 py-1.5 sm:flex">
              <Search className="h-3.5 w-3.5 text-[#475569]" />
              <span className="text-[12px] text-[#475569]">Search docs...</span>
              <kbd className="rounded border border-white/[0.06] bg-white/[0.04] px-1.5 text-[10px] text-[#475569]">⌘K</kbd>
            </div>
            <Link href="/" className="text-[13px] font-medium text-[#94A3B8] hover:text-white">← Home</Link>
            <Link href="/register" className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-[#2DD4BF] px-3 py-1.5 text-[13px] font-semibold text-[#060A14] hover:bg-[#5EEAD4]">
              Get started free <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button type="button" onClick={() => setSidebarOpen(!sidebarOpen)} className="flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] hover:text-white lg:hidden">
              {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Sidebar */}
        <aside className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 border-r border-white/[0.06] bg-[#060A14] pt-16 transition-transform lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:translate-x-0 lg:overflow-y-auto",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}>
          <nav className="p-4 space-y-6">
            {NAV.map((group) => (
              <div key={group.group}>
                <p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-widest text-[#475569]">{group.group}</p>
                {group.items.map((item) => {
                  const ItemIcon = item.icon;
                  return (
                    <button key={item.id} type="button" onClick={() => scrollTo(item.id)}
                      className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors",
                        active === item.id ? "bg-[#2DD4BF]/10 text-[#2DD4BF]" : "text-[#64748B] hover:bg-white/[0.04] hover:text-white"
                      )}>
                      <ItemIcon className="h-4 w-4 shrink-0" />{item.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />}

        {/* Main content */}
        <main className="min-w-0 flex-1 py-10 lg:pl-10">

          <div className="mb-10 border-b border-white/[0.06] pb-8">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/20 bg-[#2DD4BF]/5 px-3 py-1 text-xs font-medium text-[#2DD4BF]">
              Panoptes Docs · v2.0
            </div>
            <h1 className="mt-4 text-4xl font-bold text-white">Product Documentation</h1>
            <p className="mt-3 max-w-2xl text-base text-[#64748B]">
              Learn how to connect your cloud accounts, monitor costs, detect security issues, and manage your team — all from one unified dashboard.
            </p>
          </div>

          {/* WHAT IS */}
          <Section id="what-is" icon={BookOpen} color="#2DD4BF" title="What is Panoptes?">
            <Para>
              Panoptes is a multi-cloud observability and management platform for engineering and FinOps teams. It connects to your AWS, GCP, and Azure accounts using either <strong className="text-white">read-only</strong> (monitoring) or <strong className="text-white">limited read-write</strong> (monitoring + VM actions) IAM permissions — your choice.
            </Para>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FeatureRow icon={Globe} color="#2DD4BF" title="Unified Inventory" desc="See all VMs, storage, and K8s pods across every cloud in one list" />
              <FeatureRow icon={TrendingDown} color="#F0B429" title="Cost Optimization" desc="Automatically finds idle resources and overprovisioned instances" />
              <FeatureRow icon={GitCompareArrows} color="#38BDF8" title="IaC Drift Detection" desc="Compares your live cloud against your Terraform state files" />
              <FeatureRow icon={ShieldCheck} color="#34D399" title="Security Scanning" desc="Detects public buckets, open ports, unencrypted volumes" />
              <FeatureRow icon={Boxes} color="#A78BFA" title="Kubernetes Hub" desc="Observe pods, nodes, and deployments across EKS, GKE, AKS" />
              <FeatureRow icon={Bot} color="#FB7185" title="AI Copilot" desc="Ask your cloud questions in plain English" />
            </div>
            <Callout type="note">Panoptes never auto-modifies your infrastructure. VM actions (start/stop/restart) only execute when you explicitly click the button — and only if your IAM role includes the specific action permissions listed below.</Callout>
          </Section>

          {/* QUICK START */}
          <Section id="quickstart" icon={Zap} color="#F0B429" title="Quick Start">
            <Para>Get your first cloud account connected and see live data in under 5 minutes.</Para>
            <div className="space-y-3">
              <StepCard n="1" title="Create your free account" desc="Go to panoptes.software/register — no credit card needed. Your organization workspace is created automatically." />
              <StepCard n="2" title="Connect a cloud account" desc="Go to Settings → Cloud Accounts → Add Account. Choose your provider (AWS, GCP, or Azure) and follow the IAM setup wizard." />
              <StepCard n="3" title="Wait for the first sync" desc="Panoptes fetches your resources and cost data. This takes 30–90 seconds for a typical account with 50–200 resources." />
              <StepCard n="4" title="Explore your dashboard" desc="Your Overview shows total resources, monthly spend, security score, and AI-powered cost insights right away." />
            </div>
            <Callout type="note">First sync may take up to 2 minutes for large accounts (&gt;500 resources) as all cost history is fetched.</Callout>
          </Section>

          {/* CONNECT ACCOUNTS */}
          <Section id="connect-accounts" icon={Cloud} color="#38BDF8" title="Connect Cloud Accounts">
            <Para>
              Panoptes connects to your cloud providers using IAM roles. Your credentials are encrypted at rest with AES-256 and are never logged or transmitted externally. There are two permission tiers depending on what you need:
            </Para>

            {/* Permission tier table */}
            <div className="overflow-hidden rounded-xl border border-white/[0.06]">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-white/[0.06] bg-[#111827]">
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase text-[#475569]">Mode</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase text-[#475569]">What you get</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase text-[#475569]">IAM required</th>
                </tr></thead>
                <tbody className="divide-y divide-white/[0.04]">
                  <tr className="bg-[#0D1525]">
                    <td className="px-4 py-3"><span className="rounded-full bg-[#34D399]/10 px-2.5 py-1 text-[11px] font-semibold text-[#34D399]">Observer</span></td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">Inventory, costs, security scanning, IaC drift, K8s view, AI Copilot — all read operations</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#2DD4BF]">Read-only role only</td>
                  </tr>
                  <tr className="bg-[#0D1525]">
                    <td className="px-4 py-3"><span className="rounded-full bg-[#F0B429]/10 px-2.5 py-1 text-[11px] font-semibold text-[#F0B429]">Manager</span></td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">Everything in Observer + VM start / stop / restart from the dashboard</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#2DD4BF]">Read-only + specific action permissions</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <H3>Observer mode — read-only IAM (minimum required)</H3>
            <div className="space-y-2">
              <ProviderStep provider="aws" role="SecurityAudit" where="AWS Console → IAM → Roles → Create Role → Attach SecurityAudit managed policy" />
              <ProviderStep provider="gcp" role="Viewer" where="GCP Console → IAM & Admin → IAM → Grant principal → Viewer role" />
              <ProviderStep provider="azure" role="Reader" where="Azure Portal → Subscriptions → Access Control (IAM) → Add Role Assignment → Reader" />
            </div>

            <H3>Manager mode — additional action permissions for VM control</H3>
            <Para>If you want to start, stop, or restart VMs directly from the Panoptes dashboard, add these specific action permissions on top of the read-only role:</Para>
            <div className="space-y-3">
              <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-4">
                <div className="mb-2 flex items-center gap-2"><ProviderIcon provider="aws" size={15} /><span className="text-xs font-semibold text-white">AWS — additional inline policy</span></div>
                <pre className="text-[11px] leading-relaxed text-[#64748B]">{`ec2:StartInstances\nec2:StopInstances\nec2:RebootInstances`}</pre>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-4">
                <div className="mb-2 flex items-center gap-2"><ProviderIcon provider="gcp" size={15} /><span className="text-xs font-semibold text-white">GCP — additional role</span></div>
                <pre className="text-[11px] leading-relaxed text-[#64748B]">{`roles/compute.instanceAdmin.v1\n(or custom role with compute.instances.start / stop / reset)`}</pre>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-4">
                <div className="mb-2 flex items-center gap-2"><ProviderIcon provider="azure" size={15} /><span className="text-xs font-semibold text-white">Azure — additional role</span></div>
                <pre className="text-[11px] leading-relaxed text-[#64748B]">{`Virtual Machine Contributor\n(or custom role with start / powerOff / restart actions)`}</pre>
              </div>
            </div>
            <Callout type="warn">Panoptes never auto-starts or auto-stops VMs. Actions only run when you explicitly click Start / Stop / Restart in the dashboard. Without action permissions, the buttons are still visible but will return a permission error.</Callout>

            <H3>Adding an account</H3>
            <div className="space-y-3">
              <StepCard n="1" title="Go to Settings → Cloud Accounts" desc="Click 'Add Account' in the top right corner of the Cloud Accounts page." />
              <StepCard n="2" title="Choose your provider" desc="Select AWS, GCP, or Azure. The form will show exactly which credentials are required." />
              <StepCard n="3" title="Enter your credentials" desc="For AWS: Role ARN + region. For GCP: Service Account JSON key. For Azure: Tenant ID + Client ID + Client Secret + Subscription ID." />
              <StepCard n="4" title="Verify & save" desc="Panoptes tests the connection before saving. If the credentials are wrong, you'll see a specific error message." />
            </div>
            <Callout type="warn">Never paste credentials from a production admin account. Always create a dedicated read-only IAM role specifically for Panoptes.</Callout>
          </Section>

          {/* INVENTORY */}
          <Section id="inventory" icon={Globe} color="#2DD4BF" title="Cloud Inventory">
            <Para>
              The Inventory page shows every resource across all connected accounts in a single, searchable list. Resources are synced automatically every 30 minutes, or you can trigger a manual sync anytime.
            </Para>
            <H3>What&apos;s included</H3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { p: "aws" as const, label: "EC2, RDS, S3, Lambda, ELB, EBS" },
                { p: "gcp" as const, label: "Compute Engine, Cloud SQL, GCS, GKE" },
                { p: "azure" as const, label: "VMs, Blob Storage, AKS, Azure SQL" },
                { p: "k8s" as const, label: "Pods, Deployments, Nodes, Services" },
              ].map((r) => (
                <div key={r.p} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-[#0D1525] px-3 py-2.5">
                  <ProviderIcon provider={r.p} size={16} />
                  <span className="text-xs text-[#94A3B8]">{r.label}</span>
                </div>
              ))}
            </div>
            <H3>Filtering & search</H3>
            <Para>Use the filter bar to narrow by provider, region, resource type, status (running/stopped/idle), or tag. The search box does full-text matching on resource names and IDs.</Para>
            <H3>Manual sync</H3>
            <Para>Click the sync icon next to any cloud account in Settings → Cloud Accounts to trigger an immediate refresh. Per-account syncs take 10–30 seconds.</Para>
          </Section>

          {/* BILLING */}
          <Section id="billing" icon={PieChart} color="#A78BFA" title="Billing & Forecasts">
            <Para>
              Track your cloud spend across AWS, GCP, and Azure in a unified dashboard. Panoptes breaks down costs by service, region, and custom tags.
            </Para>
            <H3>Cost by Service & Trends</H3>
            <Para>View your daily and monthly spend trends. The dashboard automatically categorizes costs (Compute, Storage, Database, Networking) so you can easily spot where your money is going.</Para>
            <H3>Predictive Forecasting</H3>
            <Para>Panoptes uses historical spend data to forecast your end-of-month bill, helping you avoid budget overruns before they happen.</Para>
            <H3>Exporting Data</H3>
            <Para>Almost all tables in Panoptes (including Billing, Resources, and Optimization) feature an "Export to Excel/CSV" button. This generates a structured, VIP-styled XML Spreadsheet ready for financial reporting.</Para>
          </Section>

          {/* FINOPS */}
          <Section id="finops" icon={TrendingDown} color="#F0B429" title="FinOps & Cost Optimization">
            <Para>
              Panoptes&apos;s FinOps engine automatically scans your cloud accounts for waste and generates actionable recommendations. No manual configuration required — it runs on every sync.
            </Para>
            <H3>Types of recommendations</H3>
            <div className="space-y-3">
              {[
                { icon: Activity, color: "#FB7185", t: "Idle VMs", d: "Instances with < 5% CPU for 7+ days. Safe to stop or resize." },
                { icon: BarChart3, color: "#F0B429", t: "Overprovisioned instances", d: "Instances consistently using < 20% of allocated memory/CPU." },
                { icon: FileSpreadsheet, color: "#38BDF8", t: "Orphaned storage", d: "Unattached EBS volumes, unused GCS buckets, empty Azure disks." },
                { icon: AlertTriangle, color: "#A78BFA", t: "Missing tags", d: "Resources without required tags (env, team, cost-center) for cost allocation." },
              ].map((r) => <FeatureRow key={r.t} icon={r.icon} color={r.color} title={r.t} desc={r.d} />)}
            </div>
            <H3>Excel FinOps report</H3>
            <Para>
              Export a board-ready Excel report from the Optimization page. The report includes color-coded severity levels, per-account cost breakdowns, and month-over-month trend charts — formatted for CFO review.
            </Para>
            <Callout type="tip">Panoptes never automatically stops or deletes resources. All recommendations are advisory — you act on them manually or approve them one by one.</Callout>
          </Section>

          {/* DRIFT */}
          <Section id="drift" icon={GitCompareArrows} color="#38BDF8" title="IaC Drift Detection">
            <Para>
              Upload your Terraform <code className="rounded bg-white/[0.06] px-1 text-[#2DD4BF]">.tfstate</code> files and Panoptes continuously compares your declared infrastructure against what&apos;s actually running in your cloud accounts.
            </Para>
            <H3>How to upload a state file</H3>
            <div className="space-y-3">
              <StepCard n="1" title="Go to IaC Drift" desc="Navigate to IaC Drift in the sidebar." />
              <StepCard n="2" title="Upload your .tfstate" desc="Click 'Upload State File' and paste or upload your terraform.tfstate JSON, or point to an S3/GCS/Azure Blob backend URL." />
              <StepCard n="3" title="Run a drift check" desc="Panoptes compares every resource in the state file against live provider data. Results show within seconds." />
            </div>
            <H3>Understanding drift results</H3>
            <Para>Each drift finding shows the resource, the field that changed, the declared vs actual value, and a suggested remediation. Severity is HIGH for security-relevant changes (e.g. security group CIDR), MEDIUM for config drift, LOW for tag/label differences.</Para>
            <Callout type="warn">Panoptes cannot auto-remediate drift — it can only show you what changed. Apply fixes through your Terraform workflow.</Callout>
          </Section>

          {/* SECURITY */}
          <Section id="security" icon={ShieldCheck} color="#34D399" title="Security Scanning">
            <Para>
              Panoptes runs automated CSPM (Cloud Security Posture Management) scans across all connected accounts. Your security score (A–F) is calculated from the severity and count of open findings.
            </Para>
            <H3>What is scanned</H3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { t: "Public S3 / GCS buckets", s: "CRITICAL" },
                { t: "Open SSH / RDP to 0.0.0.0/0", s: "CRITICAL" },
                { t: "Unencrypted EBS / disks", s: "HIGH" },
                { t: "Root account active access keys", s: "HIGH" },
                { t: "MFA not enabled on IAM users", s: "MEDIUM" },
                { t: "Resources without required tags", s: "LOW" },
              ].map((r) => (
                <div key={r.t} className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0D1525] px-3 py-2">
                  <span className="text-xs text-[#94A3B8]">{r.t}</span>
                  <span className={cn("text-[10px] font-bold", r.s === "CRITICAL" ? "text-[#FB7185]" : r.s === "HIGH" ? "text-[#F0B429]" : r.s === "MEDIUM" ? "text-[#38BDF8]" : "text-[#64748B]")}>{r.s}</span>
                </div>
              ))}
            </div>
            <H3>Security score</H3>
            <Para>Your score is calculated as: <code className="text-[#2DD4BF]">100 − (critical×10 + high×5 + medium×2 + low×0.5)</code>, capped at 0. Grade A = 90+, B = 75–89, C = 60–74, D = 45–59, F = below 45.</Para>
          </Section>

          {/* KUBERNETES */}
          <Section id="kubernetes" icon={Boxes} color="#A78BFA" title="Kubernetes">
            <Para>
              Panoptes connects to EKS, GKE, and AKS clusters via your kubeconfig. It provides a read-only view of pods, nodes, and deployments across all clusters in one place.
            </Para>
            <H3>Connecting a cluster</H3>
            <div className="space-y-3">
              <StepCard n="1" title="Go to Settings → Kubernetes Clusters" desc="Click 'Add Cluster' and choose your cluster type (EKS / GKE / AKS)." />
              <StepCard n="2" title="Paste your kubeconfig" desc="Paste the kubeconfig YAML for the cluster. Panoptes validates the format and tests the connection before saving." />
              <StepCard n="3" title="Browse pods and nodes" desc="Go to the Kubernetes page to see all pods, node pressure metrics, and deployment status in real time." />
            </div>
            <H3>Live Metrics (CPU & RAM)</H3>
            <Para>Panoptes integrates natively with your cluster's Metrics Server. You can monitor live CPU and Memory (RAM) utilization for every Node and Pod. If a node crosses 80% utilization, Panoptes flags it with a capacity warning.</Para>
            <H3>Pod logs & Scaling</H3>
            <Para>Click any pod in the Kubernetes view to tail its last 100 lines of logs directly in the browser. You can also easily Scale Up or Scale Down your Deployment replicas directly from the dashboard.</Para>
            <Callout type="note">Panoptes requires proper RBAC permissions in your kubeconfig to read metrics and scale deployments. However, it cannot exec into pods or delete core cluster workloads.</Callout>
          </Section>

          {/* AI COPILOT */}
          <Section id="ai-copilot" icon={Bot} color="#FB7185" title="AI Cloud Copilot">
            <Para>
              The AI Copilot answers natural language questions about your cloud — costs, resource counts, drift findings, and anomalies — using your own live data as context.
            </Para>
            <H3>Example questions you can ask</H3>
            <div className="space-y-2">
              {[
                "Which of my accounts had the highest cost increase this month?",
                "How many idle VMs do I have across all providers?",
                "What are my top 3 most expensive services in AWS?",
                "Are there any critical security findings I should fix today?",
                "What is my current monthly spend trend vs last month?",
              ].map((q) => (
                <div key={q} className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-[#0D1525] px-4 py-2.5">
                  <Bot className="mt-0.5 h-4 w-4 shrink-0 text-[#FB7185]" />
                  <span className="text-sm text-[#94A3B8]">{q}</span>
                </div>
              ))}
            </div>
            <H3>Privacy</H3>
            <Para>The AI analyzes only sanitized metadata from your Panoptes dashboard — resource counts, spend figures, region labels. Your raw credentials, application code, and actual cloud resource contents are never sent to the AI model.</Para>
            <Callout type="note">AI Copilot requires a Groq API key configured by your workspace admin under Settings → AI Configuration.</Callout>
          </Section>

          {/* ALERTS */}
          <Section id="alerts" icon={Bell} color="#F0B429" title="Alerts & Anomalies">
            <Para>Panoptes monitors your cloud spend and notifies you when thresholds are breached or unusual patterns are detected.</Para>
            <H3>Budget alerts</H3>
            <Para>Set a monthly spend threshold (e.g. $2,500/month). When your total cloud bill crosses that amount, you get an in-dashboard alert. You can set separate thresholds per provider.</Para>
            <H3>Anomaly detection</H3>
            <Para>Panoptes compares your current month&apos;s spend against the previous 3 months. If any service spikes more than 30% above its baseline, an anomaly finding is created automatically — no configuration needed.</Para>
            <H3>Slack & Webhook Integrations</H3>
            <Para>Receive instant notifications for high severity security drift, cost anomalies, or manual action requests. Navigate to Settings → Notifications to configure custom Slack channels or arbitrary JSON webhooks.</Para>
          </Section>

          {/* REPORTS */}
          <Section id="reports" icon={Clock} color="#38BDF8" title="Reports & Automation">
            <Para>Panoptes allows you to automate repetitive tasks and generate high-level summaries for stakeholders.</Para>
            <H3>Executive Reports</H3>
            <Para>Generate a comprehensive, board-ready executive summary encompassing your global cloud spend, security posture, and infrastructure drift. These reports can be exported to styled Excel files for offline review.</Para>
            <H3>Scheduled Jobs</H3>
            <Para>Configure recurring cron schedules to automatically trigger cloud account syncs, Kubernetes metric pulls, or security scans during off-peak hours.</Para>
          </Section>

          {/* TEAM */}
          <Section id="team" icon={Users} color="#2DD4BF" title="Team & Roles">
            <Para>Panoptes uses organization-based multi-tenancy. Every user belongs to exactly one organization and has one role.</Para>
            <H3>Roles</H3>
            <div className="overflow-hidden rounded-xl border border-white/[0.06]">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-white/[0.06] bg-[#111827]">
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase text-[#475569]">Role</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase text-[#475569]">Can do</th>
                </tr></thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {[
                    ["Owner", "Everything — billing, team management, connect/remove accounts"],
                    ["Admin", "All features except billing and removing the owner"],
                    ["Member", "View all data, trigger syncs, manage alerts and schedules"],
                    ["Viewer", "Read-only access to all dashboards — no mutations"],
                  ].map(([role, can]) => (
                    <tr key={role} className="bg-[#0D1525]">
                      <td className="px-4 py-2.5 text-[13px] font-medium text-[#2DD4BF]">{role}</td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">{can}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <H3>Inviting teammates</H3>
            <Para>Go to Settings → Team → Invite Member. Enter the email and choose a role. The invitee receives a link to register and is automatically added to your organization.</Para>
          </Section>

          {/* SETTINGS */}
          <Section id="settings" icon={Settings} color="#A78BFA" title="Settings & Security">
            <H3>Two-factor authentication (2FA)</H3>
            <Para>Enable TOTP-based 2FA from Settings → Security. Scan the QR code with any authenticator app (Google Authenticator, Authy, 1Password). Each login will require a 6-digit code.</Para>
            <H3>Password management</H3>
            <Para>Change your password from Settings → Security → Change Password. Panoptes uses bcrypt hashing — passwords are never stored in plaintext.</Para>
            <H3>Credential vault</H3>
            <Para>All cloud provider credentials are encrypted at rest with AES-256-GCM before being stored in the database. The encryption key is rotated automatically. Credentials are never returned in any API response.</Para>
            <H3>Audit Logs (SOC 2 Ready)</H3>
            <Para>Panoptes maintains a detailed, immutable audit log of all organizational activity. This includes user logins, password changes, infra state uploads, and credential modifications. Pro and Enterprise teams can export this log as CSV/Excel for compliance reporting.</Para>
            <Callout type="tip">Enable 2FA before inviting team members to ensure your organization meets SOC 2 baseline requirements.</Callout>
          </Section>

          {/* Footer CTA */}
          <div className="mt-12 rounded-2xl border border-[#2DD4BF]/20 bg-[#2DD4BF]/[0.04] p-8 text-center">
            <h3 className="text-xl font-bold text-white">Ready to get started?</h3>
            <p className="mt-2 text-sm text-[#64748B]">Connect your first cloud account in under 5 minutes. Free forever, no credit card.</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <Link href="/register" className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#060A14] hover:bg-[#5EEAD4]">
                Create free account <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/" className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] px-5 text-sm font-medium text-white hover:bg-white/[0.04]">
                Back to home
              </Link>
            </div>
          </div>

        </main>
      </div>
    </div>
  );
}
