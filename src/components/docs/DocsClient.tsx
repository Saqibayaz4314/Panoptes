"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Info, Lightbulb, Link2, Menu, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import Logo from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { buttonVariants } from "@/components/ui/button";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { getPlanLimits } from "@/lib/billing/entitlements";

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

interface NavItem {
  id: string;
  label: string;
  keywords?: string;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Getting started",
    items: [
      { id: "overview", label: "Overview", keywords: "what is panoptes introduction" },
      { id: "quickstart", label: "Quick start", keywords: "first account sync register" },
      { id: "connect-accounts", label: "Connect cloud accounts", keywords: "aws gcp azure iam credentials read-only permissions" },
      { id: "cli", label: "CLI quick start", keywords: "pnpt terminal install login session commands api" },
      { id: "troubleshooting", label: "Troubleshooting", keywords: "missing errors stale empty sync costs denied 401 402 403 429" },
    ],
  },
  {
    group: "Features",
    items: [
      { id: "inventory", label: "Inventory", keywords: "vms storage resources filter export" },
      { id: "cost", label: "Cost analysis", keywords: "billing spend forecast trend service" },
      { id: "anomalies", label: "Cost anomalies", keywords: "spike baseline threshold" },
      { id: "savings", label: "Savings recommendations", keywords: "idle right-size tags optimization finops" },
      { id: "security", label: "Security scanning", keywords: "public bucket ssh rdp ports findings severity" },
      { id: "drift", label: "Terraform drift", keywords: "tfstate unmanaged missing changed iac" },
      { id: "kubernetes", label: "Kubernetes", keywords: "cluster pods nodes kubeconfig logs eks gke aks" },
      { id: "copilot", label: "AI Copilot", keywords: "ai questions groq" },
    ],
  },
  {
    group: "Operations",
    items: [
      { id: "alerts", label: "Alerts and notifications", keywords: "budget slack webhook retries" },
      { id: "approvals", label: "Approvals", keywords: "action requests remediation" },
      { id: "reports", label: "Reports and sharing", keywords: "excel pdf export summary scheduled email share links" },
    ],
  },
  {
    group: "Organization",
    items: [
      { id: "team", label: "Team and roles", keywords: "owner admin member viewer invite" },
      { id: "organizations", label: "Organizations and sessions", keywords: "switch membership transfer owner revoke logout devices sessions" },
      { id: "account-security", label: "Account security", keywords: "2fa totp password encryption audit log" },
      { id: "plans", label: "Plans and limits", keywords: "free pro enterprise trial retention" },
    ],
  },
];

const ALL_IDS = NAV.flatMap((g) => g.items.map((i) => i.id));

/* ------------------------------------------------------------------ */
/* Content building blocks                                             */
/* ------------------------------------------------------------------ */

const SectionContext = React.createContext("");

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function AnchorLink({ id, label }: { id: string; label: string }) {
  return (
    <a
      href={`#${id}`}
      aria-label={`Link to ${label}`}
      className="ml-2 inline-flex align-middle text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
    >
      <Link2 className="h-4 w-4" aria-hidden />
    </a>
  );
}

function Section({ id, title, lead, children }: { id: string; title: string; lead?: string; children: React.ReactNode }) {
  return (
    <section id={id} data-doc-section className="scroll-mt-24 border-t border-border pt-12 first:border-t-0 first:pt-0">
      <SectionContext.Provider value={id}>
        <h2 id={`${id}-heading`} data-spy className="group scroll-mt-24 text-[26px] font-semibold leading-tight tracking-tight">
          {title}
          <AnchorLink id={id} label={title} />
        </h2>
        {lead && <p className="mt-3 text-lg leading-8 text-muted-foreground">{lead}</p>}
        <div className="mt-6 space-y-5">{children}</div>
      </SectionContext.Provider>
    </section>
  );
}

