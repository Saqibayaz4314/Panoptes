# Panoptes - Product Overview and Reality-Based Project Brief

**Audit date:** 2026-09-27  
**Repository:** `d:\client\Panoptes`  
**Purpose:** This document explains what Panoptes actually is, who it is designed for, which problem it solves, how the product solves it, and what is implemented versus partial or planned.

> **Accuracy note:** This brief is based on the current source tree, package configuration, domain models, API routes, tests, and repository documentation. Some older documents use earlier terminology or claim a feature is complete while the newer source and feature matrix show partial implementation. Where that happens, this document follows the current implementation and explicitly records the uncertainty.

---

## 1. Executive Summary

Panoptes is a web-based, multi-tenant cloud operations platform for teams that run infrastructure across AWS, Azure, Google Cloud, DigitalOcean, Hetzner, and Linode. It gives an engineering team one authenticated dashboard for:

- Cloud resource inventory
- Current and historical cloud spend
- Cost anomalies and savings recommendations
- Security posture findings
- Terraform/IaC drift
- Kubernetes cluster visibility and selected operations
- Alerts, audit trails, reports, and natural-language cloud questions

In simple terms, Panoptes is intended to reduce the operational burden of managing cloud infrastructure from several consoles and tools. It does this by syncing provider data into a normalized MongoDB-backed view, then presenting that data through a single Next.js dashboard.

The product is **not only a monitoring dashboard**. Its strongest product combination is:

1. **FinOps:** understand spend, detect waste, forecast cost, and receive savings opportunities.
2. **Cloud security:** identify exposed storage and risky network rules.
3. **Infrastructure governance:** compare Terraform state with live resources and keep an audit trail.
4. **Cloud operations:** inspect and perform selected VM and Kubernetes actions with authorization controls.
5. **Executive visibility:** turn technical cloud data into a spend, savings, and security summary.

---

## 2. What Product Is This?

### Product name

**Panoptes**

The name and branding position it as an "all-seeing" or unified view of cloud infrastructure.

### Product category

Panoptes sits across several related categories:

- Multi-cloud management console
- Cloud operations dashboard
- FinOps and cloud cost optimization tool
- Cloud security posture visibility tool
- Infrastructure drift detection tool
- Kubernetes operations and observability surface

It is best described as an **affordable cloud FinOps, security, and operations console for growing engineering teams**, rather than as a full replacement for every specialist product in observability, SIEM, CSPM, or enterprise cloud governance.

### Core promise

The repository's product definition can be summarized as:

> Connect cloud accounts, see resources and spend in one place, discover waste and security risks, and turn findings into clear next actions.

### What Panoptes is not

Based on the code and documented scope, Panoptes is not currently:

- A general-purpose application performance monitoring platform
- A log-management or SIEM platform
- A complete compliance certification platform
- A fully automated infrastructure-remediation engine
- A complete Kubernetes terminal or developer shell
- A proven list of named enterprise customers

---

## 3. Who Are the Clients?

### Intended client segments

The repository defines these target customers and users:

| Client segment | Why Panoptes is relevant |
| --- | --- |
| Startups with roughly 5-50 engineers | They often have meaningful cloud complexity but no dedicated FinOps or cloud security team. |
| Small and medium businesses with growing cloud bills | They need cost visibility and basic security controls without enterprise-tool pricing. |
| Teams spending approximately $2,000-$100,000 per month on cloud | At this level, idle resources, unexplained spend, and configuration mistakes have material financial impact. |
| DevOps or platform teams | They need one view across accounts, regions, providers, clusters, and infrastructure state. |
| DevOps agencies managing multiple client estates | A tenant boundary and provider-neutral inventory can support separate client workspaces, subject to the product's current organization model. |
| CTOs, founders, and engineering managers | Executive reports expose spend, trends, potential savings, security posture, and recommended actions. |
| Cloud and FinOps engineers | They need detailed resource, billing, anomaly, optimization, and drift data. |
| Security-conscious administrators | They need findings, remediation guidance, audit logs, role controls, and 2FA for risky actions. |

### Actual named clients: what the repository proves

The repository does **not** contain a verified list of real paying customers, production tenants, client logos, usage numbers, testimonials, or case studies.

The string `Azure Client A` appears in `scripts/seed.ts`, but it is a seeded mock account label, not evidence of a real customer. The landing page also displays recognizable technology-company names, but those are presentation content and not proof that those companies use Panoptes.

Therefore, the accurate statement is:

> Panoptes has clearly defined target customer profiles, but this repository does not provide evidence for specific real-world clients.

### Main users inside a client organization

- **Owner/admin:** connects accounts, manages team members, performs write actions, approves operations, and handles security settings.
- **Member:** can perform permitted operational workflows where the role gate allows it.
- **Viewer:** read-only access to dashboards and findings.
- **FinOps or finance stakeholder:** reviews spend, budget alerts, anomalies, forecasts, and exports.
- **DevOps/platform engineer:** manages resources, syncs accounts, reviews drift, and operates Kubernetes.
- **Security stakeholder:** reviews critical and high findings and tracks resolution.
- **Executive stakeholder:** consumes the executive report and high-level next-action summary.

The exact role vocabulary has evolved over the project. Current source code uses organization-scoped roles including `owner`, `admin`, `member`, and `viewer`; some older documentation still describes only `admin` and `viewer`.

---

## 4. The Problems Panoptes Was Built To Solve

### Problem 1: Cloud data is fragmented across provider consoles

A company using AWS, Azure, GCP, DigitalOcean, Hetzner, or Linode must switch between separate consoles, account structures, naming conventions, regions, billing views, and security tools. This makes basic questions slow to answer:

- What resources do we have?
- Which provider or service is consuming the most money?
- Which resources are stopped, unhealthy, or stale?
- Which cloud account has a security problem?

### Problem 2: Cloud bills rise without a clear explanation

Cloud billing is often difficult to connect to the actual infrastructure that produced it. Teams may see a higher bill but not quickly know whether the cause is:

- A new service
- A usage spike
- An idle virtual machine
- Over-provisioning
- A forgotten non-production environment
- A provider or service-specific anomaly

### Problem 3: Waste remains invisible until someone investigates manually

Idle and underused resources continue costing money because no one has a complete, current inventory or a reliable process for reviewing it. Manual review across provider consoles is repetitive and often postponed.

### Problem 4: Security misconfigurations are easy to miss

Public storage and internet-exposed administrative or database ports can create serious risk. Small teams may not have a dedicated cloud security platform or may not continuously review provider-specific network and storage settings.

### Problem 5: Infrastructure drifts away from Terraform or another source of truth

A live resource can change through a console, emergency action, or another automation path while the IaC state remains unchanged. Without drift detection, the team may believe the code represents reality when it does not.

### Problem 6: Operational actions need guardrails

Teams want to start, stop, restart, scale, or delete resources, but direct access to every provider console is inefficient and risky. Actions need authentication, role checks, audit history, and stronger confirmation for destructive operations.

### Problem 7: Technical data is difficult for decision-makers to consume

Founders, CTOs, and managers usually do not want raw SDK payloads or dozens of provider tabs. They need a concise answer about spend, trend, risk, savings, and what should happen next.

### Problem 8: Small teams cannot justify expensive enterprise tooling

The product plan positions Panoptes as a lower-cost alternative for growing teams that need practical visibility and control without adopting a large enterprise suite.

---

## 5. How Panoptes Solves These Problems

### 5.1 One normalized view across AWS, Azure, GCP, DigitalOcean, Hetzner, and Linode

Panoptes uses provider adapters in `src/lib/providers/` to translate provider-specific SDK or REST responses into common shapes such as normalized VMs, storage, costs, and security findings. The dashboard and API routes consume these normalized records instead of calling each provider differently.

The currently supported live cloud providers are:

- AWS
- Google Cloud Platform
- Microsoft Azure
- DigitalOcean
- Hetzner
- Linode

The main live provider surfaces include compute/VMs, storage, and provider billing data (Hetzner exposes no billing API, so its costs are unavailable). A deterministic mock provider is also available for demos and testing.

### 5.2 Cache-first synchronization

The dashboard does not make live cloud SDK calls every time a page loads. Instead:

1. A sync engine connects to each configured provider adapter.
2. It fetches VMs, storage, and cost records.
3. It normalizes and upserts the results into MongoDB.
4. It removes stale records that are no longer present upstream.
5. Dashboard APIs read the synchronized snapshot from MongoDB.

This gives the UI a consistent cross-cloud data model and means the dashboard can still render a previously synchronized snapshot during a provider outage.

Live calls are intentionally retained for operations that must happen immediately, such as VM power actions, Kubernetes actions, connection tests, and manual sync triggers.

### 5.3 Cost intelligence and FinOps recommendations

Panoptes stores cost records by provider, service, account, and period. It provides:

- Current-month totals
- Provider comparison
- Cost by service
- Spend trends
- Month-over-month comparisons
- Linear current-month forecast
- Cost anomaly records based on a baseline comparison
- Budget threshold alerts
- CSV/XLSX-style exports in supported report surfaces

The optimization engine generates recommendations such as:

- Idle VM detection
- Underutilized or over-provisioned resources
- Unattached or unused resources where supported by the engine
- Old snapshots where supported by the engine
- Non-production scheduling opportunities
- Tag-compliance issues

Savings are estimates. They are not guarantees of realized savings and should be reviewed before execution.

### 5.4 Security posture scanning

The security scanner uses rule-based provider checks and converges findings into the `SecurityFinding` collection. The implemented rule family includes:

- Publicly accessible storage buckets or containers
- Internet-exposed SSH on port 22
- Internet-exposed RDP on port 3389
- Internet-exposed MySQL on port 3306
- Internet-exposed SQL Server on port 1433

Findings carry severity, explanation, recommendation, status, and provider/resource identity. The UI supports finding review and resolution workflows. Critical findings can feed alert integrations where configured.

Important limitation: the provider type includes `no_mfa`, but the current provider contract documents that the IAM no-MFA check is skipped in v1. Claims that Panoptes scans every possible IAM misconfiguration are broader than the verified implementation.

### 5.5 IaC drift detection

A user can upload Terraform state data. Panoptes stores the sensitive raw state encrypted, extracts a constrained normalized representation, compares expected state with the live synchronized inventory, and records drift findings.

The drift model identifies cases such as:

- Resource exists in Terraform but is missing in the cloud
- Resource exists in the cloud but is unmanaged by the uploaded state
- Relevant attributes differ between expected and actual state

This solves the visibility problem. It does not automatically rewrite Terraform code or silently remediate every drift finding.

### 5.6 Kubernetes operations surface

Panoptes has a dedicated Kubernetes provider layer for:

- EKS
- GKE
- AKS
- Self-managed clusters

The current implementation supports or exposes:

- Cluster connection and status
- Namespaces
- Nodes
- Pods
- Deployments
- Pod logs
- Pod restart/delete operations
- Deployment scaling API
- Kubernetes events
- Node and pod metrics when Metrics Server is available
- Crash-pattern detection for selected event states

Kubeconfigs are encrypted at rest and decrypted only inside the provider layer. Mock clusters allow credential-free demos.

### 5.7 Controlled cloud operations

Panoptes supports direct VM start, stop, and restart routes. It also has an approval-request system for selected action types. The approval engine includes:

- Action risk classification
- Payload validation
- Request status transitions
- Admin approval rules
- Execution authorization
- Audit logging
- 2FA for medium/high-risk execution paths

The approval architecture exists, but not every action type is fully wired to a provider SDK. The changelog specifically records that some remediation actions can still return `501 Not Implemented`.

### 5.8 AI Copilot grounded in the client's own data

The AI route builds a bounded organization-scoped context from synchronized records, including:

- Connected accounts
- Provider spend
- Top services
- Six-month monthly totals
- Open cost anomalies
- Open security findings
- Savings opportunities
- Resource counts

The assistant is instructed to use only the provided snapshot, avoid inventing numbers, show calculations, and say when the data is insufficient. The current implementation uses the OpenAI SDK against Groq's OpenAI-compatible endpoint and requires `GROQ_API_KEY`.

The AI feature has per-user rate limiting and query logging. It suggests actions but does not directly execute them from the chat response.

### 5.9 Executive reporting

The executive report builder answers six practical questions:

1. How much are we spending?
2. Is spend increasing?
3. Where is the money going?
4. How much could we save?
5. What are our highest security risks?
6. What should we do next?

The report computes a security score/grade, total estimated monthly savings, top cost drivers, and a prioritized next-action list. An export route produces a spreadsheet-style report.

### 5.10 Team safety and accountability

The product protects operations through:

- NextAuth JWT sessions
- Password hashing with bcryptjs
- Optional Google OAuth
- Account lockout and login rate limiting
- Organization-scoped access
- Role-based read/write gates
- TOTP 2FA for destructive actions
- Same-origin/CSRF checks on mutating routes
- Request/body limits
- Audit logs for sensitive actions
- Encrypted provider credentials and kubeconfigs
- Redacted structured logging
- HMAC-signed outbound/webhook and billing verification paths where configured

---

## 6. Main Product Workflow

A normal customer journey is:

