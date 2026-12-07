# Panoptes — The Complete Project Guide

> One document that explains **everything** about Panoptes: the real problem it was built to solve (told as a story), what the product actually is, how it solves the problem, its full technical architecture, **every module in detail**, the CLI tool, and the business model.
>
> **Accuracy rule:** This guide is written from the *actual source code* (verified file-by-file), not from marketing copy. Where older documents and the code disagree, the code wins and the conflict is flagged. Panoptes is an honest **beta** — this guide keeps that honesty and marks what is complete, partial, stubbed, or missing.
>
> Repository: `d:\client\Panoptes` · Website: [panoptes.software](https://www.panoptes.software) · Support: `panoptes.cloud@gmail.com`

---

## Table of Contents

1. [The Story: The Problem Panoptes Solves](#1-the-story-the-problem-panoptes-solves)
2. [What Is Panoptes?](#2-what-is-panoptes)
3. [How Panoptes Solves the Problem](#3-how-panoptes-solves-the-problem)
4. [Technical Architecture](#4-technical-architecture)
5. [Data Models (the 28 collections)](#5-data-models-the-28-collections)
6. [Multi-Tenancy, Authentication & Security](#6-multi-tenancy-authentication--security)
7. [Backend Feature Modules (in detail)](#7-backend-feature-modules-in-detail)
8. [Frontend: Routes, Screens & Components](#8-frontend-routes-screens--components)
9. [The Panoptes CLI](#9-the-panoptes-cli)
10. [Business Model, Pricing & Monetization](#10-business-model-pricing--monetization)
11. [Deployment, Configuration & Operations](#11-deployment-configuration--operations)
12. [Current State: Complete / Partial / Missing](#12-current-state-complete--partial--missing)
13. [Known Bugs & Documentation Drift](#13-known-bugs--documentation-drift)
14. [Repository Map & Glossary](#14-repository-map--glossary)

---

## 1. The Story: The Problem Panoptes Solves

### 1.1 A Monday morning at a growing startup

It is 9:04 AM on a Monday. A DevOps lead at a 30-person startup opens their laptop and does the same thing they do every week: they open **six browser tabs** — AWS, Google Cloud, Azure, DigitalOcean, Hetzner, and Linode — plus a spreadsheet, plus a Slack thread from finance.

Finance asked a simple question on Friday: **"Why did the cloud bill go up $4,000 last month?"**

To answer it, the lead now has to:

- Log into the AWS console, open Cost Explorer, wait, export a CSV.
- Log into GCP, open Billing, realize the numbers are in a different format, export another CSV.
- Log into Azure, open Cost Management, export a third CSV.
- Repeat the same routine on the DigitalOcean, Hetzner, and Linode panels for the droplets and servers billed there.
- Paste all of them into a spreadsheet, normalize the service names (AWS says "EC2", GCP says "Compute Engine", Azure says "Virtual Machines", DigitalOcean says "Droplets"), and try to find the jump.
- Separately, wonder: *is that jump a real workload, a forgotten test environment, an idle VM someone left running, or a misconfigured service?*

Two hours later they have a partial answer. Then a security question lands: *"Is anything exposed to the internet?"* — which means opening the S3 console, the GCP storage console, the Azure storage blade, and each of the DigitalOcean, Hetzner, and Linode panels, reading security-group and firewall rules by hand, in six different UIs, hoping nothing is missed.

Meanwhile, someone changed a production instance type directly in the AWS console during a Friday incident. The Terraform code no longer matches reality, and **nobody knows**.

This is the pain. It is not that any single cloud is hard to use. It is that **answering one question requires opening six consoles**, and the teams that feel it most are exactly the teams **too small to hire a FinOps analyst or a dedicated cloud-security engineer**.

That Monday-morning scene is not invented — it is the literal pitch Panoptes ships on its own landing page.

### 1.2 The pitch, verbatim from the product

From `src/components/landing/LandingPage.tsx`:

| Element | Text | Location |
|---|---|---|
| Hero headline | **"Stop opening six consoles to answer one question."** | `LandingPage.tsx:304` |
| Hero sub-headline | "Panoptes connects your AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode accounts and shows what you are spending, what is exposed to the internet, and what drifted from Terraform — in one place, **for teams too small to hire a FinOps analyst**." | `LandingPage.tsx:309` |
| Trust bullets | "Free plan, no card" · "Starts with read-only access" · "No agents to install" | `LandingPage.tsx:320` |
| Pricing headline | **"Free shows you what you have. Pro tells you what to fix."** | `LandingPage.tsx:577` |

The product frames the pain as **three "Monday-morning questions"** (`LandingPage.tsx:357+`):

1. **"Why did the bill go up?"**
2. **"What is exposed to the internet?"**
3. **"What drifted from Terraform?"**

### 1.3 The eight underlying problems

The deeper product brief (`PANOPTES_PRODUCT_OVERVIEW.md:116-162`) enumerates the root problems:

1. **Cloud data is fragmented across provider consoles.** Different consoles, account structures, naming conventions, regions, billing views and security tools make basic questions slow: *What do we have? Which service costs the most? Which account has a security problem?*
2. **Cloud bills rise without a clear explanation.** A higher bill is hard to attribute to a new service, a usage spike, an idle VM, over-provisioning, a forgotten non-prod environment, or a provider anomaly.
3. **Waste stays invisible until someone investigates manually.** Idle and under-used resources keep costing money because there is no complete, current inventory and no reliable review process.
4. **Security misconfigurations are easy to miss.** Public storage buckets and internet-exposed admin/database ports are serious risks; small teams have no continuous CSPM tool.
5. **Infrastructure drifts away from Terraform.** A console change or emergency fix silently diverges from the IaC source of truth.
6. **Operational actions need guardrails.** Start/stop/restart/scale/delete need authentication, role checks, audit history, and stronger confirmation for destructive operations.
7. **Technical data is hard for decision-makers to consume.** Founders and CTOs want spend, trend, risk, savings and "what to do next" — not raw SDK payloads.
8. **Small teams cannot justify expensive enterprise tooling.** CloudHealth, Cloudability and Flexera are powerful but priced and scoped for large enterprises.

### 1.4 The market reality (why this is a real business, not a toy)

From the business plan (`Panoptes-Business-Plan.docx`, written under the earlier name **"CloudUnify"**, August 2026 — figures self-labelled *directional*):

- Worldwide public-cloud end-user spend was roughly **$675B in 2024**, trending toward **$800B+ in 2025**.
- Roughly **28–32% of cloud spend is wasted** (idle resources, over-provisioning, unoptimized commitments) — Flexera / FinOps Foundation.
- Roughly **85–90% of organizations use more than one cloud**.
- The FinOps / cloud-cost-management tooling market is in the **low tens of billions USD**, growing **~18–22% CAGR**.

The strategic read: *"the buyer already knows they have this problem, already has budget for it, and is already used to paying for tooling. You are not creating a category — you are entering an active one."* That lowers education cost but raises the bar on differentiation.

### 1.5 The honest counter-narrative

Panoptes' own `README.md` is deliberately conservative — important context for anyone quoting the pitch:

> *"This is a beta, not a production certificate. No average savings, immutable audit, full compliance coverage, complete inventory, full OpenTofu compatibility or contracted uptime guarantee is asserted."* — `README.md:27`

> *"Missing data is not zero spend."* — `README.md:12`

This guide keeps that discipline: it celebrates what is genuinely built and flags what is not.

---

## 2. What Is Panoptes?

### 2.1 One-line definition

**Panoptes is a multi-tenant SaaS cloud operations console** for startups, SMBs, DevOps agencies and platform teams that run infrastructure across **AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode**. It synchronizes provider data into a unified MongoDB model so a team can understand **resources, spend, cost anomalies, savings opportunities, security findings, Terraform drift and Kubernetes state from one dashboard** — and then act on it safely with approvals, audit logs and 2FA.

The name evokes the "all-seeing" giant of Greek myth: a **single unified view** of cloud infrastructure.

### 2.2 Product category

Panoptes sits across several related categories at once:

- Multi-cloud management console
- Cloud operations dashboard
- **FinOps** / cloud cost-optimization tool
- Cloud **security posture** visibility tool (CSPM-lite)
- Infrastructure **drift detection** tool
- **Kubernetes** operations & observability surface
- **AI copilot** grounded in your own cloud data

Best single description: **"an affordable cloud FinOps, security, and operations console for growing engineering teams."**

### 2.3 The five-part product combination

Panoptes is *not only* a monitoring dashboard. Its strength is the combination:

1. **FinOps** — understand spend, detect waste, forecast cost, surface savings opportunities.
2. **Cloud security** — find exposed storage and risky open ports.
3. **Infrastructure governance** — compare Terraform state with live resources; keep an audit trail.
4. **Cloud operations** — inspect and perform selected VM/Kubernetes actions with authorization controls.
5. **Executive visibility** — turn technical cloud data into a spend / savings / security summary.

### 2.4 What Panoptes is NOT

Being honest about scope (`PANOPTES_PRODUCT_OVERVIEW.md:63-72`):

- **Not** a general-purpose APM (application performance monitoring) platform.
- **Not** a log-management or SIEM platform.
- **Not** a compliance-certification platform (no CIS/SOC2/ISO mapping).
- **Not** a fully automated remediation engine.
- **Not** a complete Kubernetes terminal/shell (no `exec`).
- **Not** backed by a proven list of named enterprise customers (see §10.6).

### 2.5 Who uses it (personas)

**Buyer segments** (landing page + product brief):

| Segment | Why Panoptes fits |
|---|---|
| Startups, ~5–50 engineers | Real cloud complexity, no dedicated FinOps/security hire |
| SMBs with growing cloud bills | Cost visibility + basic security without enterprise pricing |
| **Teams spending ~$2,000–$100,000/month** | Idle resources and misconfigurations have material financial impact |
| DevOps / platform teams | One view across accounts, regions, providers, clusters, IaC |
| DevOps agencies / MSPs | Tenant-isolated workspaces per client |
| CTOs / founders / engineering managers | Executive reports: spend, trend, savings, posture, next actions |
| Cloud / FinOps engineers | Detailed resource, billing, anomaly, optimization, drift data |
| Security-conscious admins | Findings, remediation guidance, audit logs, roles, 2FA on risky actions |

**Users inside an organization** map to the four roles: `owner`, `admin`, `member`, `viewer` (see §6.2).

---

## 3. How Panoptes Solves the Problem

This section connects each problem from §1 to the concrete mechanism in the code.

### 3.1 One normalized view across AWS, Azure, GCP, DigitalOcean, Hetzner, Linode → solves fragmentation

Provider adapters in `src/lib/providers/` translate each cloud's SDK responses into **common shapes** (`NormalizedVM`, `NormalizedStorage`, `CostEntry`, `NormalizedSecurityFinding`). The dashboard and API consume these normalized records — never each provider differently. A deterministic **Mock provider** exists for credential-free demos. *(Full detail in §7.1.)*

### 3.2 Cache-first synchronization → solves slowness & provider outages

The dashboard does **not** make live cloud SDK calls on every page load. Instead:

1. A sync engine connects to each configured provider adapter.
2. It fetches VMs, storage and 6 months of cost records.
3. It normalizes and **upserts** them into MongoDB.
4. It **sweeps stale** records no longer present upstream (only for fully-sweptable types).
5. Dashboard APIs read the synchronized snapshot from Mongo.

Benefit: a consistent cross-cloud data model, and the UI can still render the last good snapshot during a provider outage. **Live calls are kept only for actions that must be immediate** — VM power actions, Kubernetes operations, connection tests, manual sync. *(Detail in §7.2.)*

### 3.3 Cost intelligence & FinOps recommendations → solves "why did the bill go up?"

Cost is stored per provider/service/account/period, giving current-month totals, provider comparison, cost-by-service, 6-month trends, month-over-month deltas, a **linear run-rate forecast**, **baseline anomaly detection**, and **budget-threshold alerts**. The optimization engine generates **idle-VM, right-sizing and tag-compliance** recommendations with estimated monthly savings. *(§7.4, §7.6, §7.9.)* Savings are **estimates, not guarantees** — an important honesty point repeated throughout the code.

### 3.4 Security posture scanning → solves "what is exposed to the internet?"

A rule-based scanner converges findings into the `SecurityFinding` collection. The implemented rule family: **public storage buckets/containers**, and internet-exposed **SSH (22), RDP (3389), MySQL (3306), MSSQL (1433)**. Findings carry severity, explanation, recommendation and status. *(§7.5.)* This is deliberately narrow — **not** a full CSPM.

### 3.5 IaC drift detection → solves "what drifted from Terraform?"

A user uploads Terraform state; Panoptes stores the raw state **encrypted**, extracts a constrained normalized representation, compares expected vs. live inventory, and records drift as `unmanaged`, `missing_in_cloud`, or `attribute_mismatch`. *(§7.7.)* It surfaces drift; it does **not** rewrite Terraform.

### 3.6 Kubernetes operations surface → solves cluster visibility & control

A dedicated K8s provider layer (EKS/GKE/AKS/self-managed) supports cluster connection, namespaces, nodes, pods, deployments, pod logs, pod restart/delete, deployment scaling, rollout history, rollback, events and metrics. Kubeconfigs are encrypted at rest. *(§7.8.)*

### 3.7 Controlled operations with guardrails → solves "actions need guardrails"

Direct VM start/stop/restart routes exist, plus a **four-eyes approval workflow** (`ActionRequest`) for risky mutations with risk classification, dry-run previews, bound targets, 2FA on execution, and audit logging. *(§7.13.)*

### 3.8 AI Copilot grounded in your own data → solves "just ask the question"

The AI route builds a **bounded, organization-scoped context** from synced records (spend, top services, anomalies, findings, savings, resource counts) and sends it to an LLM (Groq via the OpenAI SDK) with a strict "use only the snapshot, never invent numbers" prompt. It **suggests** actions but never executes them. *(§7.10.)*

### 3.9 Executive reporting → solves "make it consumable for decision-makers"

The executive report answers six questions: How much are we spending? Is it rising? Where is the money going? How much could we save? What are the top security risks? What should we do next? It computes a **security score/grade**, **total estimated monthly savings**, top cost drivers and a prioritized action list, exportable to spreadsheet/PDF and shareable via expiring links. *(§7.12.)*

### 3.10 Team safety & accountability → solves trust

NextAuth JWT sessions with server-side session tracking, bcrypt password hashing, optional Google OAuth, account lockout + login rate limiting, organization-scoped access, role-based gates, TOTP 2FA for destructive actions, CSRF/same-origin checks, request/body size limits, audit logs, **AES-256-GCM encrypted credentials/kubeconfigs/Terraform state**, redacted logging, SSRF-safe outbound webhooks, and HMAC-signed webhook/Stripe payloads. *(§6.)*

### 3.11 The end-to-end customer journey

```
Register  →  Connect cloud account  →  Sync  →  Review overview
   →  Investigate (VMs / storage / billing / optimization / security / drift / K8s / alerts)
   →  Act safely (VM & K8s actions, or create/approve action requests, 2FA)
   →  Notify (budget / security / anomaly → email, Slack, webhooks)
   →  Report (executive summaries & exports for leadership)
```

### 3.12 The data flow (the core mental model)

```
Cloud APIs / Kubernetes API
            │
            ▼
Provider adapters + sync/cron jobs        (src/lib/providers, src/lib/sync)
            │
            ▼
Normalized MongoDB records                (src/models — 28 collections)
            │
            ▼
Authenticated, plan-gated API routes      (src/app/api/**)
            │
            ▼
Dashboard, reports, alerts, AI context    (src/app/(dashboard), src/components)
```

---

## 4. Technical Architecture

### 4.1 The stack (verified against `package.json`)

| Layer | Technology | Version |
|---|---|---|
| Framework | **Next.js** (App Router, RSC) | 14.2.35 |
| UI runtime | **React** / React DOM | 18.3.1 |
| Language | **TypeScript** (strict) | 5.9.3 |
| Styling | **Tailwind CSS** + `tailwindcss-animate` | 3.4.19 |
| Component system | **shadcn/ui** ("new-york" style, zinc base, CSS variables) on **Radix UI** primitives | — |
| Charts | **Recharts** | 3.10.1 |
| Icons | **lucide-react** | 1.34.0 |
| Theming | **next-themes** | 0.4.6 |
| Toasts | **sonner** | 2.0.8 |
| Drawers | **vaul** | 1.1.2 |
| Database | **MongoDB** via **Mongoose** | 8.24.4 |
| Auth | **NextAuth** (JWT + credentials, optional Google) | 4.24.15 |
| Validation | **Zod** | 4.4.3 |
| Passwords | **bcryptjs** | 3.0.3 |
| 2FA | **otplib** (TOTP) + **qrcode.react** | 12.0.1 / 4.2.0 |
| Email | **nodemailer** | 9.0.5 |
| Scheduling | **node-cron** | 4.6.0 |
| AI | **openai** SDK → Groq endpoint | 7.8.0 |
| Spreadsheets | **exceljs** | 4.4.0 |
| YAML (kubeconfig) | **yaml** | 2.9.0 |
| Testing | **Vitest** (app) + **node:test** (CLI) | 4.1.11 |
| Cloud SDKs | AWS SDK v3, `@google-cloud/*`, `@azure/arm-*` + `@azure/identity`, `@kubernetes/client-node` | pinned |
| Analytics | `@vercel/analytics` | ^2.0.1 |

### 4.2 Request flow

1. **Browser request → Edge middleware** (`src/middleware.ts`; matcher excludes `/api/*`, `_next/static`, `_next/image`, `favicon.ico`).
   - Generates a **per-request CSP nonce** (`crypto.randomUUID()` → base64) and forwards it as an `x-nonce` request header so Next applies it to injected scripts (`middleware.ts:25-63`).
   - CSP is **enforced by default**; `CSP_ENFORCE=false` switches to report-only diagnostics. Uses `script-src 'self' 'nonce-…' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`.
   - Hardening headers: nosniff, referrer-policy, `X-Frame-Options: DENY`, Permissions-Policy; HSTS only when `NEXTAUTH_URL` is https.
   - **Middleware does NO auth** — auth is enforced per-route.
2. **Server Components / Route Handlers run on Node.** Every API route follows a uniform hardening chain:
   `crossOriginGuard` (CSRF) → `requireSession` → RBAC gate (`requireWriteAccess` / `requireManageMembers` / `requireBillingManager`) → **plan gate** (`requireFeature` → 402) → rate limit → Zod-validated body with size caps (`readJsonBody`) → Mongo query scoped by `tenantScope(session)` → `redact()` on provider errors → `logAudit()`.
3. **Database access** via `src/lib/db.ts` — canonical global-cache Mongoose pattern (connection promise stashed on `globalThis` to survive dev hot-reload), `serverSelectionTimeoutMS: 5000`, pool 2–10, rejected-promise reset on failure.
4. **Cloud/K8s calls** go through provider adapters, with credentials decrypted **in memory only** at the provider layer (`src/lib/providers/index.ts`, `src/lib/k8s/provider.ts`).

### 4.3 `next.config.mjs`

- `output: 'standalone'` (Docker-friendly), ESLint skipped during builds (**build success ≠ lint clean** — run `npm run lint` separately).
- `experimental.instrumentationHook: true` enables `src/instrumentation.ts`.
- `serverComponentsExternalPackages` keeps mongoose, bcryptjs, node-cron, nodemailer, openai, the Google/Azure SDKs, `@kubernetes/client-node`, yaml and otplib out of the server bundle.
- ⚠️ A static `headers()` block also emits a **looser, duplicated CSP** (`unsafe-inline`/`unsafe-eval`, `X-Frame-Options: SAMEORIGIN`) that coexists with the stricter middleware CSP — a known inconsistency (§13).

### 4.4 Background jobs (in-process cron)

`src/instrumentation.ts` `register()` runs once at server boot (Node runtime only), guarded by `globalThis.__panoptesCronRegistered` against dev-reload duplication, and calls `registerCronJobs()` in `src/lib/sync/scheduler.ts`:

| Job | Cadence | Purpose |
|---|---|---|
| `syncAll()` | every `SYNC_INTERVAL_MINUTES` (default 10, clamped 1–59) | Full cloud fleet resource + cost sync |
| `syncAllK8s()` | same cadence | Kubernetes cluster sync (nodes + pods) |
| `scanAllAccounts()` | every `SECURITY_SCAN_INTERVAL_MINUTES` (default 30) | Security posture scan |
| `processDueSchedules()` | every minute | VM auto-stop schedules |
| `runTrialLifecycle()` | hourly at `:05` | Trial reminders + downgrades |
| `processDueDeliveries()` | every minute | Webhook/Slack retry worker (lease-based) |
| `processDueScheduledReports()` | every minute | Scheduled executive report emails |

> **Hosting caveat:** in-process cron needs a **long-running Node process**. Serverless / scale-to-zero deployment alone does not guarantee execution or durable recovery. This is the single biggest deployment constraint.

### 4.5 Directory conventions

```
src/
  app/                Next.js App Router
    (auth)/           login, register, forgot-password, reset-password
    (dashboard)/      all authenticated console pages
    api/              ~111 route handlers (the backend)
    docs/ home/ pricing/ privacy/ status/ terms/   public pages
    layout.tsx        root layout (fonts, ThemeProvider, Toaster, Analytics)
    globals.css       design tokens (light + dark)
  components/         React components (ui/, layout/, charts/, k8s/, billing/, landing/, docs/)
  lib/                provider-neutral business logic (providers, sync, billing, security,
                      optimization, drift, k8s, ai, alerts, approval, notify, reports, net)
  models/             28 Mongoose schemas (the data layer)
  types/              shared TS types (next-auth augmentation)
  hooks/              React hooks
packages/cli/         the standalone Panoptes CLI (own package, zero runtime deps)
scripts/              seed + migration + key-rotation utilities
docs/                 deep-dive documentation (ARCHITECTURE, BILLING, FEATURE_MATRIX, ...)
```

---

## 5. Data Models (the 28 collections)

All under `src/models/`. The **tenant boundary is `organizationId`**. Some models are org-scoped directly; others are scoped **transitively** through `cloudAccountId` / `k8sClusterId` (routes resolve org → account IDs, cached 30s in `src/lib/orgCache.ts`, then filter).

### 5.1 Identity & tenancy

| Model | Purpose | Key fields |
|---|---|---|
| **User** | Account + active-org context | `name`, `email` (unique, lowercase), `passwordHash` (`select:false`, null for Google), `authProvider` (`credentials`\|`google`), `organizationId` (active org), `role`, `sessionVersion` (sign-out-everywhere), `failedLoginCount`/`lockedUntil`, `twoFactorEnabled`/`twoFactorPending`/`twoFactorSecret` (vault-encrypted, `select:false`), `lastTotpUsed`/`lastTotpStep` (TOTP replay guard), `resetToken`/`resetTokenExpiry`/`resetTokenUsed` (SHA-256 hashed) |
| **Organization** | The TENANT | `name`, `slug` (unique), `plan` (placeholder — enforcement lives in Subscription), `ownerId` (soft pointer) |
| **OrgMembership** | Multi-org membership; authoritative per-org role | `userId`, `organizationId`, `role`; unique compound `(userId, organizationId)`; exactly one `owner` per org enforced by flows |
| **Invitation** | Pending org invite (link-based) | `organizationId`, `email`, `role` (owner excluded), `token` (unique, 24 random bytes), `invitedByUserId`, `expiresAt` (14d), `acceptedAt`; partial unique `(organizationId, email)` where not accepted |
| **UserSession** | Tracked, revocable JWT sign-in | `userId`, `sessionId` (unique UUID `sid` in JWT), `sessionVersion`, `userAgent`, `ip`, `lastSeenAt` (debounced 5 min), `revokedAt` |
| **AuditLog** | Audit trail (user-scoped, **no** `organizationId`) | `userId`, `action`, `resourceId`, `details` (Mixed), `createdAt` |

### 5.2 Cloud connections & inventory

| Model | Purpose | Key fields |
|---|---|---|
| **CloudAccount** | Connected AWS/GCP/Azure/DigitalOcean/Hetzner/Linode account | `organizationId`, `userId` (connecter), `provider`, `label`, `encryptedCredentials` (`select:false`, AES-256-GCM), `isMock`, `region`, `status` (connected/error/reauth_required), `lastSyncedAt`, `syncHealth` subdoc, `lastError` (redacted)/`lastErrorAt` |
| **Resource** | Normalized inventory (cloud **and** k8s) | `cloudAccountId` XOR `k8sClusterId` (two partial unique indexes), `type` (vm/storage/k8s-cluster/k8s-node/k8s-pod), `provider`, `externalId`, `name`, `region`, `status`, `instanceType`, `sizeBytes`, `ipAddress`, `publicIpAddress`, `tags[]`, `rawMeta` (`select:false`), `lastSyncedAt` |
| **K8sCluster** | Connected Kubernetes cluster | `organizationId`, `userId`, `name` (unique per org), `provider` (eks/gke/aks/self-managed), `isMock`, `status`, `note`, `encryptedKubeconfig` (`select:false`), `lastSyncedAt` |

### 5.3 Cost, anomalies & optimization

| Model | Purpose | Key fields |
|---|---|---|
| **CostRecord** | Periodic spend per account/service | `cloudAccountId`, `provider`, `service`, `amount`, `currency`, `periodStart/End`, `source` subdoc (GCP BigQuery provenance); unique `(cloudAccountId, service, periodStart)` |
| **CostAnomaly** | Baseline-deviation anomaly | `cloudAccountId`, `provider`, `service` (null = account rollup), `baselineAmount`, `actualAmount`, `deviationPercent`, period, `status` (new/acknowledged/dismissed); `$setOnInsert` protects status across rescans |
| **CostRecommendation** | Optimization finding | `organizationId`, `cloudAccountId`, optional `resourceId`, `type` (idle_resource/right_size/tag_compliance), `severity`, `status` lifecycle (open→snoozed/dismissed/implemented/resolved), `estimatedMonthlySavings`, `fingerprint` (unique per org), `snoozedUntil`, `acceptedRiskAt`/`riskAcceptanceReason` |

### 5.4 Security, drift & alerts

| Model | Purpose | Key fields |
|---|---|---|
| **SecurityFinding** | Posture finding | `cloudAccountId`, `provider`, `resourceExternalId`, `findingType` (public_bucket/open_port/no_mfa — `no_mfa` reserved, skipped in v1), `severity` (low–critical), `description`, `recommendation`, `status` (open/acknowledged/resolved); unique `(cloudAccountId, findingType, resourceExternalId)` with `$setOnInsert` |
| **IacState** | Uploaded Terraform state snapshot | `organizationId`, `cloudAccountId`, `sourceLabel`, `encryptedRawState` (**credentials-grade**, `select:false`, never returned), `sha256Hash`, `resourceCount`, `normalizedEntries` (whitelisted extract) |
| **DriftFinding** | tfstate vs live divergence | `iacStateId`, `cloudAccountId`, `resourceExternalId`, `driftType` (unmanaged/missing_in_cloud/attribute_mismatch), `details`, `status` (open/resolved); unique `(iacStateId, resourceExternalId)` |
| **Alert** | Budget/error alert rule | `organizationId`, `userId`, `type` (budget_threshold/resource_error — only budget_threshold evaluated), `thresholdAmount`, `provider` (null = all), `triggered`, `triggeredAt` |
| **VmSchedule** | Scheduled VM stop | `resourceId` (unique — one per VM), `organizationId`, `userId`, `cronTime` (`HH:MM`), `timezone`, `enabled`, `lastRunAt` |

### 5.5 Approvals, AI & notifications

| Model | Purpose | Key fields |
|---|---|---|
| **ActionRequest** | Approval-gated infra action | `organizationId`, `cloudAccountId`/`clusterId`, `resourceId`/`resourceName`/`resourceExternalId`, `provider`, `actionType` (vm_start/stop/restart/resize, bucket_block_public, sg_revoke_rule, k8s_rollback, k8s_restart_deployment), `risk`, `status` (pending→approved/rejected→executing→completed/failed), `requestedBy`, `approvedBy` (never self), `reason`, `reviewNote`, `payload` (never raw credentials), `expectedEffect`, `result`, `executionId` (`select:false`, compare-and-set claim token) |
| **AiQueryLog** | AI assistant query log | `userId`, `question` (≤2000), `answerPreview` (≤500), `model`, `createdAt` |
| **Webhook** | Outbound webhook endpoint | `userId`, `organizationId` (nullable for legacy), `url`, `events[]`, `secret` (`select:false`, HMAC), `active`, `consecutiveFailures`, `lastDeliveryAt/lastStatus`, `disabledReason/disabledAt` |
| **SlackIntegration** | Slack webhook per org | `organizationId`, `webhookUrl`, `active`, `channelName`, failure/auto-disable fields |
| **NotificationDelivery** | Delivery ledger with retries | `organizationId`, `channel` (webhook/slack), `targetId`, `targetLabel` (host only — never full Slack URL), `event`, `eventId` (idempotency), `payload`, `status` (pending/retrying/success/dead/cancelled), `attempts`/`maxAttempts` (6), `nextAttemptAt`, `lockedUntil` (worker lease), `attemptLog[]`; TTL 30 days |

### 5.6 Commercial & reporting

| Model | Purpose | Key fields |
|---|---|---|
| **Subscription** | Org billing subscription (1:1) | unique `organizationId`; `plan` (free/starter/growth/enterprise + legacy "pro"), `status` (active/trialing/past_due/cancelled), trial fields, Stripe fields (`stripeCustomerId`, `stripeSubscriptionId`, `stripePriceId`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `paymentFailedAt`, `lastStripeEventId/At`); **written only by webhook/checkout** |
| **BillingEvent** | Stripe webhook idempotency ledger | `eventId` (unique), `type`, `status`, `claimedAt`; TTL 90 days |
| **ScheduledReport** | Recurring report email | `organizationId`, `name`, `frequency` (weekly/monthly), `dayOfWeek`/`dayOfMonth` (1–28), `recipients[]` (max 5), `includePdf`, `enabled`, `nextRunAt` (08:00 UTC), `lastRunAt`, `createdBy` |
| **ScheduledReportDelivery** | Report send history | `scheduledReportId`, `organizationId`, `status` (sent/failed/skipped), `recipients[]`, `error`; TTL 90 days |
| **ReportShareLink** | Public expiring report link | `organizationId`, `token` (unique opaque), `name`, `createdBy`, `expiresAt` (default 7d, max 30d), `revokedAt`, `accentColor` |

### 5.7 Platform

| Model | Purpose | Key fields |
|---|---|---|
| **SystemIncident** | Public status-page incident (**global**, not tenant-scoped) | `title`, `message`, `status` (investigating/identified/monitoring/resolved); surfaced by `/api/health` |

---

## 6. Multi-Tenancy, Authentication & Security

### 6.1 Multi-tenancy model

- **Organization is the tenant boundary.** Every user has an *active* org mirrored on `User.organizationId` / `User.role`, while **authoritative per-org roles live in `OrgMembership`** (one row per user×org).
- `src/lib/memberships.ts → ensureMembership()` is the single idempotent write path (handles duplicate-key races).
- `src/lib/tenancy.ts` supplies `slugify()`/`slugSuffix()` (unique org slugs), `generateInviteToken()`, `defaultOrgName()`, `INVITE_TTL_DAYS = 14`.
- **Multi-org is fully implemented:** switch active org (`POST /api/organizations/switch`), transfer ownership, and owner-only cascade delete (`deleteOrganizationWithCascade()` deletes 18 collections in dependency order and re-homes orphaned members).

### 6.2 Roles (RBAC)

Defined in `src/lib/roles.ts` — a dependency-free module shared by client and server:

| Role | Powers |
|---|---|
| **owner** | Full control incl. billing, org deletion, ownership transfer (exactly one per org) |
| **admin** | Operational control + member management; cannot delete org or the owner |
| **member** | Write operations (connect accounts, run ops); no member management |
| **viewer** | Read-only |

Derived sets: `WRITE_ROLES = [owner, admin, member]`, `MEMBER_MANAGER_ROLES = [owner, admin]`, `ASSIGNABLE_ROLES = [admin, member, viewer]` (owner is never assigned via the picker/invite). Client mirrors: `canWrite`, `canManageMembers`, `canManageBilling` (owner-only), `isReadOnly`.

**Enforcement** (`src/lib/session.ts`): `requireSession()` (401 without session, 403 if no org), `tenantScope(session)` (the `{organizationId}` filter every query must include), `requireWriteAccess()` (viewers blocked on non-GET), `requireManageMembers()`, `requireBillingManager()` (owner-only). Isolation is unit-tested in `src/lib/__tests__/tenantIsolation.test.ts`.

### 6.3 Authentication

- **NextAuth v4, JWT strategy**, `maxAge` 7 days, secret `NEXTAUTH_SECRET`, custom sign-in page `/login`.
- **Providers:** Credentials (email/password) always; **Google OAuth optional** (registered only when `GOOGLE_CLIENT_ID`/`SECRET` set). Google sign-in **auto-registers** unknown accounts (creates org + free subscription + owner user + membership).
- **Server-side session tracking on top of JWT:** the `jwt` callback mints a UUID `sid` and creates a `UserSession` row (with UA + IP); the `session` callback validates every request against that row (missing/revoked/stale-version ⇒ fail-closed 401). Role/org are re-read from the DB every request, so **demotions take effect without re-login**.
- **Cookie hardening:** `httpOnly`, `sameSite: lax`, `Secure` + `__Secure-` prefix derived from whether `NEXTAUTH_URL` is https.

**Login protections:**
- Per email+IP throttle: **5 attempts / 10 min**, checked before any DB work; generic rejection (enumeration defense).
- **Account lockout** (`src/lib/lockout.ts`): 5 consecutive failures → 15-minute lock; pure, unit-tested state machine.
- Passwords hashed with **bcryptjs cost 10**; min 8, max 72 chars (bcrypt limit).

**Password lifecycle:** register (CSRF guard, rate limit, 64 KB body cap, Zod; invitation path or new-org path with disposable-email + MX guard; starts a 14-day Pro trial), change-password (bumps `sessionVersion` to kill all JWTs), forgot-password (32-byte token, only SHA-256 hash stored, 1h TTL, always-200 enumeration defense), reset-password (single-use token, CAS update, session revocation).

### 6.4 Two-factor authentication (TOTP)

`src/lib/twoFactor.ts` + `src/app/api/settings/two-factor/route.ts`:
- Secret generated on `enroll`, stored **vault-encrypted**, in `twoFactorPending` state until a valid code confirms (`verify-enable`) — a mistyped manual entry can't arm 2FA.
- **Single-use codes:** after each success, SHA-256 of `totp:<userId>:<code>:<step>` is persisted via compare-and-set; replays within otplib's window are rejected.
- **Destructive-action gate** `requireTwoFactorForDestructive()`: code via `x-2fa-code` header (preferred) or body; used by VM power actions, pod restart, k8s-cluster DELETE, cloud-account DELETE, org delete, ownership transfer. Fails closed on unreadable secret; rate-limited 5 codes/min/user.
- QR rendered client-side via `qrcode.react` from the `otpauth://` URI.

### 6.5 The credential vault (encryption)

`src/lib/crypto.ts` — **AES-256-GCM** authenticated encryption:
- Wire format `enc:v1:<iv-b64>:<authTag-b64>:<ciphertext-b64>`; a **fresh random 12-byte IV per call** (no caller-supplied IV → no reuse footgun); strict parse validation.
- **Ordered key list for rotation:** `CREDENTIAL_ENCRYPTION_KEY` (primary, exactly 64 hex chars) → `CREDENTIAL_ENCRYPTION_KEYS` (colon-separated newest→oldest) → `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY`. Encryption always uses key[0]; decryption tries keys in order; `reEncryptIfNeeded()` re-wraps ciphertext still on a retired key.
- **What it encrypts:** `CloudAccount.encryptedCredentials`, `K8sCluster.encryptedKubeconfig`, `User.twoFactorSecret`, `IacState.encryptedRawState`. All are `select:false` and decrypted only in memory at the point of use. No GET route returns them.
- **Rotation:** `scripts/rotate-encryption-key.ts` (operator-run) scans all four collections, re-encrypts only non-primary-key docs, never prints ciphertext, reports per-collection counts.

### 6.6 Other security primitives

| Primitive | File | What it does |
|---|---|---|
| **Redaction** | `src/lib/redact.ts` | Strips PEM private keys, `enc:v1:` ciphertext, AWS `AKIA…` IDs, `key=/secret=/password=/token=` assignments, and >64-char base64 blobs before anything reaches logs, audit details, or client-visible errors |
| **Rate limiting** | `src/lib/rateLimit.ts` | In-memory fixed-window counters on `globalThis` (single-process; Redis is the documented upgrade path). Named limiters: sync 3/account/min, pod actions 20/user/min, 2FA 5/user/min, login 5/email+IP/10min |
| **Audit** | `src/lib/audit.ts` + `AuditLog` | `logAudit(userId, action, details?, resourceId?)` — awaited but failure-swallowing; also fans out to org webhooks. `GET /api/audit-logs` is **current-user-only** (no cross-user mode; AuditLog has no `organizationId`) |
| **HTTP hardening** | `src/lib/http.ts` | Body-size budgets pre-parse (64 KB JSON, 128 KB AI, 512 KB kubeconfig, 5 MB tfstate) with Content-Length + actual-byte double check (413); CSRF `crossOriginGuard` (absent Origin allowed for non-browser clients like the CLI); `clientIp()` from forwarded headers |
| **SSRF guard** | `src/lib/net/safeUrl.ts` | Two layers for webhook/Slack URLs: synchronous `validateOutboundUrl` at save time (blocks internal hosts, private/CGNAT/link-local/ULA IPs, embedded creds) + async `assertResolvesPublic` DNS check before every delivery (defeats DNS rebinding) |
| **Webhook signing** | `src/lib/notify/deliveryService.ts` | HMAC-SHA256 over `${timestamp}.${body}` in `x-panoptes-signature`; stable `eventId` idempotency; retries with backoff; auto-disable after consecutive failures; only host label stored |
| **Email guard** | `src/lib/security/emailGuard.ts` | Disposable-domain blocklist + MX deliverability check for new-org registration |

---

## 7. Backend Feature Modules (in detail)

Every API route follows the hardening chain from §4.2. Below, each module gets: **Purpose · Key files · How it works · Providers/SDKs · Status.**

### 7.1 Cloud Providers abstraction

- **Purpose:** Unify AWS, GCP, Azure, DigitalOcean, Hetzner, Linode (+ Mock) behind one provider-agnostic interface so every consumer works on normalized shapes only.
- **Key files:** `src/lib/providers/types.ts` (the `CloudProvider` contract), `index.ts` (registry; `getProvider(account)` is the ONLY place credentials are decrypted), `aws.ts` (907 ln), `gcp.ts` (823 ln), `gcpBilling.ts` + `gcpBillingConfig.ts`, `azure.ts` (942 ln), `digitalocean.ts`, `hetzner.ts`, `linode.ts`, `rest.ts` (shared REST client + `RestApiError`), `mock.ts` (672 ln), `collectionHealth.ts`. APIs: `src/app/api/cloud-accounts/` (connect/test/sync/update/delete).
- **The contract:** `testConnection()`, `listVMs()`, `listStorage()`, `listCosts(months)`, `startVM/stopVM/restartVM/resizeVM`, `blockBucketPublicAccess()`, `revokeSecurityGroupRule()`, `previewRemediation()`, optional `scanSecurity()` / `getCollectionIssues()`.
- **How it works per cloud:**
  - **AWS** (SDK v3: `client-ec2`, `client-s3`, `client-cost-explorer`): multi-region VM scan (region list cached 24h, 4-way concurrency, 30s per-region timeout, failed regions marked "partial" and never swept as deleted); S3 bucket list with `GetBucketLocation` (object enumeration skipped → `sizeBytes: null`); Cost Explorer `GetCostAndUsage` MONTHLY×SERVICE; `resizeVM` = stop → poll → `ModifyInstanceAttribute` → start.
  - **GCP** (`@google-cloud/compute`, `storage`, `bigquery`): `aggregatedList` for all-zone VMs; actions via `instances.start/stop/reset`; **costs come ONLY from the BigQuery billing export** (hardened importer: parameterized SQL, gross+credits normalized to USD via Google's exported rate, 1 GiB `maximumBytesBilled` cap, fixed error taxonomy; no export config → coverage issue, not fake zeros).
  - **Azure** (`@azure/identity` ClientSecretCredential, `arm-compute`, `arm-storage`, `arm-network`, `arm-consumption`): `virtualMachines.listAll()` + per-VM `instanceView()` for power state; costs via Consumption `usageDetails.list()` per month; scan covers `allowBlobPublicAccess` + NSG rules.
  - **DigitalOcean** (token-auth REST via shared client): `/v2/droplets` VMs, `/v2/volumes` storage, costs from `/v2/customers/my/invoices` (USD).
  - **Hetzner** (API-token REST via shared client): `/v1/servers` VMs, `/v1/volumes` storage; **no billing API** → `listCosts()` returns `[]` and reports a `costs` collection-health issue instead of fake zeros.
  - **Linode** (API-token REST via shared client): `/v4/linode/instances` VMs, `/v4/volumes` storage, costs aggregated per service/month from `/account/invoices` items.
  - **Mock**: seeded-PRNG deterministic demo fleet with state transitions (for `isMock: true` accounts).
- **Connect flow:** Zod validation → `validateCredentialsShape` → `buildProvider().testConnection()` **before** persisting → `encryptJSON` vault → plan-limit check. REST adapters throw `RestApiError` with the response `status` so 401/403 surfaces as `reauth_required`, the same re-auth flow the SDK adapters use.
- **Status:** **Complete** for VMs/storage/costs/actions/security on AWS, GCP and Azure, and for VMs/storage/costs/actions on DigitalOcean, Hetzner and Linode. Known limits (self-documented): AWS S3 sizes `null` (object enumeration skipped); Azure VM private IP empty; GCP costs need a billing export; Hetzner has no billing API (costs unavailable); **no IAM role/AssumeRole onboarding** (access-key/service-principal/token only); no DB/disk/LB resource types.

### 7.2 Sync & Scheduler

- **Purpose:** Background convergence of Mongo caches onto live cloud state + all recurring jobs.
- **Key files:** `src/instrumentation.ts`, `src/lib/sync/scheduler.ts` (cron registration), `engine.ts` (627 ln, cloud sync), `k8s.ts`, `securityScan.ts`, `schedules.ts`.
- **How it works:** per account, `listVMs/listStorage/listCosts(6 months)` → `bulkWrite` upserts keyed `{cloudAccountId, provider, externalId}` (resources) / `{cloudAccountId, service, periodStart}` (costs), 500-op chunks → stale sweep (only for fully-sweptable types, so an incomplete scan never deletes cached rows). Post-sync hooks: `evaluateBudgetAlerts`, `detectAnomaliesForAccount`, `runOptimizationScanSafe`; on failure `emitSyncFailed`. Plan resource caps via `applyResourceCap`. K8s sync: pLimit(2), in-flight guard, **hard cap 1,500 pods/cluster**, skips orgs without the `kubernetes` entitlement. VM auto-stop matches `cronTime` "HH:mm" in the schedule's own IANA timezone via `Intl.DateTimeFormat` (DST-safe).
- **Status:** **Complete and notably defensive.** Gap: requires an always-on Node process (see §4.4).

### 7.3 Resources / VM control

- **Purpose:** Unified inventory reads (cached Mongo) + live VM/pod control.
- **Key files:** `src/app/api/resources/route.ts` (paginated list; filters type/provider/status/region/tag/q/sort/page/limit≤200), `_lib/filter.ts`, `[id]/start|stop|restart/route.ts` → `_lib/vmAction.ts`, `[id]/pod-logs` + `[id]/pod-restart` → `_lib/podAction.ts`, `stats/route.ts`, `export/route.ts` (CSV, `MAX_EXPORT_ROWS = 10_000`, `advanced_exports` gate).
- **How it works:** VM actions = CSRF guard → session → viewer 403 → **TOTP 2FA gate** → ownership via cloud-account org (404 not 403) → **live provider SDK call** → optimistic cached status update → audit log. Mock accounts hydrate their in-memory fleet first.
- **Status:** **Complete** for supported types (vm, storage, k8s-cluster/node/pod). Gaps: no databases/disks/load-balancers/public-IPs as first-class types; no owner/environment filters; no full tag-management workflow.

### 7.4 Billing & Cost analytics  *(the product feature — not Stripe)*

- **Purpose:** Cloud spend analytics from cached cost records.
- **Key files:** model `CostRecord`; routes `src/app/api/billing/summary` (current-month total + per-provider split + MoM delta), `trend` (6 months per provider), `by-service`, `forecast` (linear run-rate `currentSpend/daysElapsed*daysInMonth` with confidence tiers), `export` (CSV, 1–24 months, 50k cap). All gated by `requireFeature(session, "cost_analytics")` (402 `plan_required`).
- **Ingestion per provider:** AWS Cost Explorer (UnblendedCost), GCP BigQuery billing export (net of credits, USD-normalized, evidence trail), Azure Consumption `usageDetails.list()`, DigitalOcean `/v2/customers/my/invoices` (USD), Linode `/account/invoices` items aggregated per service/month. Hetzner has no billing API → costs unavailable (collection-health issue).
- **Status:** **Complete** — but forecasting is **linear run-rate only, not ML** (explicitly flagged).

### 7.5 Security posture

- **Purpose:** Rule-based CSPM-lite — public storage + world-open risky ports.
- **Key files:** `src/lib/security/rules.ts` (pure shared rules), provider scanners in `aws.ts`/`gcp.ts`/`azure.ts`/`mock.ts`, job `src/lib/sync/securityScan.ts`, APIs `src/app/api/security/` (scan, findings, findings/[id], summary, export), model `SecurityFinding`.
- **Rules:** `RISKY_PORTS` = **22/SSH → critical, 3389/RDP → critical, 3306/MySQL → medium, 1433/MSSQL → medium**; `isWorldCidr` (0.0.0.0/0, ::/0), `isAzureWorldSource` (`*`/`Internet`/`Any`), per-provider protocol gates. Findings converge (upsert-dedupe, `$setOnInsert` preserves ack/resolve, re-open reappeared, resolve vanished); critical findings can emit notifications.
- **Status:** **Complete but deliberately narrow.** Emitted finding types: `public_bucket`, `open_port`, `no_mfa` (AWS root + console users), `unencrypted_storage` (AWS EBS), `storage_logging_disabled` / `storage_versioning_disabled` (AWS/GCP), `insecure_transport` (Azure). CIS benchmark reference IDs are shown on findings as an informational mapping — not an audit. No SOC2/ISO mapping, no policy engine.

### 7.6 Optimization (FinOps recommendations)

- **Purpose:** Generate cost-saving recommendations from cached inventory + cost data.
- **Key files:** `src/lib/optimization/engine.ts` (`runOptimizationScan`), `idleDetector.ts`, `rightSizer.ts`, `tagChecker.ts`, `forecaster.ts`, `recommendationActions.ts`; APIs `src/app/api/optimization/` (scan, recommendations, recommendations/[id], recommendations/[id]/action-request, recommendations/export, summary); model `CostRecommendation`.
- **Detectors:**
  - **Idle** — a "review candidate" heuristic (explicitly NOT measured idleness): running VM, fresh observation, no `production|prod|critical|active` tags, estimated cost > $5/mo; static `HOURLY_COST_ESTIMATES` × 730h; severity by monthly $.
  - **Right-size** — static `DOWNSIZE_MAP` to the next-smaller size within a family (AWS t3/t2/m5/c5, GCP e2/n1, Azure B/D); unmapped types skipped.
  - **Tag compliance** — flags resources missing required tags (default `environment, team, project`).
  - **Forecast** — plain linear regression on monthly totals, projects 1–3 months with R² confidence.
- Runs automatically after each successful sync and manually. All gated by `savings_recommendations`.
- **Status:** **Complete as a heuristic engine; partial as FinOps.** Idle duration/utilization NOT measured; static pricing; **estimates may overlap and are not realized savings.** No unattached-disk/snapshot checks in code.

### 7.7 IaC drift (Terraform)

- **Purpose:** Detect divergence between uploaded Terraform state and live cached inventory. **Manual, on-demand** (not scheduled).
- **Key files:** `src/lib/drift/parser.ts` (tfstate v4 parser; Zod `.strip()` whitelisting only `instanceType/region/status/ami`; prototype-pollution-proof; hard bounds 5,000 resources / 10,000 entries / 5 MB), `comparator.ts` (three drift types + convergence), `serialize.ts` (metadata-only); models `IacState`, `DriftFinding`; APIs `src/app/api/iac-states/` (upload/check/delete), `src/app/api/drift/` (findings/[id] resolve, summary), `src/app/api/iac-drift/export`. Gated by `iac_drift`.
- **Drift types:** `unmanaged` (live resource not in state), `missing_in_cloud` (state entry not live), `attribute_mismatch` (instanceType/region/status differ).
- **Status:** **Complete for v1 scope**, with a **found bug**: `src/app/api/iac-drift/export/route.ts:16` queries `DriftFinding.find({})` with **no org scoping** — a cross-tenant leak (see §13). Limits: local JSON upload only (no remote/S3 backend), no scheduled checks, v1 attribute set only, OpenTofu unverified.

### 7.8 Kubernetes

- **Purpose:** Connect clusters via kubeconfig, sync nodes/pods into unified inventory, expose live workload operations.
- **Key files:** `src/lib/k8s/provider.ts` (1,118 ln, wraps `@kubernetes/client-node` `CoreV1Api`/`AppsV1Api`), `normalize.ts` (753 ln; pod env/secrets never persisted), `src/lib/sync/k8s.ts`; APIs `src/app/api/k8s-clusters/` (connect, sync, namespaces, deployments, events, metrics, pods/[ns]/[name] DELETE, deployments scale/rollout/restart/rollback); model `K8sCluster`. Gated by `kubernetes`.
- **Operations:** `testConnection`, `listNamespaces/Deployments/Nodes/Pods` (paginated 500/page, max 60 pages), `scaleDeployment` (0–20), `getDeploymentRolloutHistory` (from ReplicaSets), `rollbackDeployment`, `restartDeployment`, `restartPod`, `deletePod`, `getPodLogs` (tail 500), `listEvents` (tags crash patterns OOMKilled/CrashLoopBackOff/ImagePullBackOff), `getMetrics` (Metrics Server; graceful `metricsUnavailable`). Kubeconfig decrypted only here, parsed with `yaml` (no eval), https enforced.
- **Important design choice:** deployment `restart` and `rollback` do **NOT** touch the cluster directly — they create **pending ActionRequests** executed only via the approval flow (§7.13). Pod DELETE and deployment scale are direct but require admin + reason + 2FA.
- **Status:** **Complete at API level.** Gaps: the main web page lacks mounted rollout controls; no pod terminal/exec; no bulk ops; metrics depend on Metrics Server; real-cluster write acceptance pending.

### 7.9 Alerts & Anomalies

- **Purpose:** Budget-threshold alerts (user-configured) + automatic cost-anomaly detection (statistical).
- **Key files:** `src/lib/alerts/evaluator.ts` (`evaluateBudgetAlerts`, called at the end of every sync), `src/lib/ai/anomaly.ts` (`detectAnomaliesForAccount`), models `Alert` + `CostAnomaly`, APIs `src/app/api/alerts/` + `src/app/api/anomalies/`.
- **Budget alerts:** pure `decideAlertState` (spend ≥ threshold & not triggered → trigger; spend < threshold & triggered → recover); atomic claim via conditional `updateOne({triggered:false})` so concurrent passes can't double-fire; trigger writes audit + best-effort email.
- **Anomalies:** compares the current (partial) month per `{provider, service}` against the mean of the last **3 complete** months; flags upward deviation ≥ `ANOMALY_THRESHOLD_PERCENT` (default **40%**, env-configurable); `MIN_BASELINE_AMOUNT = $10` noise floor; idempotent upsert with `$setOnInsert` so ack/dismiss survive re-detection. **Rule-based, NOT ML.**
- **Status:** **Complete** for budget + monthly-baseline anomalies. Gaps: `resource_error` alert type defined but never evaluated; no cooldowns/maintenance windows.

### 7.10 AI Copilot

- **Purpose:** Natural-language Q&A over the org's own cached cloud estate, grounded strictly in a data snapshot.
- **Key files:** `src/lib/ai/client.ts` (**OpenAI SDK pointed at Groq's OpenAI-compatible endpoint** — `GROQ_API_KEY`, default model `openai/gpt-oss-120b`, overridable via `GROQ_MODEL`), `context.ts` (`buildContext(orgId)` → ~12,000-char budgeted plain-text snapshot; **never includes credentials or rawMeta**), `anomaly.ts` (the non-LLM detector, §7.9); APIs `src/app/api/ai/query` (POST), `config`, `history`; model `AiQueryLog`. Gated by `ai_copilot`.
- **How it works:** CSRF → session → body cap → Zod (≤2000 chars) → `isAiConfigured()` (503 if not) → **rate limit 10/min/user** → plan gate → build context → call LLM → structured `CopilotResponse { answer, confidence, dataSources, suggestedActions (requiresApproval flags, never auto-executed), limitations }`; fire-and-forget logging. Strict system prompt: only snapshot facts, math allowed, plain text, no invention. One empty-answer retry.
- **Status:** **Complete for the grounded-Q&A design.** Gaps: no provider/model fallback, questions/labels go to an external service (Groq), no direct action execution (intentional).

### 7.11 Notifications (Slack / Webhooks / Email)

- **Purpose:** Reliable, retrying outbound delivery of system events to Slack and HMAC-signed webhooks, plus best-effort transactional email.
- **Key files:** `src/lib/notify/deliveryService.ts` (ledger-first pipeline), `retryPolicy.ts` (backoff 1m/5m/30m/2h/6h ±10% jitter, 6 attempts, honors Retry-After), `events.ts` (14-event catalogue with `*`/prefix matching), `emitters.ts` (`emitAnomalies`, `emitCriticalFindings`, `emitSyncFailed`; burst cap 10), `webhookDispatcher.ts`, `src/lib/slack.ts` (Block Kit payloads), `notify/email.ts` (nodemailer, strictly optional) + `emailTemplates.ts` (8 branded templates). APIs `src/app/api/slack/` (max 10/org), `webhooks/` (max 20/org), `deliveries/`.
- **How it works:** every notification is written to `NotificationDelivery` **first**, then attempted; a soft lease (`lockedUntil`, 2 min) prevents double-send; SSRF-protected; webhooks signed; dead-lettered + auto-disabled after 10 consecutive dead deliveries; `processDueDeliveries()` is the per-minute cron worker. Plan-gated `slack_alerts` / `webhook_alerts`.
- **Status:** **Complete** (documented in `docs/NOTIFICATIONS.md`). Gaps: no Teams/Jira/PagerDuty; no per-channel preferences; real delivery needs SMTP/receiver config.

### 7.12 Reports

- **Purpose:** Executive reporting (JSON/XML/PDF), scheduled email delivery, public share links; styled Excel builders for module exports.
- **Key files:** `src/lib/reports/executiveReport.ts` (answers the 6 questions + security score 0–100 + prioritized actions), `assembleExecutiveReport.ts` (the one Mongo assembly path shared by all report surfaces), `pdfWriter.ts` (**zero-dependency PDF 1.4 writer** — base-14 Helvetica, Flate via `node:zlib`), `executivePdf.ts`, `schedule.ts` + `scheduledDelivery.ts`; Excel builders `billingExcel.ts`, `optimizationExcel.ts` (947 ln), `securityExcel.ts`, `driftExcel.ts`. APIs `src/app/api/reports/` (executive, executive/export, executive/pdf, scheduled + [id] + deliveries + send-now, share-links, shared/[token]).
- **How it works:** `share-links` create an opaque 256-bit token (default 7-day / max 30-day expiry, accent-color branding); `shared/[token]` is **public unauthenticated** JSON (revoked/expired/missing all 404 identically, per-IP 30/min, no-store). Scheduled reports run weekly/monthly at 08:00 UTC; SMTP-unconfigured → recorded "skipped" but the schedule still advances.
- **Status:** **Complete at API level.** Gaps: no full web scheduling screen; the shared endpoint returns JSON, not a branded webpage; PDF not wired to the existing web export button.

### 7.13 Action Requests / Approvals

- **Purpose:** Four-eyes approval workflow for risky mutations.
- **Key files:** `src/lib/approval/engine.ts` (pure state machine), `target.ts` (`resolveApprovalTarget` — re-resolves the org-owned target at execution and rejects with 409 if it changed since approval, i.e. "bound targets"); model `ActionRequest`; APIs `src/app/api/action-requests/` (list/create, [id] approve/reject, [id]/dry-run, [id]/execute).
- **State machine:** `pending → approved|rejected`, `approved → executing|rejected`, `executing → completed|failed`; terminals immutable. Owner/admin may approve but **never self-approve**; requester can cancel their own pending request.
- **Risk map:** `vm_start` = low; `vm_stop`/`restart` & `k8s_restart_deployment` = medium; `vm_resize`/`bucket_block_public`/`sg_revoke_rule`/`k8s_rollback` = high.
- **Dry-run:** read-only preview — real provider `previewRemediation()` for the 3 remediation types (current state, changes, rollback guidance); synthesized previews for VM lifecycle and k8s types; no 2FA (nothing mutates); audit-logged. **Execute:** single atomic claim, 2FA when enabled, before/after evidence captured, failures redacted, uncertain outcomes held for reconciliation.
- **Entry points that create requests:** security-finding remediation, `optimization/recommendations/[id]/action-request`, k8s deployment `restart`/`rollback`.
- **Status:** **Complete** for the 8 supported action types. Gap: **direct VM start/stop/restart and VM schedules bypass the approval workflow by design**; no Terraform-patch generation; durable recovery of interrupted executions pending.

### 7.14 Search & Dashboard aggregation

- **Key files:** `src/app/api/search/route.ts` (global topbar search; org-scoped `Resource` lookup on name/externalId, escaped word-boundary regex, top 20), `src/app/api/dashboard/overview/route.ts` (single round-trip aggregate, **cached Mongo only**, with `src/lib/dashboardState.ts` + `src/lib/freshness.ts`).
- **How it works:** the overview separates cloud rows (by `cloudAccountId`) from k8s rows (by `k8sClusterId`) so pod volume can't skew VM totals. **Server-side plan gating blanks paid sections in the payload** (not just the UI) and reports them in a `locked` map (`cost`, `security`, `kubernetes`).
- **Status:** **Complete.** Search is resource-only (VMs + storage); no accounts/findings/recommendations in global search.

---

## 8. Frontend: Routes, Screens & Components

### 8.1 Route map

Route groups `(auth)` and `(dashboard)` do not affect URLs. There are **no `loading.tsx` files** — loading states are handled inside client components with `SkeletonLoader`.

| Route | Type | Purpose |
|---|---|---|
| `/` | Server | **Dual-mode:** unauthenticated → `LandingPage`; authenticated → `DashboardShell` + `HomeDashboard` |
| `/home`, `/pricing` | Server | Marketing `LandingPage` (pricing scrolls to `#pricing`); live Pro price via `getProPrice()` |
| `/docs` | Server | `DocsClient` — full user guide (Getting started / Features / Operations / Organization) |
| `/status` | Server + Client | Public system-status; polls `/api/health` every 60s; banner + service cards + incidents |
| `/privacy`, `/terms` | Server | Static legal pages in `PublicShell` |
| `/login` | Client | Credentials sign-in + Google OAuth; `?reset=1` success banner |
| `/register` | Client | Two paths: new org (becomes owner) or `?invite=<token>` (join as invited role) |
| `/forgot-password`, `/reset-password` | Client | Token-based reset (always-200 enumeration defense) |
| `/dashboard` | Server | Thin wrapper → `HomeDashboard` |
| `/vms` | Client | Unified VM list via `ResourceTable type="vm"` + auto-stop schedules |
| `/storage` | Client | Unified bucket/container list — **strictly read-only** |
| `/billing` | Client | **Cloud cost analytics** (not subscription): summary cards, 6-month trend, per-service donuts, provider comparison, CSV export |
| `/optimization` | Client | Savings dashboard (1,181 ln): KPIs, tag compliance, forecast, recommendations (idle/right-size/tags) with dismiss/snooze/re-open/export + "Request action" |
| `/alerts` | Client | Budget-alert config with live triggered state; admin create/edit/delete |
| `/anomalies` | Client | Cost-anomaly review; status tabs; acknowledge/dismiss |
| `/security` | Client | Posture: public buckets + open risky ports; severity groups; scan-now; export |
| `/iac-drift` | Client | Terraform drift (849 ln): upload tfstate per account, on-demand check, typed findings, resolve/delete/export |
| `/kubernetes` | Client | 3 tabs: Clusters (cards, sync, delete behind 2FA, connect), Nodes, Pods (live restart + `PodLogsSheet`) |
| `/audit-log` | Client | Searchable/filterable audit trail; expandable JSON rows; CSV export |
| `/action-requests` | Client | Approval queue: status filters, 30s auto-refresh, Preview/Approve/Reject/Execute (2FA); "cannot approve your own" surfaced |
| `/copilot` | Client | Full-page AI chat: transcript, 8 suggested prompts, history sidebar, copy-answer |
| `/executive` | Client | Executive summary: KPI cards, spend-by-provider, top cost drivers, security posture, savings, next actions; Excel export |
| `/plans` | Server + Client | In-console plan management: Free/Pro/Enterprise, subscription state, Stripe Checkout/Portal, trial/past-due messaging |
| `/settings` | Server + Client | `SettingsClient` (1,509 ln): Billing, Cloud accounts, 2FA, Webhooks, Slack, Profile, Team |
| `/onboarding` | Server + Client | First-run wizard (`OnboardingWizard.tsx`, 768 ln) |
| 404 / error | Server / Client | Branded not-found; global error boundary with retry |

### 8.2 Layout & navigation

- **Root layout** (`src/app/layout.tsx`): Inter (`--font-sans`) + JetBrains Mono (`--font-mono`) only; wraps everything in **`ThemeProvider`** (passes CSP nonce), mounts the **sonner** `Toaster` and Vercel `Analytics`; full metadata/OG/Twitter + JSON-LD `SoftwareApplication`; title template `%s | Panoptes Beta`.
- **DashboardShell** (`src/components/layout/DashboardShell.tsx`): wraps children in `SubscriptionProvider`; skip-to-content link; fixed 240px sidebar; sticky topbar slot; `<main id="main-content">` centered at `max-w-[1440px]`.
- **Sidebar** (`src/components/layout/Sidebar.tsx`): renders `NAV_GROUPS` from the single source of truth `src/lib/navigation.ts`:
  - *Overview* → `/`
  - **Inventory:** Virtual machines, Storage, Kubernetes
  - **Cost:** Cost analysis, Cost anomalies, Savings
  - **Risk & operations:** Security, Terraform drift, Alerts, Approvals
  - **Insights:** Executive report, AI Copilot
  - **Organization:** Audit log, Plans, Settings
  - Footer: Documentation, System status
  - Each item shows a **lock icon** when the route maps to a paid feature the org's plan lacks (`routeFeatureFor()` + subscription context). Mobile: hamburger + slide-in `Sheet`.
- **Topbar / AppTopbar**: sticky `h-14` header; global search with **Ctrl/Cmd+K** focus; `SyncStatus` freshness; compact **`ThemeToggle`**; user dropdown. `AppTopbar` actually wires search (250ms debounce → `/api/search`, keyboard nav, race guarding).
- **PublicShell**: frame for non-console public pages (404, error, status, privacy, terms).
- The `(auth)` group has **no layout.tsx** — each auth page renders its own centered card.

### 8.3 Key shared components (`src/components/`)

| Component | Role |
|---|---|
| **HomeDashboard** (494 ln) | The Overview screen: "Needs attention" list, key-metric `StatCard`s, cloud-coverage table, `ResourceMapStrip`, recent activity; distinct empty states |
| **AiChatPanel** (305 ln) | Floating AI launcher (bottom-right) on every dashboard route; probes `/api/ai/config`; answers rendered **plain-text only** (prompt-injection defense) |
| **ResourceTable** (1,118 ln) | The workhorse table for VMs/storage/k8s nodes/pods: sortable columns, filters, debounced search, pagination, deep-link params, CSV export, expandable rows, live VM actions with `TwoFactorPrompt`, `ScheduleVmDialog` |
| **ConnectCloudAccountModal** (565 ln) | Connect/re-auth AWS/GCP/Azure/DigitalOcean/Hetzner/Linode; per-provider tabs + credential fields + inline setup instructions + BigQuery billing-export fields; server connection-test before save |
| **TwoFactorPrompt** | Accessible dialog collecting a 6-digit TOTP code before destructive actions |
| **ScheduleVmDialog** | Per-VM daily auto-stop scheduling in an IANA timezone |
| **StatCard / StatusBadge / EmptyState / SkeletonLoader** | Metric cards, status pills, empty states, loading skeletons |
| **ResourceMapStrip** | Flat stacked bar of resource distribution across clouds (with a text legend repeating every number for a11y) |
| **SecuritySummaryCard / K8sSummaryCard** | Overview wrappers ("0" worded as "no open findings", never "secure") |
| **ProviderIcon / ProviderChip / Logo** | Inline-SVG vendor marks (CSP-safe), icon+label pills, theme-swapped brand mark |
| **AnomalyBanner / BetaBadge** | ⚠️ Implemented but **orphaned** (zero imports) |

**Sub-groups:**
- `charts/` (Recharts): `chartTheme.tsx` (provider brand colors from CSS vars, 8-step categorical ramp, theme-aware tooltip), `CostTrendChart`, `CostByServiceChart`, `ProviderComparisonChart`.
- `k8s/`: `ConnectClusterDialog` + `PodLogsSheet` (**used**); `DeploymentTable` + `NamespaceTable` (**orphaned** — implemented, no imports; functionality lives in the CLI).
- `billing/` (client paywall layer): `SubscriptionProvider`, `FeatureGate` (swaps gated pages for `UpgradePrompt`), `UpgradePrompt`, `TrialBanner`, `PlanLocked`, `LockedStatCard`, `billingClient.ts` (Stripe redirect helpers).
- `landing/`: `LandingPage.tsx` (749 ln — the whole marketing site), `ProductTour.tsx` (real console screenshots with light+dark captures), `Reveal.tsx` (scroll-reveal, motion-reduce aware).
- `docs/`: `DocsClient.tsx` (804 ln — a self-contained documentation app).

### 8.4 UI primitives & design system

`src/components/ui/` (shadcn/ui; `components.json`: style **new-york**, baseColor **zinc**, CSS variables, lucide icons). **22 primitives present:** avatar, badge, button (cva variants), card, dialog, drawer (vaul), dropdown-menu, input, label, select, separator, sheet, skeleton, sonner, switch, table, tabs, textarea, toast, toaster, tooltip.

> **Dead primitives:** toasts everywhere use **sonner**; the Radix `toast.tsx`/`toaster.tsx` + `src/hooks/use-toast.ts` are legacy/unused. `drawer.tsx` and `tooltip.tsx` have no consumers.

### 8.5 Theming (light/dark — currently being finalized)

- **`ThemeProvider`** (`src/components/ThemeProvider.tsx`): next-themes with `attribute="class"`, `defaultTheme="system"`, `enableSystem`, `enableColorScheme`, `disableTransitionOnChange`, `storageKey="panoptes-theme"`, CSP nonce forwarded from the root layout.
- **`ThemeToggle`** (`src/components/ThemeToggle.tsx`): dropdown radio group **Light / Dark / System** (Sun/Moon/Monitor icons), `compact` icon-only variant in the Topbar, hydration-safe. Also on the Landing and Docs headers.
- **Token system** (`src/app/globals.css`, the "Operations Atlas" design): light values on `:root, html.light`; dark overrides on `html.dark`. Neutral-first surfaces, **one industrial-blue action hue**, amber reserved for warnings, cost figures rendered as neutral data. Semantic token families: `surface`, `provider.*`, `brand`, `control`, `focus`, `modal`, `code`, `log`, `success/warning/error/info` (each with `muted` + `border`), `marketing.*`, `feature.*`, `category.*`, chart tokens, `sidebar.*`. `prefers-reduced-motion` handling and per-theme chart palettes included.

### 8.6 Signature UX flows

- **Onboarding wizard:** provider-selection cards (AWS/GCP/Azure, each independently skippable) → per-provider credential form with copy-accurate numbered setup instructions → finish summary → "Go to Dashboard". *(Note: the docstring advertises a "one-click demo-data path" that is not in the code — §13.)*
- **Connect a cloud account:** Settings → Connected cloud accounts → `ConnectCloudAccountModal` → per-account Test / Sync now / re-authenticate / disconnect.
- **AI Copilot:** two surfaces (floating panel + full `/copilot` page), one backend (`POST /api/ai/query`).
- **Paywall/trial:** `SubscriptionProvider` → sidebar lock icons → `FeatureGate` swaps gated pages for `UpgradePrompt` → `/plans` → Stripe Checkout → poll for webhook activation → `TrialBanner` countdown.

---

## 9. The Panoptes CLI

A standalone package at `packages/cli` — a **thin, table-driven HTTPS client** for the hosted dashboard. It contains **no cloud SDKs and no business logic**; it maps terminal commands onto the existing Next.js `/api/*` routes.

### 9.1 Package facts (`packages/cli/package.json`)

- **Name:** `panoptes-cli` (published **unscoped** on npm — the `@panoptes` scope belongs to another developer) · **Version:** 0.1.2 · **Type:** ESM · **License:** UNLICENSED.
- **Binaries:** `pnpt` and `panoptes` (both → `dist/bin.js`).
- **Engines:** Node **≥ 22**.
- **Runtime dependencies: NONE** (pure Node built-ins). Dev-only: `@types/node`, `typescript`.
- **Scripts:** `build` = `tsc`, `test` = `build && node --test tests/*.test.mjs`, `prepack` = `build`.
- **Install:** `npm install -g panoptes-cli` → use `pnpt` or `panoptes`. From the repo: `npm run cli:build` then `npm run cli -- <args>`.

### 9.2 Architecture

- **Parser:** Node's built-in `node:util` `parseArgs` (no commander/yargs). Options are built dynamically from each command's fields.
- **Table-driven dispatcher:** `src/commands.ts` declares one `COMMANDS` array; loops generate command families. `src/main.ts` parses → normalizes aliases/provider prefixes → matches a command → validates flags → resolves profile/server/timeout → builds a `Client` → handles 4 **local** verbs inline (profile/register/login/logout) → for API commands maps flags to path/query/body → confirm/2FA/password prompts → request → render or stream a download.
- **Files:** `bin.ts` (shebang entry + EPIPE/error handler), `main.ts` (263 ln orchestration), `commands.ts` (204 ln registry), `client.ts` (fetch client, login/logout, `ApiError`), `config.ts` (config file, server-URL validation, profiles), `session.ts` (per-server session store, Windows DPAPI), `output.ts` (tables/JSON/colors/spinner), `help.ts`, `prompt.ts` (interactive + hidden prompts, confirm).

### 9.3 Commands (140 registry commands + 6 local verbs)

Every registry command is verified by `tests/contracts.test.mjs` to map to a real `src/app/api/**/route.ts` exporting the matching HTTP method. **Global options:** `--server`, `--profile`, `--json`/`--output`, `--timeout`, `--yes`, `--non-interactive`, `--no-color`, `--help`, `--version`. Export commands add `--file` (+ `--overwrite`).

Representative command groups (full detail in `panoptes-cli.md`):

| Group | Example commands |
|---|---|
| **Local/auth** | `login`, `logout`, `register`, `profile [set\|use\|list]` |
| **Status/dashboard/search** | `status` (alias `health`), `whoami`, `overview`, `search QUERY` |
| **Inventory** | `resources list/stats/export`, `vm list`, `storage list` |
| **VM power** | `vm start/stop/restart ID` (2FA + confirm; provider-prefixed allowed) |
| **Cloud accounts** | `accounts list/connect/update/test/sync/disconnect` |
| **Billing/subscription** | `billing summary/trend/by-service/forecast/plans/invoices/export/checkout/portal`, `subscription show` |
| **Schedules** | `schedules list/create/update/delete` (VM auto-stop) |
| **Alerts/anomalies** | `alerts list/create/update/reset/delete`, `anomalies list/acknowledge/dismiss` |
| **Security** | `security summary/findings/scan/acknowledge/resolve/export` |
| **Optimization** | `optimization summary/list/scan/update/export` |
| **Approvals** | `approvals list/request/approve/reject/execute/dry-run` |
| **IaC/drift** | `iac list/upload/check/delete`, `drift summary/findings/resolve/export` |
| **Kubernetes (17)** | `k8s clusters list/connect/delete/sync`, `k8s nodes/pods/namespaces/metrics/events/logs`, `k8s pod restart/delete`, `k8s deployments list/scale/rollout/rollback/restart` |
| **AI copilot** | `ai ask QUESTION`, `ai history`, `ai config` |
| **Reports (12)** | `reports executive/export/pdf`, `reports scheduled …`, `reports share-links …` |
| **Audit/team/orgs/sessions** | `audit list/export`, `team list/role`, `invitations …`, `orgs list/switch/transfer/delete`, `sessions list/revoke/sign-out-everywhere` |
| **Integrations** | `slack …`, `webhooks …`, `deliveries show/retry` |
| **Account/security** | `account export/delete/password/register/forgot-password/reset-password`, `account 2fa status/enroll/enable/disable` |

**Aliases & provider prefixes:** a leading `aws`/`azure`/`gcp` scopes a command to that provider (VM/storage, `accounts`, provider-field commands). Provider-prefixed VM actions run `verifyProviderVm()` — they page the inventory to confirm the ID belongs to that provider **before** acting. `health`→`status`, `aws s3`→`aws storage`, `iac states`→`iac`.

### 9.4 Authentication & config

- **Auth:** NextAuth **credentials (email + password) with CSRF** — *not* API keys. `login` does `GET /auth/csrf` → `POST /auth/callback/credentials` → `GET /auth/session`, keeping only the `next-auth.session-token` cookies. Server-side roles/plan/2FA are preserved because the CLI reuses the same cookie routes as the dashboard. **No bearer tokens exist yet** (scoped API keys are future scope).
- **2FA:** for `twoFactor:true` commands, the CLI checks `GET /settings/two-factor` and prompts a hidden 6-digit code sent as the **`x-2fa-code`** header. `--yes` cannot bypass 2FA.
- **Config file:** `~/.panoptes/config.json` (override via `PANOPTES_CONFIG_DIR`), shape `{ current?, profiles: { NAME: { server } } }`, written atomically, dir `0700` / file `0600`, profile names validated (rejects `__proto__`/`constructor`/`prototype`).
- **Session store:** `~/.panoptes/sessions/<sha256(server)>.json`. **Windows:** encrypted with CurrentUser **DPAPI** (spawned PowerShell `ProtectedData`). **Linux/macOS:** owner-only plaintext (`0600`) — no OS keychain. **Password is never persisted.**
- **Server resolution precedence:** `--server` > `PANOPTES_SERVER` > selected profile > default `https://www.panoptes.software`. HTTPS enforced (HTTP only for localhost); embedded credentials/query/fragment rejected; **redirects never followed** (credentials can't leak cross-host).

### 9.5 Output & exit codes

- **JSON mode** (`--json`): data-only to stdout, colors off, prompts/progress to stderr.
- **Text mode:** aligned tables with priority column ordering, TTY-width adaptation, `…` truncation, a `N row(s). Use --json…` footer. **Server data is sanitized (`clean()` strips control chars) before coloring** — prevents terminal-escape injection.
- **Exit codes:** `0` success, `1` unexpected, `2` invalid usage/config, `3` auth, `4` permission/plan, `5` network/upstream, `6` policy/approval/2FA required, `7` rate-limited, `130` interrupted.

### 9.6 Tests, build & distribution

- **Tests:** Node's built-in `node:test` (4 files, ~358 ln). `contracts.test.mjs` is the parity backbone (asserts every command maps to a real route + method, no duplicate names). `workflows.test.mjs` runs end-to-end login→list→write→2FA→export→logout against a mock NextAuth server. `network.test.mjs` covers server resolution + no-redirect + timeouts. **No real cloud mutations or Stripe transactions.** No coverage tool.
- **Build:** plain `tsc` (ES2022, NodeNext, strict); `dist/` mirrors `src/`.
- **`.smoke-install/`:** a gitignored simulated global install to verify the packed tarball's bin shims launch — currently holds a **stale** `@panoptes/cli@0.1.0-alpha.1` (§13).

### 9.7 CLI gaps & doc-vs-code notes

- **No stub commands** — all 140 are wired and route-verified.
- **Version skew:** local manifest is **0.1.2**; the published npm version reportedly lags (0.1.1) and omits dry-run/rollout/reports/orgs/sessions groups that exist in local source.
- **Proposed-but-unimplemented:** a versioned `/api/v1`, scoped personal access tokens / `PANOPTES_TOKEN` for CI, OS-keychain storage, browser/device-authorization login, and global `--all` / `--dry-run` / `--wait` flags. **None exist in code** — `panoptes-cli.md` §3–§6 describes them as a *future architecture proposal*.
- Google-only accounts cannot sign in via the CLI (no password).

---

## 10. Business Model, Pricing & Monetization

### 10.1 The model in one paragraph

**B2B multi-tenant SaaS, subscription per organization, flat-rate self-serve.** Three public tiers — **Free ($0)**, **Pro ($29/month)**, **Enterprise (custom, sales-led)** — plus a dead legacy **Starter** tier. A 14-day no-card Pro trial is auto-granted at registration, converted via Stripe Checkout, retained through the Stripe Billing Portal, and defended by server-side 402 gating. **Current commercial state: built but not switched on** (Stripe unconfigured → $0 revenue today).

### 10.2 Two naming layers (internal tier vs public plan)

`src/lib/billing/plans.ts` is the single mapping source:

```
internal (MongoDB / entitlements)   →   public (website / console)
free                                →   Free
starter                             →   Starter   (LEGACY — no longer sold)
growth                              →   Pro
enterprise                          →   Enterprise
```

Legacy `"pro"` records normalize to `growth` (never `starter`) so features customers paid for aren't silently stripped.

### 10.3 Plan tiers (verified against `src/lib/billing/entitlements.ts`)

| | **Free** | **Starter** *(legacy, unsold)* | **Pro** (tier `growth`) | **Enterprise** |
|---|---|---|---|---|
| **Price** | $0 forever | not offered | **$29/month** (live from Stripe; $29 fallback) | Custom (annual, sales-led) |
| **Purchase** | automatic | none | Stripe Checkout (owner-only) | `mailto:panoptes.cloud@gmail.com` |
| **Max cloud accounts** | 1 | 3 | unlimited | unlimited |
| **Max resources** | 100 | 2,000 | unlimited | unlimited |
| **Max members (seats)** | 1 | 5 | 25 | unlimited |
| **Audit-log retention** | 7 days | 30 days | 90 days | 365 days |
| **AI queries/day** | 0 | 0 | unlimited | unlimited |
| cost_analytics | – | ✅ | ✅ | ✅ |
| security_scanning | – | ✅ | ✅ | ✅ |
| slack_alerts | – | ✅ | ✅ | ✅ |
| webhook_alerts | – | – | ✅ | ✅ |
| scheduled_reports | – | ✅ | ✅ | ✅ |
| team_collaboration | – | ✅ | ✅ | ✅ |
| ai_copilot | – | – | ✅ | ✅ |
| savings_recommendations | – | – | ✅ | ✅ |
| approval_workflows | – | – | ✅ | ✅ |
| kubernetes | – | – | ✅ | ✅ |
| iac_drift | – | – | ✅ | ✅ |
| advanced_exports | – | – | ✅ | ✅ |
| executive_reports | – | – | ✅ | ✅ |
| custom_roles / sso_saml / scim | – | – | – | ✅ *(flagged, **not built**)* |

**Free = inventory, settings and 7-day audit log only** (no analytics, no AI). The public landing page **derives** its comparison table from this same config, so the website can't disagree with what the console enforces.

### 10.4 Pricing constants

| Constant | Value | Location |
|---|---|---|
| `TRIAL_DAYS` | 14 | `src/lib/billing/plans.ts:21` |
| `TRIAL_REMINDER_DAYS` | 3 | `plans.ts:24` |
| `FALLBACK_PRO_PRICE` | `{ amount: 2900, currency: "usd", interval: "month" }` = $29/mo | `plans.ts:27` |
| `SALES_EMAIL` | `panoptes.cloud@gmail.com` | `PricingClient.tsx:13` |
| Stripe price cache TTL | 10 min | `pricing.ts:15` |

The **Pro price is dynamic**: `src/lib/billing/pricing.ts` reads it live from Stripe so the website, console and checkout can never disagree; it falls back to $29 when Stripe is unconfigured.

### 10.5 Stripe integration — real vs. configured

- **No `stripe` npm dependency.** `src/lib/billing/stripeClient.ts` is a **hand-rolled ~100-line fetch wrapper** (five calls: create customer, create Checkout session, create Billing-Portal session, list invoices, read a price) with Stripe's nested form-encoding and a 15s timeout.
- **Routes are real and hardened:** `checkout` (owner-only, only `plan: "pro"` purchasable, carries remaining trial into `trial_end`, does NOT activate — the webhook does), `portal`, `webhook` (HMAC-SHA256 timing-safe + 300s replay window + `BillingEvent` idempotency ledger + stale-claim recovery), `invoices`, `plans` (public), `subscription`.
- **Webhook events handled (7):** `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`. Defensive translation (`stripeSync.ts`, pure + unit-tested): out-of-order skip, stale-subscription ignore, **unknown price never downgrades a paying customer**, `incomplete`/`paused` never grant a paid tier.
- **⚠️ THE CRITICAL GAP — Stripe is not configured, so no payments can occur.** All `STRIPE_*` vars are blank/commented in `.env.example`, `.env`, `.env.local`. Consequences (all verified): `stripeConfigured()` = false → checkout/portal/webhook return **503** → the UI shows a **disabled "Payments not enabled"** button → **revenue today = $0**. No Stripe test-mode acceptance has ever been run.

### 10.6 Monetization mechanics

- **Trial:** every new org gets one 14-day Pro trial, no card, at registration; one per org, non-extendable (`$setOnInsert` + upsert); invitations don't grant a trial; reminder at ≤3 days; hourly cron downgrades on expiry. `scripts/migrate-grant-trials.ts` retro-grants trials to pre-billing orgs (a **deployment prerequisite**).
- **Effective-tier enforcement:** `getEffectiveTier()` maps `past_due`/`cancelled` → free, expired `trialing` → free immediately, with a 1-day grace for Stripe-managed trials. Every path funnels through `getOrgEntitlement()`.
- **Feature gating (402):** `requireFeature(session, feature)` runs **before any work** on **73 non-test source files** — "hiding the menu item is not enforcement." A static-analysis regression test (`gateCoverage.test.ts`) fails if any gated handler loses its check. A deep-layer `k8sGuard` checks every K8s provider call.
- **Quantity limits actually enforced:** `maxCloudAccounts` (on create), `maxResources` (deterministic trim on sync), `maxMembers` (on invite + accept), `auditLogRetentionDays` (rows hidden, not deleted — upgrading restores them). **`aiQueriesPerDay` is declared but never metered** (Free is blocked by the `ai_copilot` feature gate instead).
- **Downgrade is non-destructive:** data is hidden, not deleted; the next sync refills inventory.
- **Who can pay:** **owner only** (`canManageBilling(role) === role === "owner"`).
- **Subscription lifecycle:** `signup → trialing → active` (via Checkout) / `→ free` (expired) ; `active → past_due` (payment failed) `→ active` (recovered) ; `active → cancelled`. Dunning: `invoice.payment_failed` sets `past_due` + 3-day-throttled email; `invoice.paid` auto-recovers.
- **Demo provisioning:** `scripts/grant-demo-pro.ts` gives the seeded demo org permanent Pro (works around the seed not creating a Subscription record).

### 10.7 Competitive positioning

| Competitor | Their strength | Panoptes differentiation |
|---|---|---|
| CloudHealth (Broadcom), Cloudability (IBM), Flexera | Enterprise-grade, deep | Expensive, slow to deploy, unaffordable for mid-market/MSPs |
| Spot.io, CAST AI, ProsperOps, nOps | Strong automation / savings-share | Often single-cloud or automation-only; Panoptes is a unified governance + security + AI pane |
| Vantage, Finout | Developer-friendly, modern UX | Cost-focused; Panoptes bundles cost + security + drift + K8s + AI |
| Kubecost / OpenCost | Kubernetes cost, OSS pull | Kubernetes-only; Panoptes covers K8s *and* the rest |
| Hyperscaler-native (AWS Cost Explorer, Azure Cost Mgmt) | Free, built-in | Single-cloud by definition — can't unify multi-cloud |

**Positioning:** *"The unified multi-cloud control room for teams that can't afford an enterprise FinOps suite — cost, security, drift, Kubernetes, and an AI assistant in one product, deployable in an afternoon, priced for mid-market and MSPs."* Differentiation = **breadth + affordability + AI + MSP-friendliness**, not "beat CloudHealth at the enterprise game."

### 10.8 The strategic exposure (honest)

The 2026 business plan identified three blockers to selling: **multi-tenancy** (✅ resolved), **self-serve billing** (✅ code resolved, ⚠️ not configured), and **actionable/provable savings** (❌ still open). There is **no realized-savings counter** (only `estimatedMonthlySavings`), no Reserved-Instance/Savings-Plan coverage analysis, and idle estimates are static with unmeasured utilization. At $29/month, Panoptes today monetizes **unified visibility**, not **proven ROI** — which the plan warned is the commoditized half (*"'Showing' is commoditized; 'saving' is not"*).

> **Do not present as fact:** the docx pricing tiers ($99–$999, never shipped), the docx MRR/ARR table (assumes ~$500 ARPA vs the real $29), the docx market figures (self-labelled directional), any named customer/logo, `ROADMAP.md`'s "Stripe deferred/missing" status, or the Enterprise SSO/SAML/SCIM/custom-roles rows (all unbuilt).

---

## 11. Deployment, Configuration & Operations

### 11.1 Prerequisites

Node.js **20+** (CLI needs **22+**), npm, MongoDB **6+**, optional Docker.

### 11.2 Key environment variables (see `.env.example`)

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `NEXTAUTH_URL` | Public application URL (drives cookie `Secure`/HSTS) |
| `NEXTAUTH_SECRET` | JWT/session signing secret |
| `CREDENTIAL_ENCRYPTION_KEY` | Primary AES-256 credential-vault key (64 hex chars) |
| `CREDENTIAL_ENCRYPTION_KEYS` / `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY` | Rotation key slots |
| `GROQ_API_KEY` / `GROQ_MODEL` | AI Copilot (Groq via OpenAI SDK) |
| `SMTP_HOST/PORT/USER/PASS/FROM` | Email delivery (optional; silently skipped if unset) |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PRICE_PRO` | Subscription billing (**currently unset**) |
| `SYNC_INTERVAL_MINUTES` / `SECURITY_SCAN_INTERVAL_MINUTES` | Cron cadence |
| `CSP_ENFORCE` | Turn CSP from Report-Only to enforcing |
| `WEBHOOK_ALLOW_PRIVATE_URLS` | Dev opt-out of the SSRF guard |
| `ALLOW_MOCK_ACCOUNTS` | Gate for creating mock accounts via API |

> ⚠️ Older docs mention `ENCRYPTION_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` — **the code uses `CREDENTIAL_ENCRYPTION_KEY` and `GROQ_API_KEY`.**

### 11.3 Commands

```bash
npm ci                 # install from lockfile
npm run dev            # Next dev server
npm run build          # production build (ESLint skipped — run lint separately)
npm run lint           # next lint
npm run typecheck      # tsc --noEmit (run before/after build, not concurrently)
npm test               # vitest run (app)
npm run cli:build      # build the CLI
npm run cli:test       # CLI tests
npm run seed           # seed demo data (demo-company / admin@demo.local)
```

Deployment: Docker (`Dockerfile`, `output: 'standalone'`), Docker Compose with MongoDB (`docker-compose.yml`), or a VPS process manager (PM2). An nginx example (`nginx.conf.example`) shows proxy header sanitization. **Background cron requires an always-on process** — validate Docker/backups/restore/rollback for the real deployment.

### 11.4 Test coverage

Substantial: `src/lib/__tests__/` plus per-module `__tests__` (billing, notify, security, providers, drift, k8s, ai, http, crypto, redact, lockout, injection, tenantIsolation). Vitest for the app; `node:test` for the CLI. Docs cite ~1,150 tests across 76 files passing at the 2026-10-27 checkpoint. CI runs lint, typecheck, tests, build and Docker build.

### 11.5 Operational documentation (`docs/`)

`ARCHITECTURE.md`, `BILLING.md`, `FEATURE_MATRIX.md`, `IMPLEMENTATION_STATUS.md`, `NOTIFICATIONS.md`, `DEPLOYMENT_RUNBOOK.md`, `INCIDENT_RESPONSE.md`, `LOCAL_SETUP.md`, `GCP_BILLING_SETUP.md`, `CLI_MAINTAINERS.md`, `SECURITY_FIXES_2026-10-27.md`, `CLOUD_VERIFICATION_2026-10-27.md`, `CLAIMS_REVIEW_2026-10-26.md`, `REPOSITORY_AUDIT.md`, `REMEDIATION_PLAN.md`, `Redemtion_plan.md`, `Report.md`.

---

## 12. Current State: Complete / Partial / Missing

A conservative module-by-module reality check (the product's own docs stress this discipline).

| Module | Reality |
|---|---|
| **Authentication** | ✅ Complete: credentials + optional Google OAuth, JWT + server-side sessions, reset, lockout, rate limiting |
| **Organizations & tenancy** | ✅ Complete: `organizationId` scoping, multi-org switch, ownership transfer, cascade delete, invitations |
| **Cloud connections** | ✅ AWS/Azure/GCP/DigitalOcean/Hetzner/Linode live adapters + mock; encrypted credentials; connection tests. ⚠️ No AssumeRole/role-ARN onboarding; permission-scope display limited |
| **Inventory** | ✅ VM + storage with filtering/pagination/search/exports. ❌ No databases/disks/load-balancers/public-IPs as first-class types |
| **VM operations** | ✅ Start/stop/restart/scheduling with audit + role/2FA. Success depends on provider permissions |
| **Billing (cloud cost)** | ✅ Summary/breakdown/trend/forecast/history/export. ⚠️ Forecast is linear run-rate, not ML |
| **Cost anomalies** | ✅ Baseline detection surfaced on dashboard/anomaly pages |
| **Optimization** | ✅ Recommendation model, scan, savings summary, evidence, export. ⚠️ Static estimates, unmeasured utilization, not realized savings |
| **Security posture** | ✅ Rule-based scanning + statuses + severity + export. ⚠️ Not a full CSPM; `no_mfa` skipped |
| **IaC drift** | ✅ Upload, encrypted state, comparison, findings, export. ⚠️ No Terraform-patch generation; **export has a tenant-scoping bug** |
| **Kubernetes** | ✅ Cluster/namespace/node/pod/deployment/events/metrics/logs/scale/restart/delete/rollout/rollback via API + CLI. ⚠️ Some web controls not mounted; no pod terminal |
| **AI Copilot** | ✅ Grounded, rate-limited, plan-gated. ⚠️ Needs a working Groq key; no model fallback |
| **Executive reports** | ✅ Aggregation + spreadsheet + PDF + scheduled email + share links at API level. ⚠️ No full web scheduling screen; PDF not wired to the web export button |
| **Approval remediation** | ✅ Model, state machine, role gates, dry-run, execution. ⚠️ Direct VM controls/schedules bypass approval by design; some provider actions may 501 |
| **Alerts & integrations** | ✅ Email, Slack, HMAC webhooks with retry/backoff/delivery history. ⚠️ No Teams/Jira/PagerDuty; no cooldowns |
| **Commercial layer** | ✅ Subscription model, plan matrix, entitlements, Stripe checkout/portal/webhook code. ❌ **Stripe unconfigured → no real payments; no test-mode acceptance** |
| **CLI** | ✅ 140 commands, cookie auth, DPAPI sessions, tests. ⚠️ Published npm version lags local source; no token auth |
| **Theming** | 🚧 Light/dark/system theme system implemented (next-themes + tokens); consumer migration in progress |
| **Operations** | ✅ Health endpoint, status page, Docker/Compose, runbooks, structured logging, incident docs |

**Genuinely missing (not started):** SAML SSO, SCIM, custom/fine-grained roles, WebAuthn, org IP allowlists, API keys/Bearer tokens, percentage-of-spend & savings-share pricing, realized-savings tracking, RI/Savings-Plan coverage analysis, cost allocation/showback by team/project/tag, remote Terraform state backends, pod terminal/exec, compliance (CIS/SOC2) reporting.

---

## 13. Known Bugs & Documentation Drift

### 13.1 Bugs / issues found in code

1. **Cross-tenant leak in drift export** — `src/app/api/iac-drift/export/route.ts:16` uses `DriftFinding.find({})` with **no organization filter**. (The equivalent security export documents having fixed exactly this class of bug.) **Should be fixed.**
2. **Duplicate/inconsistent CSP** — `next.config.mjs` emits a looser static CSP (`unsafe-inline`/`unsafe-eval`, `X-Frame-Options: SAMEORIGIN`) alongside the stricter nonce-based middleware CSP; the middleware CSP is **Report-Only by default**. Production CSP verification is outstanding.
3. **`aiQueriesPerDay` is a dead limit** — declared, set per tier, has a 402 branch, but **no route ever meters it**.
4. **`audit_log_extended` feature key is unused** — retention is enforced numerically instead.
5. **Vestigial `starter` in the upgrade map** — `checkFeatureAccess().reason` can say "Upgrade to Starter"; today no user-facing path surfaces it (the consumer discards `.reason`), but it's a latent leak.
6. **Reset-password comment vs code** — a comment claims "constant-time comparison" but the code uses `===` on the (already SHA-256) hash. Low risk.
7. **Orphaned components** — `AnomalyBanner.tsx`, `BetaBadge.tsx`, `k8s/DeploymentTable.tsx`, `k8s/NamespaceTable.tsx` are implemented but have zero imports. **Unused UI primitives:** `ui/drawer.tsx`, `ui/tooltip.tsx`, legacy Radix `ui/toast.tsx` + `ui/toaster.tsx` + `hooks/use-toast.ts`.
8. **Docstring drift:** `/onboarding` advertises a "one-click demo-data path" not present in code; `/kubernetes` empty state mentions spinning up a mock cluster, but there's no such button.
9. **Stale CLI artifacts:** `.smoke-install/` and `panoptes-cli-0.1.0-alpha.1.tgz` use the old scoped name `@panoptes/cli@0.1.0-alpha.1`; the real package is `panoptes-cli@0.1.2`.

### 13.2 Documentation drift (older docs vs current code)

| Doc says | Code reality |
|---|---|
| `docs/ARCHITECTURE.md`: 2 roles (`admin`/`viewer`), `ENCRYPTION_KEY`, 8 models, OpenRouter | 4 roles, `CREDENTIAL_ENCRYPTION_KEY`, 28 models, Groq |
| `ROADMAP.md`: "Stripe payments — DEFER/Missing" | Fully built (without the SDK) at `src/lib/billing/stripeClient.ts`, just unconfigured |
| `ROADMAP.md`: `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Not used (hosted Checkout/Portal needs no publishable key) |
| `MISSING_AND_INCOMPLETE_FEATURES.md` §2: org switch/delete/transfer/sessions "Missing" | All implemented |
| Business plan docx: product "CloudUnify", single-tenant, $99–$999 tiers | Renamed Panoptes, multi-tenant, $0/$29/custom |
| Metadata references `/icon.jpg` + `/logo.jpg` | Assets are PNGs (`public/logo.png`, `src/app/icon.png`) |

The product's own `PANOPTES_PRODUCT_OVERVIEW.md` deliberately records these conflicts rather than hiding them; this guide follows the same policy.

---

## 14. Repository Map & Glossary

### 14.1 Where to look for what

| Concern | Location |
|---|---|
| Product narrative / pitch | `src/components/landing/LandingPage.tsx`, `PANOPTES_PRODUCT_OVERVIEW.md`, `PANOPTES_BUILD_PLAN.MD` |
| Public positioning (conservative) | `README.md` |
| Architecture & security model | `docs/ARCHITECTURE.md`, `src/middleware.ts`, `src/lib/session.ts`, `src/lib/crypto.ts` |
| Provider contract | `src/lib/providers/types.ts` |
| Sync engine | `src/lib/sync/engine.ts`, `src/lib/sync/scheduler.ts` |
| Plan/entitlement enforcement | `src/lib/billing/entitlements.ts`, `plans.ts`, `gate.ts` |
| Stripe | `src/lib/billing/stripeClient.ts`, `webhookProcessor.ts`, `stripeSync.ts` |
| Approval engine | `src/lib/approval/engine.ts` |
| AI context boundary | `src/lib/ai/context.ts`, `client.ts` |
| Security rules | `src/lib/security/rules.ts` |
| Executive report | `src/lib/reports/executiveReport.ts` |
| Data models | `src/models/*.ts` (28 files) |
| API surface | `src/app/api/**/route.ts` (~111 files) |
| Console UI | `src/app/(dashboard)/**`, `src/components/**` |
| Theming tokens | `src/app/globals.css`, `tailwind.config.ts`, `src/components/ThemeProvider.tsx` |
| CLI | `packages/cli/src/**`, `panoptes-cli.md`, `docs/CLI_MAINTAINERS.md` |
| Seed / migrations | `scripts/*.ts` |
| Feature status | `docs/FEATURE_MATRIX.md`, `docs/IMPLEMENTATION_STATUS.md`, `PROJECT_COMPLETION_STATUS.md` |

### 14.2 Glossary

- **FinOps** — the practice of managing cloud spend (visibility → optimization → accountability).
- **CSPM** — Cloud Security Posture Management; Panoptes is a focused "CSPM-lite".
- **IaC drift** — divergence between declared infrastructure-as-code (Terraform) and live resources.
- **Tenant / Organization** — the isolation boundary; every record is scoped by `organizationId`.
- **Effective tier** — the plan a user actually gets after accounting for trial expiry / past-due / cancellation.
- **Bound target** — an approved action re-validated at execution so the resource can't change between approval and execution.
- **Cache-first sync** — read from the Mongo snapshot, not live cloud APIs, except for immediate actions.
- **Mock provider** — deterministic seeded demo data requiring no cloud credentials.

### 14.3 Final one-paragraph description

**Panoptes** is a multi-tenant SaaS cloud-operations console for startups, SMBs, DevOps agencies and platform teams managing AWS, Azure, GCP, DigitalOcean, Hetzner and Linode. It synchronizes provider data into a unified MongoDB model so teams can understand resources, spend, anomalies, savings opportunities, security findings, Terraform drift and Kubernetes state from one dashboard — then act safely through approvals, audit logs, 2FA and a data-grounded AI assistant, with a 140-command CLI for automation. The repository proves a substantial, well-hardened, heavily-tested working product with a demo mode, but it does **not** yet prove named real-world customers, complete enterprise CSPM/compliance coverage, or a live payment path — Stripe is code-complete but unconfigured, and the "provable savings" story is still open.

---

*End of guide. This document reflects the source tree as reviewed on 2026-10-31. Verify time-sensitive claims (pricing, Stripe configuration, version numbers, test counts) against the live code and environment before acting on them.*
