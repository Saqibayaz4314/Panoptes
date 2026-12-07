<div align="center">
  <img src="public/logo-mark.png" alt="Panoptes Logo" width="64" height="64" />
  <h1>Panoptes <sub><code>beta</code></sub></h1>
  <p>
    <strong>One calm, governance-first control plane for multi-cloud infrastructure, spend visibility, security posture, and Kubernetes operations.</strong>
  </p>
  <p>
    <a href="https://panoptes.software">Website</a> ·
    <a href="https://www.panoptes.software/docs">User Docs</a> ·
    <a href="packages/cli/README.md">CLI Guide (<code>pnpt</code>)</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

---

## The Problem

Engineering teams and multi-client consultancies rarely live inside one clean cloud account. Production workloads end up split across **AWS, Google Cloud, Azure, DigitalOcean, Hetzner, Linode, and Kubernetes** — creating four recurring operational failures:

1. **Console & Account Sprawl:** Checking which VMs are running, which buckets are exposed, and what last month actually cost requires logging into separate provider consoles, billing portals, and `kubectl` contexts.
2. **Silent Spend Leaks:** Dev and staging VMs stay running overnight and over weekends; cost spikes across services are only noticed when the monthly invoice arrives.
3. **Unchecked Production Mutations:** Stopping/resizing VMs, modifying security groups, or rolling back Kubernetes deployments directly in consoles often happens without dry-run previews, independent peer review, TOTP enforcement, or a durable audit trail.
4. **Fragmented Security & Drift Visibility:** World-open SSH/RDP/DB ports, public buckets, missing MFA, and manual console edits drifting away from Terraform state stay buried across isolated UIs.

---

## The Solution

**Panoptes** unifies multi-cloud inventory, spend analytics, targeted security scanning, manual Terraform drift checks, Kubernetes operations, and two-person approval workflows inside a single **organization-scoped, encrypted workspace** — accessible via the web console and the `pnpt` terminal CLI.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/landing/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="public/landing/overview-light.webp" />
  <img alt="Panoptes Multi-Cloud Overview Dashboard" src="public/landing/overview-light.webp" />
</picture>

Instead of relying on opaque agents or leaving plaintext cloud keys exposed to client browsers or LLMs, Panoptes:
- **Encrypts all cloud & cluster credentials at rest** using AES-256-GCM before persistence (`CREDENTIAL_ENCRYPTION_KEY`), decrypting only inside server-side provider factories.
- **Separates read visibility from write governance** through independent two-person `ActionRequest` approvals, read-only dry-run previews, before/after execution evidence, and TOTP 2FA gates.
- **Syncs & caches fleet state in MongoDB** so dashboards, search, reports, and exports stay fast without hammering live cloud APIs on every page view.

---

## Supported Platforms & Capabilities

| Platform / Source | Auth Method | Inventory | Spend / Billing | Security Posture | Operations & Remediation |
|---|---|---|---|---|---|
| **AWS** | Access Key + Secret Key *(Role ARN not yet implemented)* | EC2 VMs, S3 buckets (all regions) | Cost Explorer (monthly) | Open ports (`22, 3389, 3306, 1433`), public S3, root/IAM user MFA, unencrypted EBS, S3 logging & versioning | Start, Stop, Restart, Resize VM, Block S3 public access, Revoke SG rule, Auto-stop schedules |
| **Google Cloud (GCP)** | Service Account JSON | Compute Engine VMs, GCS buckets | BigQuery Billing Export (optional; net of credits) | Firewall open ports, public GCS buckets, GCS logging & versioning | Start, Stop, Restart, Resize VM, Block bucket public access, Auto-stop schedules |
| **Azure** | Service Principal (`tenantId`, `clientId`, `clientSecret`, `subscriptionId`) | ARM VMs, Storage Accounts | Consumption `usageDetails` *(scope-dependent)* | NSG open ports, public storage containers, HTTPS-only transport enforcement | Start, Stop (deallocate), Restart, Resize VM, Block public access, Revoke NSG rule, Auto-stop schedules |
| **DigitalOcean** | Scoped / Personal API Token | Droplets, Block Volumes | Monthly invoices | — | Start, Stop, Restart, Resize Droplet, Auto-stop schedules |
| **Hetzner Cloud** | Read/Write API Token | Servers, Volumes | *Unavailable (Hetzner exposes no billing API)* | — | Start, Stop, Restart, Resize Server, Auto-stop schedules |
| **Linode (Akamai)** | Personal API Token | Linode Instances, Volumes | Monthly invoice line items | — | Start, Stop, Restart, Resize Linode, Auto-stop schedules |
| **Kubernetes** | Validated `kubeconfig` (EKS, GKE, AKS, self-managed) | Nodes, Pods, Namespaces, Deployments, Events | — | Strict `kubeconfig` validation (512 KB cap, no YAML aliases, no `exec`/`auth-provider`/file paths, TLS verify required) | Metrics Server CPU/RAM (if installed), Pod logs tail, Pod restart/delete, Deployment scale, Rollout history, Rollback & Restart |
| **Terraform / OpenTofu** | Uploaded `.tfstate` v4 JSON (up to 5 MB) | Managed `vm` & `storage` state entries | — | Prototype-pollution guard + pre-storage secret-leak scan (`AWS`, `GCP`, `Azure`, `Stripe`, `Slack`, private keys) | Compare state vs cached cloud snapshot (`unmanaged`, `missing_in_cloud`, `attribute_mismatch` on `instanceType`, `region`, `status`) |