1. **Register:** a user creates an account and an organization workspace.
2. **Connect:** an admin connects AWS, Azure, GCP, DigitalOcean, Hetzner, or Linode using provider credentials. The connection is tested and credentials are encrypted before storage.
3. **Sync:** the background engine retrieves normalized resources and cost records.
4. **Review overview:** the dashboard shows resource totals, spend, provider distribution, health, anomalies, security summary, and recent activity.
5. **Investigate:** the user opens VM, storage, billing, optimization, security, drift, Kubernetes, alert, or report pages.
6. **Act safely:** authorized users can perform supported VM/Kubernetes actions or create/approve action requests; sensitive operations can require 2FA.
7. **Notify:** budget, security, anomaly, email, Slack, and outbound webhook paths can notify the team when configured.
8. **Report:** engineering and leadership use executive summaries and exports for follow-up and review.

---

## 7. Product Modules and Current Reality

The table below is intentionally more conservative than the marketing copy.

| Module | Current reality |
| --- | --- |
| Authentication | Implemented: credentials login, optional Google OAuth, JWT sessions, password reset, lockout, rate limiting. |
| Organizations and tenancy | Implemented in current source with `organizationId` scoping across users and domain data. Multi-organization switching is not implemented. |
| Cloud connections | AWS, Azure, GCP, DigitalOcean, Hetzner, and Linode live adapters plus mock mode. Credential validation and encrypted storage exist. Rotation support exists in the vault/runbook, but permission-scope display and some UI polish remain limited. |
| Inventory | VM and storage inventory is implemented with filtering, pagination, search, sync timestamps, and exports. Managed databases, disks, public IP inventory as separate resource types, and load balancers are not represented as full inventory types. |
| VM operations | Start, stop, restart, scheduling, audit logging, and role/2FA controls exist. Actual success depends on correct provider permissions and credentials. |
| Billing | Summary, provider/service breakdown, trend, forecast, historical records, and export routes exist. Forecasting is a simple linear run-rate calculation, not an ML prediction. |
| Cost anomalies | Baseline-based anomaly detection exists and is shown in the dashboard/anomaly surfaces. |
| Optimization | Recommendation model, scan engine, savings summary, evidence, filtering, and export exist. Some lifecycle actions such as snooze/approval UI are incomplete. |
| Security posture | Rule-based scanning, finding statuses, severity summaries, audit logging, scan routes, and export support exist. Coverage is not equivalent to a complete CSPM/compliance platform. |
| IaC drift | Terraform state upload, encrypted raw state, normalized comparison, findings, and exports exist. Automatic Terraform patch generation is not complete. |
| Kubernetes | Cluster, namespace, node, pod, deployment, events, metrics, logs, scaling, restart, and delete paths exist with live and mock providers. Pod terminal, rollout history, and full rollback UX are not complete. |
| AI Copilot | Implemented behind configuration and subscription/entitlement checks. It is grounded in synchronized organization data and rate limited. It depends on a working Groq key and provider availability. |
| Executive reports | Executive aggregation and spreadsheet export exist. PDF, scheduled email reports, and shareable read-only report links are not complete. |
| Approval remediation | Approval model, state machine, role gates, validation, and execution route exist. Several action types remain provider-wiring limitations. |
| Alerts and integrations | Email, Slack, and HMAC outbound webhook models/routes exist. Retry/backoff, delivery history, cooldown windows, and some event triggers remain partial. |
| Billing/commercial layer | Subscription model, plan matrix, entitlement helpers, subscription API, and Stripe webhook route exist in current source. Actual payment activation, configured Stripe products, and production entitlement verification depend on deployment configuration. |
| Operations | Health endpoint, public status page, Docker/Docker Compose material, deployment runbook, structured logging, and incident-response documentation exist. |

---

## 8. Technical Architecture

### Frontend and application layer

- Next.js 14 App Router
- React 18
- TypeScript with strict configuration
- React Server Components and client components
- Tailwind CSS
- Radix/shadcn-style UI primitives
- Recharts for charts
- Lucide icons

The root route serves the public landing page to anonymous visitors and the authenticated dashboard to signed-in users. Protected dashboard routes live under `src/app/(dashboard)/`.

### Backend layer

- Next.js Route Handlers under `src/app/api/`
- Shared session/auth helpers under `src/lib/session.ts` and `src/lib/auth.ts`
- Zod validation on many mutating routes
- Provider-neutral business logic in `src/lib/`
- Background cron jobs registered from the application instrumentation layer

### Database

- MongoDB
- Mongoose
- Domain models under `src/models/`
- Organization and account ownership used as the data boundary
- Indexes for resource, cost, finding, status, and time-based queries

