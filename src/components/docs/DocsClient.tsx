"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Info, Lightbulb, Link2, Menu, Search, X } from "lucide-react";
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
      { id: "reports", label: "Executive report", keywords: "excel export summary" },
    ],
  },
  {
    group: "Organization",
    items: [
      { id: "team", label: "Team and roles", keywords: "owner admin member viewer invite" },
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
        <h2 data-spy className="group text-[26px] font-semibold leading-tight tracking-tight">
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
  return (
    <figure className="overflow-hidden rounded-md border border-border bg-muted/40">
      {title && <figcaption className="border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground">{title}</figcaption>}
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[13px] leading-6 text-foreground">{children}</pre>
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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* Scroll-spy over headings; the section of the heading in view is "active". */
  React.useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    const heads = Array.from(root.querySelectorAll<HTMLElement>("[data-spy]"));
    const visible = new Set<Element>();
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target);
          else visible.delete(e.target);
        }
        const first = heads.find((h) => visible.has(h));
        if (first) {
          setActiveHeading(first.id);
          const sec = first.closest("[data-doc-section]");
          if (sec?.id) setActive(sec.id);
        }
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    heads.forEach((h) => obs.observe(h));
    return () => obs.disconnect();
  }, []);

  /* "On this page" = the sub-headings of the active section. */
  React.useEffect(() => {
    const sec = document.getElementById(active);
    const items = sec ? Array.from(sec.querySelectorAll<HTMLElement>("h3[id]")).map((h) => ({ id: h.id, label: h.dataset.label ?? h.textContent ?? "" })) : [];
    setToc(items);
  }, [active]);

  /* Deep links: scroll to the hash on first load. */
  React.useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) window.setTimeout(() => document.getElementById(hash)?.scrollIntoView(), 50);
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
            <Link href="/status" className="hidden rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground md:block">Status</Link>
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
            drawer ? "translate-x-0" : "-translate-x-full",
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
                How to connect your cloud accounts, read your spend, find exposure and drift, and run Panoptes with your team.
              </p>
            </header>

            <div className="space-y-14">
              {/* ───────────── Overview ───────────── */}
              <Section id="overview" title="Overview" lead="Panoptes gives engineering teams one view of what they run, what it costs and what is exposed, across AWS, Azure, Google Cloud and Kubernetes.">
                <P>
                  You connect cloud accounts with credentials of your choice. Panoptes starts with <strong>read-only</strong> access, syncs a snapshot of your resources, spend and findings into one normalized model, and refreshes it on a schedule. The console always shows when the data was last synced, so you can tell a live number from a stale one.
                </P>
                <H3>What you can do</H3>
                <UL>
                  <li><strong>Inventory</strong> — VMs, storage and Kubernetes workloads from every connected account in one filterable list.</li>
                  <li><strong>Cost</strong> — spend by provider and service, a six-month trend, a month-end forecast and anomaly detection.</li>
                  <li><strong>Savings</strong> — idle VMs, right-sizing candidates and resources missing required tags.</li>
                  <li><strong>Security</strong> — public storage and sensitive ports open to the internet, ranked by severity.</li>
                  <li><strong>Terraform drift</strong> — resources created, removed or changed outside Terraform.</li>
                  <li><strong>AI Copilot</strong> — plain-English questions answered from your synced data.</li>
                </UL>
                <Callout type="note" title="Beta">
                  Panoptes is in beta. Coverage is deliberately focused and some workflows have known limits; each section below says what is and is not covered.
                </Callout>
                <Callout type="warning" title="Changes to your cloud">
                  With read-only credentials Panoptes cannot change anything. Actions such as starting, stopping or restarting a VM run only when a user with write access clicks them, only if the credential allows it, and are recorded in the audit log.
                </Callout>
              </Section>

              {/* ───────────── Quick start ───────────── */}
              <Section id="quickstart" title="Quick start" lead="Connect one account and see your inventory in a few minutes.">
                <Steps
                  items={[
                    { title: "Create an account", body: <>Register at <Link href="/register" className="text-primary underline-offset-4 hover:underline">/register</Link>. A workspace is created for you and starts with a {TRIAL_DAYS}-day Pro trial, no card needed. After the trial it moves to Free unless you subscribe.</> },
                    { title: "Connect a cloud account", body: <>Open <strong>Settings → Connected cloud accounts → Connect account</strong>, choose a provider and paste read-only credentials. They are tested before they are saved.</> },
                    { title: "Wait for the first sync", body: "The first sync pulls resources and cost history. Larger accounts take longer; the Overview shows the last sync time once it completes." },
                    { title: "Open the Overview", body: <>The <strong>Needs attention</strong> list shows what to look at first, and every item links to the screen where you can act on it.</> },
                  ]}
                />
              </Section>

              {/* ───────────── Connect accounts ───────────── */}
              <Section id="connect-accounts" title="Connect cloud accounts" lead="Create a dedicated, read-only credential for Panoptes in each cloud.">
                <P>Credentials are encrypted with AES-256-GCM before they are stored, are never returned by any API response, and are never sent to the AI Copilot.</P>
                <H3>Permissions by provider</H3>
                <Table
                  head={["Provider", "Credential", "Read-only permissions"]}
                  rows={[
                    ["AWS", "Access key of a dedicated IAM user", <><C>EC2ReadOnlyAccess</C>, <C>AmazonS3ReadOnlyAccess</C> and Cost Explorer read access</>],
                    ["Google Cloud", "Service account JSON key", <>Compute Viewer, Storage Viewer, Billing Viewer</>],
                    ["Azure", "App registration (tenant, client, secret, subscription IDs)", <>Reader on the subscription</>],
                  ]}
                />
                <H3>Optional write permissions</H3>
                <P>Start, stop and restart actions on VMs need extra permissions on the same credential. They are optional and never required for visibility.</P>
                <Code title="AWS — additional IAM actions">{`ec2:StartInstances\nec2:StopInstances\nec2:RebootInstances`}</Code>
                <Table
                  head={["Provider", "Additional role"]}
                  rows={[
                    ["Google Cloud", <><C>roles/compute.instanceAdmin.v1</C>, or a custom role with start, stop and reset permissions</>],
                    ["Azure", "Virtual Machine Contributor, or a custom role with start, power off and restart actions"],
                  ]}
                />
                <Callout type="warning" title="Use a dedicated credential">
                  Never paste credentials from a production admin account. Create a credential used only by Panoptes so it can be rotated or revoked on its own.
                </Callout>
                <H3>Demo accounts</H3>
                <P>The demo workspace created by the seed script contains labelled demo accounts with mock data, so the product can be evaluated without cloud credentials. Demo accounts cannot be created from the console or the API in production — every customer connection uses real, verified credentials.</P>
              </Section>

              {/* ───────────── Inventory ───────────── */}
              <Section id="inventory" title="Inventory" lead="Every VM, storage resource and Kubernetes workload from every connected account, in one list.">
                <P>The <strong>Virtual machines</strong> and <strong>Storage</strong> pages read from the synced snapshot. Filter by provider, status, region or tag, search by name or ID, and export the current view to CSV.</P>
                <H3>Freshness</H3>
                <P>The top bar always shows when data was last synced. Data older than the expected refresh window is marked stale, and its exact UTC timestamp is available on hover. A new sync runs on a schedule set by your administrator (every 10 minutes by default); you can also trigger one from Settings.</P>
                <H3>VM actions</H3>
                <P>Users with write access can start, stop and restart VMs from the table, and set auto-stop schedules. Viewers see the data but cannot run actions. Actions are recorded in the audit log.</P>
              </Section>

              {/* ───────────── Cost ───────────── */}
              <Section id="cost" title="Cost analysis" lead="Where the money goes, by provider and by service.">
                <P>The <strong>Cost analysis</strong> page shows this month’s spend by provider with the change against last month, a six-month trend, spend by service for the current month and a month-end forecast with a confidence label.</P>
                <H3>Missing cost data</H3>
                <P>If a provider has no cost data yet, the console says so instead of showing $0, and totals state which providers they exclude. On Free, cost analytics is locked and shown as such.</P>
                <H3>Exports</H3>
                <P>Use <strong>Export CSV</strong> to download the figures on the page. For a shareable summary, see the Executive report.</P>
              </Section>

              {/* ───────────── Anomalies ───────────── */}
              <Section id="anomalies" title="Cost anomalies" lead="Spend that jumped away from its recent normal.">
                <P>After each successful sync, Panoptes compares the current month’s spend for every provider and service with the average of up to the three most recent complete months. If the increase is larger than the threshold, an anomaly is recorded.</P>
                <UL>
                  <li>The default threshold is <strong>40%</strong>; an administrator can change it with the <C>ANOMALY_THRESHOLD_PERCENT</C> environment variable.</li>
                  <li>Baselines below <strong>$10</strong> are ignored so a $2 to $6 change does not create noise.</li>
                  <li>Anomalies appear in the Overview’s Needs attention list and on the <strong>Cost anomalies</strong> page.</li>
                </UL>
              </Section>

              {/* ───────────── Savings ───────────── */}
              <Section id="savings" title="Savings recommendations" lead="Candidates for saving money, each with an estimated monthly figure.">
                <Table
                  head={["Type", "What it flags"]}
                  rows={[
                    ["Idle VM", "A VM that has stayed in the running state for more than 7 days and costs at least $5 a month."],
                    ["Right-size", "A VM that could move one size smaller in the same instance family."],
                    ["Tag compliance", <>A resource missing required tags (<C>environment</C>, <C>team</C> and <C>project</C> by default).</>],
                  ]}
                />
                <Callout type="note" title="Estimates, not measurements">
                  Panoptes does not collect CPU or memory utilization, so idle and right-size findings are estimates from status and instance type. Check the workload before you act.
                </Callout>
                <P>Each recommendation can be dismissed or marked as implemented, and the list can be filtered by type and status and exported. Recommendations are advisory; Panoptes never stops or deletes resources by itself.</P>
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
                  ]}
                />
                <Callout type="warning" title="Limited coverage">
                  Panoptes is not a compliance certification, a full CSPM or a SIEM. It does not check IAM MFA, disk encryption or root access keys. Use it alongside your provider’s own security tooling.
                </Callout>
                <H3>Working with findings</H3>
                <P>Each finding shows the resource, what is wrong and a recommended fix. You can acknowledge it, resolve it and export the list. Findings that stop appearing in a scan are resolved automatically, and a problem that comes back re-opens its finding.</P>
              </Section>

              {/* ───────────── Drift ───────────── */}
              <Section id="drift" title="Terraform drift" lead="Find resources that no longer match your Terraform state.">
                <P>Upload a Terraform state file (version 4 JSON; OpenTofu state uses the same format) for a cloud account. Panoptes extracts a whitelisted set of resource attributes and compares it with the live inventory.</P>
                <Table
                  head={["Drift type", "Meaning"]}
                  rows={[
                    ["Unmanaged", "A live VM or storage resource that is not in the state."],
                    ["Missing in cloud", "A resource in the state that no longer exists."],
                    ["Attribute mismatch", "The resource exists on both sides, but instance type, region or status differ."],
                  ]}
                />
                <P>The raw state is encrypted at rest and never returned by the API. Drift findings can be exported. Panoptes reports drift only; apply fixes through your normal Terraform workflow.</P>
              </Section>

              {/* ───────────── Kubernetes ───────────── */}
              <Section id="kubernetes" title="Kubernetes" lead="Clusters, nodes, pods and deployments in one place.">
                <H3>Connect a cluster</H3>
                <Steps
                  items={[
                    { title: "Open Kubernetes", body: <>Choose <strong>Connect cluster</strong>.</> },
                    { title: "Add the cluster", body: "Enter a name, choose the provider and paste a kubeconfig. It is tested, encrypted and stored in the vault." },
                    { title: "Browse", body: "Use the Clusters, Nodes and Pods tabs, plus namespaces and deployments for each cluster." },
                  ]}
                />
                <H3>Pod actions</H3>
                <P>Users with write access can restart a pod and read its logs in the browser. Removing a cluster can require two-factor confirmation. Panoptes does not open shells in pods.</P>
                <H3>Scale a deployment</H3>
                <P>On the deployments tab, users with write access can scale a deployment up or down between 0 and 20 replicas. Rollout history and rollback are not available yet.</P>
              </Section>

              {/* ───────────── Copilot ───────────── */}
              <Section id="copilot" title="AI Copilot" lead="Ask questions about your cloud in plain English.">
                <P>The Copilot answers from a compact snapshot of your synced data (resources, spend and findings). It is instructed to show its calculations and to say when the data is not enough to answer. It never receives credentials or raw provider payloads.</P>
                <H3>Example questions</H3>
                <UL>
                  <li>Which region costs the most this month?</li>
                  <li>How many VMs are stopped across all providers?</li>
                  <li>Which security findings are critical?</li>
                </UL>
                <Callout type="note" title="Setup">
                  The Copilot is available on Pro and Enterprise. An administrator must set the <C>GROQ_API_KEY</C> environment variable; until then the page explains that setup is required.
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
                  <li>Failed deliveries are retried with increasing delays (1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours) and then moved to a dead-letter state.</li>
                  <li>Each delivery attempt is logged, and history is kept for 30 days.</li>
                </UL>
              </Section>

              {/* ───────────── Approvals ───────────── */}
              <Section id="approvals" title="Approvals" lead="Sign-off for actions that should not run unreviewed.">
                <P>Action requests appear on the <strong>Approvals</strong> page with a risk level and a status: pending, approved, running, completed or failed. Owners and admins can approve or reject a request, and approved requests can then be executed. Two-factor confirmation applies where it is enabled. Approval workflows are part of the Pro plan.</P>
              </Section>

              {/* ───────────── Reports ───────────── */}
              <Section id="reports" title="Executive report" lead="A summary for the person who signs the bill.">
                <P>The <strong>Executive report</strong> page summarizes spend, security posture and drift for your organization and exports to a spreadsheet. It is part of the Pro plan.</P>
              </Section>

              {/* ───────────── Team ───────────── */}
              <Section id="team" title="Team and roles" lead="Every user belongs to one organization and has one role.">
                <Table
                  head={["Role", "What it can do"]}
                  rows={[
                    ["Owner", "Everything, including billing. One owner per organization."],
                    ["Admin", "Connect accounts, run operations, invite and manage members. Cannot delete the organization or the owner."],
                    ["Member", "Connect accounts and run operations. Cannot manage members or organization settings."],
                    ["Viewer", "Read-only. Cannot run anything that changes data."],
                  ]}
                />
                <P>To invite someone, go to <strong>Settings → Team</strong>, enter their email and choose a role. They receive a link, register and join your organization; they never see another organization’s data. The number of members depends on your plan.</P>
              </Section>

              {/* ───────────── Account security ───────────── */}
              <Section id="account-security" title="Account security" lead="How Panoptes protects accounts, credentials and activity.">
                <H3>Two-factor authentication</H3>
                <P>Turn on authenticator-app (TOTP) two-factor authentication under <strong>Settings → Two-factor authentication</strong>. It adds a one-time code check to destructive actions such as removing a cloud account or cluster, deleting account data, and executing approved action requests.</P>
                <H3>Passwords and sign-in</H3>
                <P>Change your password under <strong>Settings → Profile</strong>. Sign-in is rate limited with account lockout, and requests that change data are checked for same-origin.</P>
                <H3>Credential vault</H3>
                <P>Cloud credentials and kubeconfigs are encrypted at rest with AES-256-GCM and excluded from all API responses.</P>
                <H3>Audit log</H3>
                <P>Sensitive actions are recorded with who, what and when. Search, filter and export them from <strong>Audit log</strong>. How far back you can read depends on your plan; older entries are not deleted, they become readable again after an upgrade.</P>
                <Callout type="tip">Turn on two-factor authentication before you invite teammates.</Callout>
              </Section>

              {/* ───────────── Plans ───────────── */}
              <Section id="plans" title="Plans and limits" lead={`Every new workspace starts with a ${TRIAL_DAYS}-day Pro trial, then continues on Free unless you subscribe.`}>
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
                  See <Link href="/pricing" className="text-primary underline-offset-4 hover:underline">pricing</Link> for the full feature comparison. SSO/SAML for Enterprise is in development.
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