---

## Core Modules

### 1. Unified Inventory, Search & Off-Hours VM Schedules
- Cross-provider VM & storage inventory with global prefix/word-boundary search (`/api/search`), region/status/tag filtering, and CSV/Excel exports.
- **VM Auto-Stop Schedules (`VmSchedule`):** Schedule daily timezone-aware shutdowns (`HH:mm`) per VM to stop non-production compute waste after work hours.
- **Partial-Scan Safety (`CollectionHealth`):** When a region or billing scope fails or lacks permissions, Panoptes records the exact coverage gap instead of reporting false `$0` spend or wiping valid cached resources.

### 2. Spend Analytics, Anomalies, Forecasting & Advisory AI
- **Cost Views:** 6-month trend analysis, month-over-month provider deltas, top services breakdown, linear spend forecasting, and budget threshold alerts with automatic trigger/recovery states.
- **Cost Anomaly Detection:** Compares current-month per-service spend against trailing 3-complete-month baselines (`ANOMALY_THRESHOLD_PERCENT`, default `40%`, noise floor `$10`).
- **Optimization Tracking:** Surfaces heuristic idle-VM candidates, instance downsize paths, and tag-compliance gaps with `snooze`, `dismiss`, `implemented`, and `accept risk` workflows.
- **Advisory AI Copilot (Groq):** OpenAI-SDK client pointed at Groq (`openai/gpt-oss-120b` default, overridable via `GROQ_MODEL`). Receives a budgeted plain-text workspace summary (`12,000` chars) with credentials and raw provider payloads strictly excluded.

### 3. Approval Workflows, Dry-Run Previews & Remediation
- High-risk operations (`vm_start`, `vm_stop`, `vm_restart`, `vm_resize`, `bucket_block_public`, `sg_revoke_rule`, `k8s_rollback`, `k8s_restart_deployment`) can be routed through `/api/action-requests`:
  1. Requester submits action with justification.
  2. An independent reviewer approves or rejects (self-approval blocked; rejections clear `approvedBy`).
  3. Operator inspects a **read-only dry-run preview** before execution.
  4. Execution enforces RBAC + TOTP 2FA (when enabled), atomically claims the request, captures before/after state + rollback guidance, and logs the full result.

### 4. Notifications, Reporting & Commercial Lifecycle
- **Alert Delivery:** Slack webhooks and outbound HMAC-SHA256 signed webhooks (`X-Panoptes-Signature`) with SSRF-safe URL validation (`safeUrl.ts`), event wildcard subscriptions, exponential backoff retries, dead-letter visibility, and manual redelivery.
- **Executive Reporting:** On-demand executive summaries, Excel XML exports, generated PDF downloads, scheduled recurring email digests, and expiring read-only JSON share links.
- **Billing & Multi-Tenancy:** Organization-isolated tenancy (`owner`, `admin`, `member`, `viewer`), membership switching, invitations, `14`-day no-card Pro trials, owner-scoped promo trial links, and Stripe checkout/portal/webhook synchronization.

---

## Security Architecture

Panoptes is built around strict multi-tenant and credential-handling boundaries:

- **AES-256-GCM Credential Vault:** Cloud secrets and kubeconfigs are encrypted before MongoDB writes, omitted from normal queries (`select: false`), redacted via `redact()`, and rotatable via [`scripts/rotate-encryption-key.ts`](scripts/rotate-encryption-key.ts) (`CREDENTIAL_ENCRYPTION_KEYS` / `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY`).
- **Session & Identity Hardening:**
  - NextAuth JWT sessions backed by server-side `UserSession` records for immediate per-session revocation and "sign out everywhere" (`sessionVersion` bump).
  - **TOTP 2FA (`otplib`)** for destructive actions + **WebAuthn Passkeys (`@simplewebauthn`)** for passwordless/MFA login.
  - **Organization IP Allowlists** (CIDR matching with lockout-risk guard) and **Scoped Bearer API Keys** for programmatic access.
- **HTTP & Input Defense:** Edge middleware generates per-request **CSP nonces** (`default-src 'self'`, strict script nonce, CSP violation reporting via `/api/security/csp-report`), `X-Frame-Options: DENY`, HSTS on HTTPS, `crossOriginGuard` CSRF checks on mutations, bounded JSON body sizes (`64 KB` default, `5 MB` tfstate cap), and tenant-scoped audit trails.

---

## System Architecture & Tech Stack