### Provider layer

- AWS SDK v3
- Azure Identity and ARM SDKs
- Google Cloud compute/storage/billing libraries
- Kubernetes client-node SDK
- Provider adapters return normalized shapes
- Mock providers use deterministic seeded data and do not require live credentials

### Data flow

```text
Cloud APIs / Kubernetes API
            |
            v
Provider adapters and sync jobs
            |
            v
Normalized MongoDB records
            |
            v
Authenticated API routes
            |
            v
Dashboard, reports, alerts, and AI context
```

### Background jobs

The repository documents scheduled jobs for:

- Resource and cost synchronization
- Kubernetes synchronization
- Security scanning
- VM schedule processing
- Budget evaluation and related notifications

Exact intervals are configurable through environment variables and should be verified in the deployment environment.

---

## 9. Data and Security Design

### Tenant isolation

Current models and routes use `organizationId` as the main tenant boundary. Cloud accounts, clusters, alerts, recommendations, findings, IaC state, subscriptions, invitations, and user operations are scoped through the authenticated organization. Resource and cost reads use organization-owned account/cluster IDs.

This is important because Panoptes is intended to serve teams, not just one isolated personal cloud account.

### Credential protection

Provider credentials, kubeconfigs, TOTP secrets, and raw Terraform state are stored as encrypted ciphertext and marked as non-selected secret fields where applicable. The vault uses AES-256-GCM, a fresh IV per encryption, authentication tags, and an ordered-key rotation strategy.

The live provider layer is responsible for decrypting credentials in memory. APIs and UI serializers are designed not to return raw secrets.

### Authorization

- Anonymous visitors see public pages only.
- Authenticated users access organization-scoped data.
- Viewers are read-only for mutating operations.
- Admin/owner-style roles manage members and privileged operations.
- Destructive actions can require TOTP.
- Sensitive mutations are audit logged.

### AI data boundary

The AI context builder deliberately excludes credentials and raw provider metadata. It sends a bounded summary of synchronized organizational data to the configured AI provider. The repository's privacy and terms pages also describe the AI feature as an assisted feature whose answers should not be treated as an unquestionable infrastructure decision.

---

## 10. Deployment and Configuration

### Local prerequisites

The repository documents:

- Node.js 20+
- npm
- MongoDB 6+
- Docker as an optional deployment path

### Important environment variables

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string |
| `NEXTAUTH_URL` | Public application URL |
| `NEXTAUTH_SECRET` | JWT/session signing secret |
| `CREDENTIAL_ENCRYPTION_KEY` | Primary AES-256 credential-vault key |
| `GROQ_API_KEY` | AI Copilot access |
| `GROQ_MODEL` | Optional AI model override |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Email delivery |
| `STRIPE_WEBHOOK_SECRET` and Stripe price variables | Subscription webhook and commercial configuration |
| `SYNC_INTERVAL_MINUTES` | Resource/cost sync cadence |
| `SECURITY_SCAN_INTERVAL_MINUTES` | Security scan cadence |
| `ALLOW_MOCK_ACCOUNTS` | Gate for creating mock accounts via the API; console demo mode removed, demo workspace comes from the seed script |

The checked-in docs contain some older names such as `ENCRYPTION_KEY`, `OPENAI_API_KEY`, and `OPENROUTER_API_KEY`. Current source usage should be treated as authoritative: the credential vault uses `CREDENTIAL_ENCRYPTION_KEY`, and the AI client uses `GROQ_API_KEY`.

### Deployment options

- Next.js development server
- Docker image
- Docker Compose with MongoDB
- VPS/bare-metal process management such as PM2
- A Vercel-compatible deployment is referenced in project docs, but production suitability still depends on how background scheduling is hosted.

---

## 11. Important Limitations and Risks

These points matter when presenting Panoptes to a client or calling it production-ready:

1. **No verified customer evidence:** the repository does not prove named customers, revenue, production usage, or customer success metrics.
2. **Mock mode exists:** seeded mock accounts/clusters are useful for demos but must never be presented as live cloud data.
3. **Provider permissions are required:** live actions and synchronization fail or degrade when AWS, Azure, GCP, DigitalOcean, Hetzner, Linode, or Kubernetes permissions are incomplete.
4. **Forecasting is basic:** current-month forecast uses linear run-rate extrapolation; it is not a trained forecasting model.
5. **Security coverage is focused:** implemented rules cover selected storage and network exposures; this is not complete enterprise CSPM or compliance automation.
6. **Some remediation is incomplete:** the approval framework is present, but some action types still lack complete provider SDK execution.
7. **Kubernetes scope is selective:** pod terminal, rollout history, and full rollback workflows are not complete.
8. **Commercial configuration needs deployment verification:** source contains subscription and Stripe webhook infrastructure, but production billing requires correct Stripe products, secrets, webhooks, and end-to-end testing.
9. **Older docs are inconsistent:** `PROJECT_DOCUMENTATION.md`, `README.md`, `ROADMAP.md`, and phase audit documents were written at different stages. This file deliberately records the conflicts rather than hiding them.
10. **Background scheduling depends on hosting:** cron jobs need a runtime that keeps the Node process alive or an external scheduler that invokes the relevant routes/jobs.
11. **Typecheck/lint status should be re-run before release:** repository audit documents have recorded pre-existing TypeScript issues at different points in time; this brief does not claim a fresh full test run.

---

## 12. Competitive Positioning

The project's own strategy is not to compete head-on with every enterprise product. Its practical position is:

> A lower-complexity and lower-cost unified cloud visibility layer for growing engineering teams that need FinOps, selected security posture checks, IaC drift visibility, and operational controls in one product.

Its differentiators, as represented in the source and plans, are:

- One normalized view across AWS, Azure, GCP, DigitalOcean, Hetzner, and Linode
- FinOps plus security plus drift in the same workspace
- AI questions grounded in the organization's own synced data
- A built-in Kubernetes surface
- Approval/audit controls for operational changes
- Mock mode for demos and local evaluation
- A smaller-team focus than heavyweight enterprise suites

These are product positioning claims, not independently verified market benchmarks.

---

## 13. Evidence Map

The most useful source files for validating this brief are:

- [README.md](README.md) - public product positioning and feature summary
- [PROJECT_DOCUMENTATION.md](PROJECT_DOCUMENTATION.md) - earlier deep technical reference
- [PANOPTES_BUILD_PLAN.MD](PANOPTES_BUILD_PLAN.MD) - product definition, target customers, problems, and intended strategy
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - current architecture and security model
- [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md) - conservative implemented/partial/missing matrix
- [docs/REPOSITORY_AUDIT.md](docs/REPOSITORY_AUDIT.md) - route, model, provider, and known-error inventory
- [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) - phase history and known limitations
- [CHANGELOG.md](CHANGELOG.md) - implementation history for billing, approval, reports, AI, Kubernetes, and production readiness
- [package.json](package.json) - actual framework, SDK, database, AI, testing, and deployment dependencies
- [src/lib/providers/types.ts](src/lib/providers/types.ts) - normalized cloud-provider contract
- [src/lib/sync/engine.ts](src/lib/sync/engine.ts) - cache-first resource/cost synchronization behavior
- [src/lib/crypto.ts](src/lib/crypto.ts) - credential encryption and key rotation behavior
- [src/lib/ai/context.ts](src/lib/ai/context.ts) and [src/lib/ai/client.ts](src/lib/ai/client.ts) - AI data boundary and provider configuration
- [src/lib/security/rules.ts](src/lib/security/rules.ts) - verified security rule coverage
- [src/lib/approval/engine.ts](src/lib/approval/engine.ts) - approval state machine and action risk model
- [src/lib/reports/executiveReport.ts](src/lib/reports/executiveReport.ts) - executive report calculations
- [src/models/Organization.ts](src/models/Organization.ts), [src/models/CloudAccount.ts](src/models/CloudAccount.ts), and [src/models/User.ts](src/models/User.ts) - tenant and identity model
- [src/app/api/](src/app/api/) - authenticated API surface
- [scripts/seed.ts](scripts/seed.ts) - demo data and proof that `Client A` is mock seed content

---

## Final One-Paragraph Description

Panoptes is a multi-tenant SaaS cloud operations console for startups, SMBs, DevOps agencies, and platform teams that manage AWS, Azure, GCP, DigitalOcean, Hetzner, and Linode infrastructure. It synchronizes provider data into a unified MongoDB model so teams can understand resources, spend, anomalies, savings opportunities, security findings, Terraform drift, and Kubernetes state from one dashboard. It adds controlled VM/Kubernetes operations, approval workflows, audit logs, alerts, reports, and a data-grounded AI assistant. The repository proves a substantial working product foundation and demo mode, but it does not prove named real-world clients, complete enterprise CSPM/compliance coverage, or that every documented feature is fully production-ready.