function H3({ children }: { children: string }) {
  const section = React.useContext(SectionContext);
  const id = `${section}-${slug(children)}`;
  return (
    <h3 id={id} data-spy data-label={children} className="group scroll-mt-24 pt-4 text-lg font-semibold tracking-tight">
      {children}
      <AnchorLink id={id} label={children} />
    </h3>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-[15px] leading-7 text-foreground/85">{children}</p>;
}

function C({ children }: { children: React.ReactNode }) {
  return <code className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">{children}</code>;
}

function UL({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 text-[15px] leading-7 text-foreground/85 marker:text-muted-foreground">{children}</ul>;
}

function Steps({ items }: { items: { title: string; body: React.ReactNode }[] }) {
  return (
    <ol className="space-y-5">
      {items.map((s, i) => (
        <li key={s.title} className="flex gap-4">
          <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold">
            {i + 1}
          </span>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold leading-7">{s.title}</div>
            <div className="text-[15px] leading-7 text-foreground/85">{s.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Callout({ type = "note", title, children }: { type?: "note" | "warning" | "tip"; title?: string; children: React.ReactNode }) {
  const map = {
    note: { box: "border-info-border bg-info-muted", ink: "text-info", Icon: Info, label: "Note" },
    warning: { box: "border-warning-border bg-warning-muted", ink: "text-warning", Icon: AlertTriangle, label: "Warning" },
    tip: { box: "border-success-border bg-success-muted", ink: "text-success", Icon: Lightbulb, label: "Tip" },
  } as const;
  const s = map[type];
  return (
    <aside className={cn("flex gap-3 rounded-md border px-4 py-3.5", s.box)}>
      <s.Icon className={cn("mt-1 h-4 w-4 shrink-0", s.ink)} aria-hidden />
      <div className="min-w-0 text-[15px] leading-7 text-foreground/90">
        <span className={cn("font-semibold", s.ink)}>{title ?? s.label}. </span>
        {children}
      </div>
    </aside>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[480px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/60">
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-b-0 align-top">
              {r.map((cell, j) => (
                <td key={j} className={cn("px-4 py-3 text-[14px] leading-6", j === 0 ? "whitespace-nowrap font-medium" : "text-foreground/85")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Code({ title, children }: { title?: string; children: string }) {
  const [copied, setCopied] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>();
  React.useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(children);
      setCopied(true);
      setFailed(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch { setFailed(true); }
  }
  return (
    <figure className="overflow-hidden rounded-md border border-border bg-muted/40">
      <figcaption className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground">
        <span>{title ?? "Example"}</span>
        <button type="button" onClick={() => void copy()} aria-label={`Copy ${title ?? "example"}`} className="inline-flex items-center gap-1 rounded px-2 py-1 text-primary focus-visible:ring-2 focus-visible:ring-ring">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}</button>
      </figcaption>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[13px] leading-6 text-foreground">{children}</pre>
      {failed && <p role="status" className="px-4 pb-3 text-sm text-warning">Clipboard unavailable. Select and copy the example manually.</p>}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const PLAN_LIMITS = {
  free: getPlanLimits("free"),
  pro: getPlanLimits("growth"),
  ent: getPlanLimits("enterprise"),
};
const lim = (n: number | null) => (n == null ? "Unlimited" : String(n));

export default function DocsClient() {
  const [active, setActive] = React.useState<string>("overview");
  const [activeHeading, setActiveHeading] = React.useState<string>("");
  const [toc, setToc] = React.useState<{ id: string; label: string }[]>([]);
  const [drawer, setDrawer] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const searchRef = React.useRef<HTMLInputElement>(null);
  const mainRef = React.useRef<HTMLElement>(null);

  /* Ctrl/⌘ K focuses the sidebar search. */
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDrawer(true);
        window.setTimeout(() => searchRef.current?.focus(), 30);
      }
      if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* Scroll-spy over headings; the section of the heading in view is "active". */
  React.useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    const heads = Array.from(root.querySelectorAll<HTMLElement>("[data-spy]"));
    let frame: number | null = null;
    const update = () => {
      frame = null;
      let current = heads[0];
      for (const heading of heads) {
        if (heading.getBoundingClientRect().top <= 200) current = heading;
        else break;
      }
      if (current) {
        setActiveHeading(current.id);
        const section = current.closest("[data-doc-section]");
        if (section?.id) setActive(section.id);
      }
    };
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(update); };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  /* "On this page" = the sub-headings of the active section. */
  React.useEffect(() => {
    const sec = document.getElementById(active);
    const items = sec ? Array.from(sec.querySelectorAll<HTMLElement>("h3[id]")).map((h) => ({ id: h.id, label: h.dataset.label ?? h.textContent ?? "" })) : [];
    setToc(items);
  }, [active]);

  /* Deep links work on first load, same-page hash changes and history navigation. */
  React.useEffect(() => {
    let frame: number | null = null;
    const followHash = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      if (!target) return;
      const section = target.closest("[data-doc-section]");
      if (section?.id) setActive(section.id);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => target.scrollIntoView({ behavior: "auto" }));
    };
    const initial = window.setTimeout(followHash, 50);
    window.addEventListener("hashchange", followHash);
    window.addEventListener("popstate", followHash);
    return () => {
      window.clearTimeout(initial);
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", followHash);
      window.removeEventListener("popstate", followHash);
    };
  }, []);

  const go = (id: string) => {
    setDrawer(false);
    setActive(id);
    window.history.replaceState(null, "", `#${id}`);
    document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const q = query.trim().toLowerCase();
  const groups = NAV.map((g) => ({
    ...g,
    items: q ? g.items.filter((i) => `${i.label} ${i.keywords ?? ""}`.toLowerCase().includes(q)) : g.items,
  })).filter((g) => g.items.length > 0);

  const index = ALL_IDS.indexOf(active);
  const prev = index > 0 ? NAV.flatMap((g) => g.items)[index - 1] : null;
  const next = index >= 0 && index < ALL_IDS.length - 1 ? NAV.flatMap((g) => g.items)[index + 1] : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a href="#docs-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:border focus:border-input focus:bg-card focus:px-3 focus:py-2 focus:text-sm">
        Skip to content
      </a>

      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 max-w-[88rem] items-center gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setDrawer((v) => !v)}
            aria-label={drawer ? "Close navigation" : "Open navigation"}
            aria-expanded={drawer}
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            {drawer ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <Link href="/" className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Panoptes home">
            <Logo className="h-7 w-7" />
            <span className="text-[16px] font-semibold tracking-tight">Panoptes</span>
          </Link>
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <span className="hidden text-sm font-medium text-muted-foreground sm:block">Documentation</span>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle compact />
            <Link href="/login" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden sm:inline-flex")}>Sign in</Link>
            <Link href="/register" className={buttonVariants({ size: "sm" })}>Start free</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[88rem] px-4 sm:px-6">
        {/* Sidebar */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 w-72 overflow-y-auto border-r border-border bg-background px-4 pb-10 pt-20 transition-transform motion-reduce:transition-none",
            "lg:sticky lg:top-14 lg:z-0 lg:h-[calc(100vh-3.5rem)] lg:w-64 lg:shrink-0 lg:translate-x-0 lg:border-r-0 lg:px-0 lg:pb-12 lg:pr-6 lg:pt-8",
            drawer ? "visible translate-x-0" : "invisible -translate-x-full lg:visible",
          )}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter topics"
              aria-label="Filter documentation topics"
              className="h-9 w-full rounded-md border border-input bg-control pl-8 pr-12 text-sm text-control-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground sm:inline">Ctrl K</kbd>
          </div>

          <nav aria-label="Documentation" className="mt-6 space-y-6">
            {groups.map((g) => (
              <div key={g.group}>
                <p className="mb-1.5 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.group}</p>
                <ul>
                  {g.items.map((item) => {
                    const on = active === item.id;
                    return (
                      <li key={item.id}>
                        <a
                          href={`#${item.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            go(item.id);
                          }}
                          aria-current={on ? "location" : undefined}
                          className={cn(
                            "block border-l-2 py-1.5 pl-3 text-[14px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                            on ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                          )}
                        >
                          {item.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {groups.length === 0 && <p className="px-3 text-sm text-muted-foreground">No topic matches “{query}”.</p>}
          </nav>
        </aside>
        {drawer && <div className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" onClick={() => setDrawer(false)} aria-hidden />}

        {/* Content */}
        <main id="docs-main" ref={mainRef} className="min-w-0 flex-1 px-0 py-10 lg:px-12 lg:py-12">
          <div className="mx-auto max-w-3xl">
            <header className="mb-12">
              <p className="text-sm font-medium text-primary">Documentation</p>
              <h1 className="mt-2 text-4xl font-semibold tracking-tight">Panoptes documentation</h1>
              <p className="mt-4 text-lg leading-8 text-muted-foreground">
                Connect your cloud accounts, understand spend and findings, and manage your Panoptes workspace with your team.
              </p>
              <p className="mt-3 text-sm text-muted-foreground">Last updated 27 October 2026. Panoptes is in beta; feature access depends on your plan and the release available to your workspace.</p>
            </header>

            <div className="space-y-14">
              {/* ───────────── Overview ───────────── */}
              <Section id="overview" title="Overview" lead="Panoptes gives engineering teams one view of what they run, what it costs and what is exposed, across AWS, Azure, Google Cloud, DigitalOcean, Hetzner, Linode and Kubernetes.">
                <P>
                  Start by connecting a dedicated cloud identity with <strong>read-only</strong> permissions. Panoptes periodically syncs supported resources, spend and findings into your workspace. Check the last sync time before making decisions; dashboard data is a snapshot rather than a continuous live feed.
                </P>
                <H3>What you can do</H3>
                <UL>
                  <li><strong>Inventory</strong> — VMs, storage and Kubernetes workloads from every connected account in one filterable list.</li>
                  <li><strong>Cost</strong> — spend by provider and service, a six-month trend, a month-end forecast and anomaly detection.</li>
                  <li><strong>Savings</strong> — VMs to review for possible savings, right-sizing candidates and resources missing required tags.</li>
                  <li><strong>Security</strong> — public storage and sensitive ports open to the internet, ranked by severity.</li>
                  <li><strong>Terraform drift</strong> — resources created, removed or changed outside Terraform.</li>
                  <li><strong>AI Copilot</strong> — plain-English questions answered from your synced data.</li>
                </UL>
                <Callout type="note" title="Beta">
                  Panoptes is in beta. Coverage is deliberately focused and some workflows have known limits; each section below says what is and is not covered.
                </Callout>
                <Callout type="warning" title="Changes to your cloud">
                  Read-only credentials cannot perform provider writes. With scoped write credentials, VM controls, configured auto-stop schedules and approved remediation can change infrastructure. Some actions can run later through the scheduler. The Approvals queue covers requests submitted to it; direct controls and saved schedules have separate permissions.
                </Callout>
              </Section>

              {/* ───────────── Quick start ───────────── */}
              <Section id="quickstart" title="Quick start" lead="Connect one account, sync it and verify a known resource.">
                <Steps
                  items={[
                    { title: "Create an account", body: <>Register at <Link href="/register" className="text-primary underline-offset-4 hover:underline">/register</Link>. A workspace is created for you. Open Plans to check your trial, current plan and limits. A Free account does not require a payment card.</> },
                    { title: "Connect a cloud account", body: <>Open <strong>Settings → Connected cloud accounts → Connect account</strong>, choose a provider and paste read-only credentials. They are tested before they are saved.</> },
                    { title: "Run and verify the first sync", body: <>Use <strong>Sync now</strong> for the account. Check its result and last successful sync. Duration varies with size, permissions and provider response times; a connection test is not a complete inventory or billing check.</> },
                    { title: "Verify a known resource", body: <>Open <strong>Virtual machines</strong> or <strong>Storage</strong> and compare one resource with the provider console. Review Overview → Needs attention next. Empty data does not establish complete coverage.</> },
                  ]}
                />
              </Section>

              {/* ───────────── Connect accounts ───────────── */}
              <Section id="connect-accounts" title="Connect cloud accounts" lead="Create a dedicated, read-only credential for Panoptes in each cloud.">
                <P>Cloud credential fields are encrypted with AES-256-GCM before storage and are excluded from normal customer responses and Copilot context. Enter them only in the connection form.</P>
                <H3>Permissions by provider</H3>
                <Table
                  head={["Provider", "Credential", "Discovery and billing permissions"]}
                  rows={[
                    ["AWS", "Access key ID and secret access key", <>Administrator-reviewed EC2 discovery, S3 inventory/policy reads and Cost Explorer permissions. Role ARN/AssumeRole connection is not available in this beta.</>],
                    ["Google Cloud", "Service account JSON key, optional project ID", <>Compute/storage/policy reads for the project. Actual costs use a Standard or Detailed BigQuery billing export, with Data Viewer on its dataset/table and Job User on the query project.</>],
                    ["Azure", "Tenant ID, client ID, client secret value, subscription ID", <>Scoped resource reads. Validate Consumption/billing access separately; Reader does not prove access to every billing scope.</>],
                    ["DigitalOcean", "Personal access token", <>Droplet and volume reads. Costs come from the account invoice list (USD); grants that hide invoices remove cost data.</>],
                    ["Hetzner", "API token", <>Server and volume reads. Hetzner has no billing API, so its spend is not collected and totals state that they exclude it.</>],
                    ["Linode", "API token", <>Instance and volume reads. Costs come from account invoice items aggregated per service and month (USD).</>],
                  ]}
                />
                <Steps items={[
                  { title: "Prepare credentials", body: "Ask the cloud administrator for a dedicated identity with the required scope. Keep key files private; never use a root identity or a broadly privileged production administrator." },
                  { title: "Enter the actual form fields", body: <>In <strong>Settings → Connected cloud accounts → Connect account</strong>, choose a provider and label. For GCP paste the complete JSON key; for Azure use the secret value rather than its identifier; for DigitalOcean, Hetzner and Linode paste the API token.</> },
                  { title: "Test the selected workflow", body: "Save after the connection check succeeds, run Sync now and compare a known resource. In the account row, open View collection details when Collection has gaps appears. Failed or incomplete inventory reads retain previous records, which may be stale. GCP billing needs the export table and location described below; review billing collection details separately. Test security and write workflows independently. Use re-authentication after credential rotation or expiry." },
                ]} />
                <Callout title="Credential handling">Keys reach the Panoptes backend and are encrypted before storage. This is not a promise that credentials stay inside your environment. Permissions must match the particular provider calls you use.</Callout>
                <H3>Google Cloud actual costs</H3>
                <Steps items={[
                  { title: "Enable the export in Google Cloud", body: <>In <strong>Billing → Billing export → BigQuery export</strong>, enable Standard usage cost or Detailed usage cost and select a dataset. Wait for Google to populate the export table. FOCUS exports are not supported by this importer.</> },
                  { title: "Grant access to the Panoptes service account", body: <>Enable the BigQuery API. Grant <C>roles/bigquery.dataViewer</C> on the export dataset/table and <C>roles/bigquery.jobUser</C> on the project that will run queries. Your administrator enables the export; Panoptes only reads it.</> },
                  { title: "Add the export configuration", body: <>In the GCP connection form, enter <strong>Billing export table</strong> as project.dataset.table and the exact <strong>Billing export location</strong>, such as US, EU or us-central1. The optional query project defaults to the table’s project. The connected Project ID selects whose charges are imported; a billing account ID is only an optional filter. Re-enter export fields when replacing credentials.</> },
                  { title: "Sync and compare", body: <>Select <strong>Sync now</strong>, inspect collection details, then open <strong>Cost analysis</strong>. Compare the same project, UTC usage month and after-credit costs with Google Billing. Repeated imports update the stored service/month totals. No results, permission errors and delayed exports are reported separately.</> },
                ]} />
                <Callout title="GCP billing scope and query charges">The import reads up to six calendar months available in the export, including the current partial month. It includes credits and project-attributed adjustments, converting each row to USD with Google’s exported exchange rate. Account-wide charges without a project are excluded. Exported usage-month totals may differ from invoice-month totals and can change with late usage. BigQuery storage/query charges can apply in your Google project; each import has a 1 GiB query limit. This limit is not a monthly spending cap. See Google’s <a href="https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-setup" target="_blank" rel="noopener noreferrer" className="text-primary underline">export setup guide</a>.</Callout>
                <H3>Optional write permissions</H3>
                <P>Start, stop and restart actions on VMs need extra permissions on the same credential. They are optional and never required for visibility.</P>
                <Code title="AWS — additional IAM actions">{`ec2:StartInstances\nec2:StopInstances\nec2:RebootInstances`}</Code>
                <Table
                  head={["Provider", "Additional role"]}
                  rows={[
                    ["Google Cloud", <><C>roles/compute.instanceAdmin.v1</C>, or a custom role with start, stop and reset permissions</>],
                    ["Azure", "Virtual Machine Contributor, or a custom role with start, power off and restart actions"],
                    ["DigitalOcean", "A token with write scope so droplets can be powered on, off, rebooted or resized"],
                    ["Hetzner", "A read-write token so servers can be powered on, shut down, rebooted or resized"],
                    ["Linode", "A token with write scope so instances can be booted, shut down or resized"],
                  ]}
                />
                <Callout type="warning" title="Use a dedicated credential">
                  Never paste credentials from a production admin account. Create a credential used only by Panoptes so it can be rotated or revoked on its own.
                </Callout>
                <H3>Product demos</H3>
                <P>For a guided product demo, contact <a href="mailto:panoptes.cloud@gmail.com" className="text-primary underline">our team</a>. Any data labelled demo is illustrative and should not be used for billing or infrastructure decisions.</P>
              </Section>

              <Section id="cli" title="Panoptes CLI" lead="An optional terminal client for your hosted Panoptes account.">
                <P>The web dashboard works without a CLI installation. If you prefer terminal workflows, install the official <a href="https://www.npmjs.com/package/panoptes-cli" target="_blank" rel="noreferrer" className="text-primary underline">panoptes-cli package</a>. You need Node.js 22 or newer, a Panoptes account and the appropriate plan and role.</P>
                <Steps items={[
                  { title: "Install the official client", body: "Install panoptes-cli with npm, then check the installed version using pnpt -v." },
                  { title: "Sign in to Panoptes", body: "Run pnpt login. The client connects to the hosted Panoptes service and asks for your email and password. Password input is hidden. Google-only sign-in is not supported by this CLI; use the web dashboard for that account." },
                  { title: "Check your workspace", body: "Run pnpt whoami and pnpt status, then start with read-only commands. Resource IDs come from Panoptes list output. Your subscription, team role and enabled two-factor checks also apply in the CLI." },
                ]} />
                <Code title="Install and sign in to the Panoptes CLI">{`npm install -g panoptes-cli
pnpt -v
pnpt login
pnpt whoami
pnpt status`}</Code>
                <Code title="Read-only CLI examples">{`pnpt vm list
pnpt aws vm list --region us-east-1
pnpt digitalocean vm list
pnpt security findings --severity critical
pnpt approvals list
pnpt --help`}</Code>
                <Callout title="Version compatibility">The public release checked for this guide is 0.1.1. Use <C>pnpt COMMAND --help</C> to confirm commands available in your installed version. Newer client releases add DigitalOcean/Hetzner/Linode provider prefixes and api-keys, ip-allowlist, promo-links and passkeys commands; until your client is updated, those workflows are available in the web dashboard.</Callout>
                <P>Keep the CLI session files private and run <C>pnpt logout</C> on shared devices. Passwords are not saved by the client. If a write times out, check the dashboard and audit log before retrying; the operation may already have been accepted.</P>
              </Section>

              <Section id="troubleshooting" title="Troubleshooting" lead="Separate access errors, stale observations and missing provider coverage.">
                <Table head={["Symptom", "Next check"]} rows={[
                  ["No resources or old state", "Check filters, account status, collection details and last sync time. A partial scan retains previous records; it does not prove they still exist. For AWS, a basic connection check can pass while ec2:DescribeInstances is denied. Allow that read operation in the intended regions and check organization restrictions. Run Sync now and compare a known item in the provider console."],
                  ["No GCP cost", "Configure a Standard/Detailed BigQuery export table and exact location. Check Data Viewer and Job User access, query-project API enablement, the connected project ID and export delay. A billing account ID alone is insufficient. Missing records do not prove zero spend."],
                  ["Azure cost missing", "Verify your subscription's supported Consumption/billing scope with the administrator. Resource reads and billing access differ."],
                  ["401 / 402 / 403 / 429", "Sign in for 401; inspect trial/plan access for 402; check role, ownership and TOTP for 403; wait before retrying 429."],
                  ["AI, email or scheduled job unavailable", "Check your plan and the delivery/status message, then contact Panoptes support with the time and affected workflow. A failed or skipped delivery does not mean the message was sent."],
                ]} />
                <P>Report the screen, time, provider and sanitized error to <a href="mailto:panoptes.cloud@gmail.com" className="text-primary underline">panoptes.cloud@gmail.com</a>. Remove passwords, keys, cookies, raw state and kubeconfigs.</P>
              </Section>

              {/* ───────────── Inventory ───────────── */}
              <Section id="inventory" title="Inventory" lead="Supported VMs, storage and Kubernetes workloads from connected accounts.">
                <P>The <strong>Virtual machines</strong> and <strong>Storage</strong> pages read from the synced snapshot. Filter by provider, status, region or tag, search by name or ID, and export the current view to CSV.</P>
                <Callout title="Coverage">Inventory covers the supported resource types, not every cloud service. Databases, disks/snapshots and load balancers are not first-class inventory here. AWS, GCP and Azure storage usage is not measured by the live adapters and displays Not measured after a fresh sync; DigitalOcean, Hetzner and Linode report storage sizes where the provider exposes them. Older zero values may be placeholders; they do not prove empty storage.</Callout>
                <H3>Freshness</H3>
                <P>The top bar always shows when data was last synced. Data older than the expected refresh window is marked stale, and its exact UTC timestamp is available on hover. Panoptes refreshes connected accounts periodically. Check the displayed sync time and use Sync now in Settings when you need a fresh observation.</P>
                <H3>VM actions</H3>
                <P>Users with write access can start, stop and restart VMs from the table, and set auto-stop schedules. Viewers see the data but cannot run actions. Actions are recorded in the audit log.</P>
              </Section>

              {/* ───────────── Cost ───────────── */}
              <Section id="cost" title="Cost analysis" lead="Where the money goes, by provider and by service.">
                <P>The <strong>Cost analysis</strong> page shows this month’s spend by provider with the change against last month, a six-month trend, spend by service for the current month and a month-end forecast with a confidence label.</P>
                <H3>Missing cost data</H3>
                <P>If a provider has no cost data yet, the console says so instead of showing $0, and totals state which providers they exclude. On Free, cost analytics is locked and shown as such.</P>
                <Callout type="warning" title="Provider limits">GCP uses project-scoped BigQuery export costs after credits, normalized to USD using the exported rate; export delays and usage/invoice-month differences remain. Azure coverage depends on billing scope. DigitalOcean and Linode costs come from invoice records aggregated per service and month. Hetzner has no billing API, so its spend is never collected — the console says so instead of showing $0, and totals state which providers they exclude. Check currency, period and missing data before combining amounts or making a cost decision. The provider bill remains the billing authority.</Callout>
                <H3>Exports</H3>
                <P>Use <strong>Export CSV</strong> to download the figures on the page. For a shareable summary, see the Executive report.</P>
              </Section>

              {/* ───────────── Anomalies ───────────── */}
              <Section id="anomalies" title="Cost anomalies" lead="Spend that jumped away from its recent normal.">
                <P>When a sync returns fresh billing records without reported billing gaps, Panoptes compares the current month’s spend for every provider and service with the average of up to the three most recent complete months. If the increase is larger than the threshold, an anomaly is recorded.</P>
                <UL>
                  <li>The standard anomaly threshold is an increase of <strong>40%</strong> above the baseline.</li>
                  <li>Baselines below <strong>$10</strong> are ignored so a $2 to $6 change does not create noise.</li>
                  <li>Anomalies appear in the Overview’s Needs attention list and on the <strong>Cost anomalies</strong> page.</li>
                </UL>
              </Section>

              {/* ───────────── Savings ───────────── */}
              <Section id="savings" title="Savings recommendations" lead="Candidates for saving money, each with an estimated monthly figure.">
                <Table
                  head={["Type", "What it flags"]}
                  rows={[
                    ["Potentially idle VM", "A metadata heuristic on a recently synced running VM without active/production tags. Actual idle duration and utilization are not measured."],
                    ["Right-size", "A VM that could move one size smaller in the same instance family."],
                    ["Tag compliance", <>A resource missing required tags (<C>environment</C>, <C>team</C> and <C>project</C> by default).</>],
                  ]}
                />
                <Callout type="note" title="Estimates, not measurements">
                  Panoptes does not collect CPU or memory utilization, so idle and right-size findings are estimates from status and instance type. Check the workload before you act.
                </Callout>
                <P>Use the row controls to dismiss, mark implemented, snooze until a date, or accept risk with a reason. Snoozed recommendations can reopen when a later scan finds them after expiry. These states record review; they do not execute a cloud change.</P>
                <Steps items={[
                  { title: "Verify the evidence", body: "Compare the candidate with actual workload utilization, ownership and provider pricing. Static estimates can overlap; they are not verified or realized savings." },
                  { title: "Record a decision", body: "Choose Snooze, Dismiss or Accept risk and complete the requested date/reason. A later scan can refresh its lifecycle." },
                  { title: "Request an action", body: "Where offered, Request action creates an approval request: idle candidates map to stop and right-size candidates to resize. Review and execution are separate steps; inspect the request and provider permissions first." },
                ]} />
              </Section>

              {/* ───────────── Security ───────────── */}
              <Section id="security" title="Security scanning" lead="Public storage and sensitive ports open to the internet.">
                <P>Panoptes re-scans connected accounts on a schedule, and you can run a scan on demand with <strong>Scan now</strong>.</P>
                <H3>What is checked</H3>
                <Table
                  head={["Finding", "Severity"]}
                  rows={[
                    ["Storage bucket or account that is publicly accessible", "High"],
                    ["SSH (22) or RDP (3389) open to the whole internet", "Critical"],
                    ["MySQL (3306) or SQL Server (1433) open to the whole internet", "Medium"],
                    ["Root or console user without MFA (AWS)", "High"],
                    ["Unencrypted disk volumes (AWS)", "Medium"],
                    ["Storage access logging disabled (AWS, GCP)", "Low"],
                    ["Storage versioning disabled (AWS, GCP)", "Low"],
                    ["Storage transport without HTTPS (Azure)", "Low"],
                  ]}
                />
                <P>Findings show the CIS benchmark reference they relate to (AWS CIS 1.4 / GCP CIS / Azure CIS) so you can line them up with audits you already run. The mapping is informational.</P>
                <P>Sign-in and scan activity is collected in a workspace <strong>Security events</strong> log: failed logins, lockouts, 2FA failures, browser-reported CSP violations, critical findings, session revocations and IP-allowlist denials. Open <strong>Security → Events</strong> to filter by type, severity and time range. The log is read-only for every role.</P>
                <Callout type="warning" title="Limited coverage">
                  Panoptes is not a compliance certification, a full CSPM or a SIEM. It does not check IAM MFA on GCP or Azure, disk encryption beyond AWS, or root access keys. Use it alongside your provider’s own security tooling.
                </Callout>
                <H3>Working with findings</H3>
                <P>Each finding shows the resource, what is wrong and a recommended fix. You can acknowledge it, resolve it and export the list. Findings that stop appearing in a scan are resolved automatically, and a problem that comes back re-opens its finding.</P>
              </Section>

              {/* ───────────── Drift ───────────── */}
              <Section id="drift" title="Terraform drift" lead="Find resources that no longer match your Terraform state.">
                <P>Upload a Terraform state file (version 4 JSON) for a cloud account. Panoptes extracts selected attributes and manually compares them with the stored inventory snapshot.</P>
                <Steps items={[
                  { title: "Refresh the source", body: "Sync the connected account successfully, then open Terraform drift/IaC Drift." },
                  { title: "Upload a snapshot", body: "Select the account, name the source, then upload the local state JSON or paste it. Choose Upload state." },
                  { title: "Run and verify a check", body: "Run the uploaded state's check control. Confirm any reported change in the provider console and Terraform before acting." },
                ]} />
                <Table
                  head={["Drift type", "Meaning"]}
                  rows={[
                    ["Unmanaged", "A live VM or storage resource that is not in the state."],
                    ["Missing in snapshot", "No matching record in the compared inventory. It can be stale, unsupported or genuinely absent; verify in the provider."],
                    ["Attribute mismatch", "The resource exists on both sides, but instance type, region or status differ."],
                  ]}
                />
                <P>Uploaded states are scanned for secrets (API keys, private-key blocks, passwords, tokens and webhook URLs) before storage; a state containing them is rejected so you can scrub it locally. The raw state is encrypted at rest and never returned by the API. Drift findings can be exported. Panoptes reports drift only; apply fixes through your normal Terraform workflow.</P>
                <Callout type="warning" title="Comparison limits">Remote S3/GCS/Blob ingestion, recurring checks and auto-reconciliation are not implemented. Unsupported types and data sources may produce misleading findings. Compatible OpenTofu JSON may parse, but complete OpenTofu support is not established.</Callout>
              </Section>

              {/* ───────────── Kubernetes ───────────── */}
              <Section id="kubernetes" title="Kubernetes" lead="Clusters, nodes, pods and deployments in one place.">
                <H3>Connect a cluster</H3>
                <Steps
                  items={[
                    { title: "Open Kubernetes", body: <>Choose <strong>Connect cluster</strong>.</> },
                    { title: "Add the cluster", body: "Enter a name, choose the provider and paste a kubeconfig. It is tested, encrypted and stored in the vault." },
                    { title: "Browse your cluster", body: "Use the Clusters, Nodes and Pods tabs to inspect supported workloads. Deployment listing and scaling are also available in the CLI. Some additional cluster workflows are still in beta and do not have dashboard controls." },
                  ]}
                />
                <H3>Pod actions</H3>
                <P>Users with write access can restart a pod and read its logs in the browser. Removing a cluster can require two-factor confirmation. Panoptes does not open shells in pods.</P>
                <H3>Scale a deployment</H3>
                <P>Use the CLI to list deployments and inspect the scale command before changing replica counts. Scaling changes your cluster and requires write access. Approval-based rollout restart/rollback is a newer beta workflow; contact support to check access for your workspace.</P>
                <Code title="Inspect deployment commands (CLI)">{`pnpt k8s deployments list CLUSTER_ID\npnpt k8s deployments scale --help`}</Code>
                <Callout type="warning" title="Cluster permissions and beta limits">Use a dedicated kubeconfig with only the permissions you need, and connect a cluster endpoint you trust. Test write actions in a non-production cluster first. Pod logs refresh periodically. Metrics and advanced rollout controls have beta limitations; verify important observations in your cluster tooling.</Callout>
              </Section>

              {/* ───────────── Copilot ───────────── */}
              <Section id="copilot" title="AI Copilot" lead="Ask questions about your cloud in plain English.">
                <P>The Copilot answers using selected synced resources, spend and findings. It can miss context or make mistakes, so verify important answers in the dashboard and provider console. Connection credentials are excluded from its supplied context.</P>
                <Callout title="AI data handling">Your question and selected stored context go to Groq. Labels, names and selected resource identifiers can appear in that context. Do not put secrets in questions or labels; there is no general secret-scrubbing guarantee. Verify answers against the source records.</Callout>
                <H3>Example questions</H3>
                <UL>
                  <li>Which region costs the most this month?</li>
                  <li>How many VMs are stopped across all providers?</li>
                  <li>Which security findings are critical?</li>
                </UL>
                <Callout type="note" title="Availability">
                  The Copilot requires Pro or Enterprise. If your plan includes it but the service is unavailable, contact Panoptes support. You do not need to provide an AI-provider API key.
                </Callout>
              </Section>

              {/* ───────────── Alerts ───────────── */}
              <Section id="alerts" title="Alerts and notifications" lead="Budget thresholds, checked after every sync.">
                <H3>Budget alerts</H3>
                <P>An alert compares your current calendar-month spend, overall or for one provider, with a threshold. When spend crosses the limit the alert triggers once and appears in the dashboard banner. It resets when spend falls back under the threshold, and changing the threshold re-arms it immediately.</P>
                <H3>Slack and webhooks</H3>
                <P>On Pro and Enterprise, alerts can also be delivered to a Slack channel or to your own endpoint (<strong>Settings → Slack alerts</strong> and <strong>Webhooks</strong>).</P>
                <UL>
                  <li>Webhooks carry an HMAC signature so the receiver can verify them.</li>
                  <li>Failed deliveries are retried with increasing delays (1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours) and then marked as failed if delivery still cannot complete.</li>
                  <li>Each delivery attempt is logged, and history is kept for 30 days.</li>
                </UL>
              </Section>

              {/* ───────────── Approvals ───────────── */}
              <Section id="approvals" title="Approvals" lead="Sign-off for actions that should not run unreviewed.">
                <P>Requests record an action, risk, reason and status: pending, approved, executing, completed, failed or rejected. An owner or admin other than the requester must approve. Owners, admins and members can execute an approved request; viewers cannot write. A solo owner needs another authorized teammate for independent approval. Pro access is required.</P>
                <Steps items={[
                  { title: "Create the request", body: "Use a recommendation's Request action control or the CLI. VM/storage requests bind to a synced resource in the selected account. An external ID or region that differs from the selected resource is rejected. Sync inventory first if the target is missing." },
                  { title: "Read a preview", body: "Open Approvals and select Preview. Check target parameters and the provider-specific effect. Network remediation may delete a whole matching rule, affecting other ports/sources. Rollback guidance is descriptive, not automatic undo." },
                  { title: "Obtain independent review", body: "Another owner/admin selects Approve or Reject / withdraw and optionally leaves a note. Approval saves the review; it does not execute. Members can withdraw their own pending request. Use status filters and page controls for older requests." },
                  { title: "Execute separately", body: "Select Execute approved action and confirm the target. All approved actions, including VM start, require a fresh authenticator code when your 2FA is enabled. The server accepts one execution claim per request. Inspect evidence and sync inventory: provider acknowledgement does not prove a completed rollout or healthy workload." },
                ]} />
                <Code title="Inspect approval commands (CLI)">{`pnpt approvals list\npnpt approvals approve --help\npnpt approvals execute --help`}</Code>
                <Callout type="warning" title="An unconfirmed action must be reconciled">If an action times out or remains Executing, check its status in your cloud console and contact Panoptes support before taking another action. Do not submit duplicate requests as a blind retry. If an older request is rejected as incompatible, recreate it for a fresh review. Direct VM controls and saved schedules have separate permissions; they are not automatically reviewed through this queue.</Callout>
              </Section>

              {/* ───────────── Reports ───────────── */}
              <Section id="reports" title="Reports and sharing" lead="Review your workspace and export a summary for your team.">
                <P>The <strong>Executive report</strong> page summarizes spend, selected security findings and drift for your organization. It is part of the Pro plan.</P>
                <Steps items={[
                  { title: "Review the report", body: "Open Executive report. Check the period, included providers and data freshness. Missing or stale source data also affects the report." },
                  { title: "Export your summary", body: "Select Export Excel to download the spreadsheet. Share it only with people authorized to see your organization's cloud information." },
                ]} />
                <H3>Additional report options — beta</H3>
                <P>PDF export, scheduled email and expiring report links are newer beta workflows and are not yet available from the standard report controls or the public CLI release described above. Contact support to check availability and access for your workspace.</P>
                <P>If scheduled delivery is enabled for your workspace, review its delivery history to confirm each send. If report sharing is enabled, an active link grants access to anyone who holds it. Share links currently return report data rather than a formatted report webpage; treat them as confidential and revoke them when no longer needed.</P>
              </Section>

              <Section id="team" title="Team and roles" lead="Access is relative to the active organization and membership.">
                <Table
                  head={["Role", "What it can do"]}
                  rows={[
                    ["Owner", "Organization ownership and billing. Can review another user's request and execute approved actions; cannot self-approve."],
                    ["Admin", "Connect accounts, run operations, invite and manage members. Cannot delete the organization or the owner."],
                    ["Member", "Connect accounts and run operations. Cannot manage members or organization settings."],
                    ["Viewer", "Read-only. Cannot run anything that changes data."],
                  ]}
                />
                <P>To invite someone, go to <strong>Settings → Team</strong>, enter their email and choose a role. Invitation and organization-membership checks determine access. Your plan determines how many team members you can add.</P>
                <P>If an invitation email does not arrive, check spam and use the invitation-link option shown in Settings. Send that link only to the intended teammate. For an expired invitation or trouble joining an existing workspace, contact your workspace administrator or Panoptes support.</P>
              </Section>

              <Section id="organizations" title="Organizations and sessions" lead="Keep team access and signed-in devices under control.">
                <P>Your workspace groups connected accounts, reports and team permissions. Before changing infrastructure, confirm you are working in the intended workspace. Tabs in the same browser share the signed-in account.</P>
                <P>Manage teammates in <strong>Settings → Team</strong>. Organization switching, ownership transfer and detailed session management are newer beta workflows that may not have self-service controls in your release; contact support for availability and assistance.</P>
                <H3>Sign-in security</H3>
                <P>Sign out on shared devices and use <C>pnpt logout</C> after a shared terminal session. Changing or resetting your password invalidates existing sessions; sign in again on each device. If you use Google-only sign-in or need help revoking access, contact support.</P>
                <Callout title="Account and workspace deletion">For a personal-data deletion request or help deleting a workspace, contact <a href="mailto:panoptes.cloud@gmail.com" className="text-primary underline">panoptes.cloud@gmail.com</a>. Confirm the affected workspace, members and data before proceeding. A request acknowledgement is not confirmation that every copy has been erased; see the <Link href="/privacy" className="text-primary underline">privacy policy</Link> for data handling.</Callout>
              </Section>

              <Section id="account-security" title="Account security" lead="How Panoptes protects accounts, credentials and activity.">
                <H3>Two-factor authentication</H3>
                <P>Turn on authenticator-app (TOTP) two-factor authentication under <strong>Settings → Two-factor authentication</strong>. It adds a one-time code check to destructive actions such as removing a cloud account or cluster, deleting account data, and executing approved action requests.</P>
                <P>Confirm enrollment with a code before 2FA becomes enabled. Each code is consumed once across enrollment, disabling 2FA and protected actions; wait for the next code after using one. If verification cannot be recorded, the protected action is blocked.</P>
                <H3>Passkeys (WebAuthn)</H3>
                <P>Enroll a passkey or security key under <strong>Settings → Passkeys</strong> using your browser’s WebAuthn support (Windows Hello, Touch ID, iCloud Keychain, hardware keys). Sign in with a passkey instead of a password. Enrollment and sign-in run in the browser; passkeys can be listed and removed from Settings at any time. Passkey metadata shown in the dashboard never includes the credential’s private key.</P>
                <H3>Scoped API keys</H3>
                <P>Members with write access can create read-only API keys under <strong>Settings → API keys</strong>, each limited to selected scopes: <C>security:read</C>, <C>resources:read</C> and <C>billing:read</C>. The full key is shown exactly once at creation — store it somewhere safe. Keys are active until revoked; revoking a key takes effect immediately and is audit-logged. A key can be used against a Bearer subset of server APIs; it never creates other keys.</P>
                <H3>IP allowlist (owner only)</H3>
                <P>Owners can restrict sign-in to a list of allowed CIDR ranges under <strong>Settings → IP allowlist</strong>. An empty list means the feature is disabled. Before any change that could block the owner’s own address, Panoptes refuses with a lockout-risk warning; the change only applies when explicitly confirmed. Denied sign-ins appear in the Security events log.</P>
                <H3>Passwords and sign-in</H3>
                <P>Change your password under <strong>Settings → Profile</strong> using your current password, then sign in again. A successful password change or reset signs out all existing sessions and invalidates outstanding reset links. Reset links are single-use, including simultaneous submissions. Sign-in is rate limited with account lockout, and requests that change data are checked for same-origin. If your session cannot be verified, sign in again or contact support.</P>
                <H3>Credential vault</H3>
                <P>Cloud credentials and kubeconfigs are encrypted at rest with AES-256-GCM and excluded from all API responses.</P>
                <H3>Audit log</H3>
                <P>Sensitive actions are recorded with who, what and when. Search, filter and export them from <strong>Audit log</strong>. The history you can view depends on your plan. This viewing window is separate from data-retention and deletion policies.</P>
                <Callout type="tip">Turn on two-factor authentication before you invite teammates.</Callout>
              </Section>

              {/* ───────────── Plans ───────────── */}
              <Section id="plans" title="Plans and limits" lead="Compare plan limits and check your workspace’s current trial or subscription in Plans.">
                <Table
                  head={["Limit", "Free", "Pro", "Enterprise"]}
                  rows={[
                    ["Cloud accounts", lim(PLAN_LIMITS.free.maxCloudAccounts), lim(PLAN_LIMITS.pro.maxCloudAccounts), lim(PLAN_LIMITS.ent.maxCloudAccounts)],
                    ["Resources", lim(PLAN_LIMITS.free.maxResources), lim(PLAN_LIMITS.pro.maxResources), lim(PLAN_LIMITS.ent.maxResources)],
                    ["Team members", lim(PLAN_LIMITS.free.maxMembers), lim(PLAN_LIMITS.pro.maxMembers), lim(PLAN_LIMITS.ent.maxMembers)],
                    ["Audit log retention", `${PLAN_LIMITS.free.auditLogRetentionDays} days`, `${PLAN_LIMITS.pro.auditLogRetentionDays} days`, `${PLAN_LIMITS.ent.auditLogRetentionDays} days`],
                  ]}
                />
                <P>
                  Eligible workspaces can receive a {TRIAL_DAYS}-day Pro trial; your Plans page shows whether a trial is active. See <Link href="/pricing" className="text-primary underline-offset-4 hover:underline">pricing</Link> for the full feature comparison. SSO/SAML for Enterprise is in development.
                </P>
              </Section>
            </div>

            {/* Prev / next */}
            <nav aria-label="Pager" className="mt-16 grid gap-3 border-t border-border pt-8 sm:grid-cols-2">
              {prev ? (
                <a href={`#${prev.id}`} onClick={(e) => { e.preventDefault(); go(prev.id); }} className="rounded-md border border-border p-4 hover:border-input hover:bg-muted/50">
                  <span className="text-xs text-muted-foreground">Previous</span>
                  <span className="mt-1 block text-[15px] font-medium">{prev.label}</span>
                </a>
              ) : <span />}
              {next ? (
                <a href={`#${next.id}`} onClick={(e) => { e.preventDefault(); go(next.id); }} className="rounded-md border border-border p-4 text-right hover:border-input hover:bg-muted/50 sm:col-start-2">
                  <span className="text-xs text-muted-foreground">Next</span>
                  <span className="mt-1 block text-[15px] font-medium">{next.label}</span>
                </a>
              ) : null}
            </nav>
            <p className="mt-10 text-sm text-muted-foreground">
              Something missing or unclear? Email <a className="text-primary underline-offset-4 hover:underline" href="mailto:panoptes.cloud@gmail.com">panoptes.cloud@gmail.com</a>.
            </p>
          </div>
        </main>

        {/* On this page */}
        <aside className="hidden w-56 shrink-0 xl:block">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto py-12 pl-2">
            {toc.length > 0 && (
              <nav aria-label="On this page">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">On this page</p>
                <ul className="space-y-2 border-l border-border">
                  {toc.map((t) => (
                    <li key={t.id}>
                      <a
                        href={`#${t.id}`}
                        className={cn(
                          "-ml-px block border-l-2 py-0.5 pl-3 text-[13px] leading-5 transition-colors motion-reduce:transition-none",
                          activeHeading === t.id ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