```text
  Browser UI (Next.js 14 / React 18 / Tailwind / Recharts)
       │                                    ▲
       ▼                                    │
  [Edge CSP Middleware]              [CLI: pnpt / panoptes]
       │                                    │
       └──────────────┬─────────────────────┘
                      ▼
       Next.js App Router API (src/app/api/*)
       ├── Auth & RBAC (NextAuth, Passkeys, TOTP, Scoped API Keys, IP Allowlist)
       ├── AES-256-GCM Vault & Redaction
       ├── Sync & Cron Engine (node-cron via src/instrumentation.ts)
       └── Integrations: Stripe · Groq AI · Nodemailer SMTP · Slack · Webhooks
                      │
          ┌───────────┴───────────┐
          ▼                       ▼
     MongoDB (Mongoose)     Provider Adapters
                            └── AWS · GCP · Azure · DO · Hetzner · Linode · K8s
```

- **Frontend:** Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Radix UI, Recharts, Lucide Icons
- **Backend & Database:** Next.js Route Handlers, MongoDB + Mongoose 8, Zod 4, `node-cron`
- **Cloud & Infra SDKs:** `@aws-sdk/*`, `@google-cloud/*`, `@azure/*`, `@kubernetes/client-node`
- **CLI Package:** Standalone TypeScript CLI in `packages/cli` (Node 22+, DPAPI/file-permission encrypted session store)
- **Testing:** Vitest (`100+` test suites across `src/` plus CLI test suites in `packages/cli/tests`)

---

## Panoptes CLI (`pnpt`)

Requires **Node.js 22+**. See [`packages/cli/README.md`](packages/cli/README.md) for the complete reference.

```sh
# Build and run from this repository
npm run cli:build
npm run cli -- login
npm run cli -- whoami
npm run cli -- overview
npm run cli -- vm list
npm run cli -- security findings --severity critical
npm run cli -- approvals list
```

For a local dev server, specify the exact URL: `npm run cli -- login --server http://127.0.0.1:3000`.

---

## Getting Started

### Prerequisites
- **Node.js 22+** and npm *(on Windows PowerShell where `npm.ps1` execution policy is restricted, use `npm.cmd`)*
- **MongoDB 7+** (local instance, MongoDB Atlas, or via Docker Compose)

### Option A: Local Development

1. **Install dependencies:**
   ```sh
   npm ci
   ```
2. **Configure environment variables:**
   Copy [`.env.example`](.env.example) to `.env.local` and set at minimum:
   - `MONGODB_URI` — reachable MongoDB connection string
   - `NEXTAUTH_URL` — e.g. `http://localhost:3000`
   - `NEXT_PUBLIC_APP_URL` — canonical app URL for emails/links
   - `NEXTAUTH_SECRET` — generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - `CREDENTIAL_ENCRYPTION_KEY` — 32-byte hex key (`openssl rand -hex 32`)
   - *(Optional)* `GROQ_API_KEY`, `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PRICE_PRO`, `SMTP_*`, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
3. **Start the development server (and optionally seed demo data):**
   ```sh
   npm run seed   # optional: creates a demo workspace without real cloud keys
   npm run dev
   ```

### Option B: Self-Hosted Docker Stack

[`docker-compose.yml`](docker-compose.yml) builds the standalone Next.js production image ([`Dockerfile`](Dockerfile)) alongside MongoDB 7:

```sh
# Set real NEXTAUTH_SECRET and CREDENTIAL_ENCRYPTION_KEY in your .env before running in production
docker compose up --build
```

### Verification Suite

```sh
npm run lint
npm run typecheck
npm test
npm run cli:test
npm run build
```

> **Note:** Run `npm run typecheck` before or after `npm run build`, not concurrently while `.next/types` is being regenerated.

---

## Operational Boundaries & Beta Scope

Panoptes is in active **beta**. Keep these verified architectural boundaries in mind before production rollout:

- **Background Sync Runtime:** Scheduled syncs, VM auto-stop schedules, security scans, trial lifecycle checks, and alert retries currently run in-process via `node-cron` ([`src/instrumentation.ts`](src/instrumentation.ts)). They require a long-running Node/Docker server; serverless platforms do not keep `node-cron` schedules alive across idle freezes.
- **Utilization Telemetry:** Current optimization recommendations use inventory/tag heuristics and static instance pricing estimates rather than live CloudWatch/Azure Monitor/GCP Monitoring CPU metrics.
- **Terraform Drift:** Supports manual upload of Terraform v4 `.tfstate` JSON (`<= 5 MB`) compared against cached `vm`/`storage` snapshots on `instanceType`, `region`, and `status`. Remote state backends and automated PR reconciliation are not implemented.
- **Advisory AI:** The Groq AI Copilot answers questions from stored summaries only; it never executes infrastructure mutations.
- **Enterprise Identity:** SAML/OIDC SSO, SCIM provisioning, and custom role builders remain in development.
- **Account Deletion:** Personal-account deletion marks a 30-day grace window; organization-level cascade deletion and external backup erasure require operator verification.

---

## Support

Email **[panoptes.cloud@gmail.com](mailto:panoptes.cloud@gmail.com)** with sanitized logs or sanitized error messages. Never share passwords, session cookies, `.env` files, raw `.tfstate` files, cloud keys, or kubeconfigs.
