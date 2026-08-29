<div align="center">

# ☁️ CloudUnify

**One calm dashboard for AWS, GCP and Azure.**

Connect your cloud accounts, sync resources and spend into MongoDB, and get a single unified control plane — live VM controls, billing analytics, Kubernetes, security posture, IaC drift, budget alerts, cost anomalies and an AI cost assistant.

Built with **Next.js 14 (App Router) · TypeScript · Tailwind CSS · Mongoose · NextAuth v4 · Recharts · Vitest**

![CI](https://img.shields.io/badge/CI-lint%20%7C%20typecheck%20%7C%20test%20%7C%20build%20%7C%20docker-2ea44f)
![Tests](https://img.shields.io/badge/tests-309%20passing%20%2F%2022%20specs-2ea44f)
![Node](https://img.shields.io/badge/node-%E2%89%A522-339933)
![License](https://img.shields.io/badge/license-private-lightgrey)

</div>

---

## ✨ Why CloudUnify?

Multi-cloud teams juggle three consoles, three billing dashboards and three mental models. **CloudUnify collapses all of it into one cache-first dashboard** that renders instantly, survives provider outages, and still lets you act — start/stop VMs, restart pods, schedule auto-shutdowns — with full audit trails and 2FA-gated destructive actions.

- 🔌 **3 providers + Kubernetes** — AWS, GCP, Azure and any K8s cluster, one inventory.
- ⚡ **Cache-first architecture** — the UI *never* calls cloud APIs on page load.
- 🔐 **Credentials-grade security** — AES-256-GCM vault, CSP nonce, CSRF guards, RBAC, single-use TOTP 2FA.
- 🤖 **AI Cost Assistant** — ask natural-language spend questions, grounded in *your* data.
- 🧪 **Demoable with zero credentials** — deterministic mock fleets make the whole product explorable offline.

---

## 📖 Table of Contents

1. [Feature Highlights](#-feature-highlights)
2. [Screenshots](#-screenshots)
3. [Tech Stack](#-tech-stack)
4. [System Design & Architecture](#-system-design--architecture)
5. [Feature Modules](#-feature-modules)
6. [Security Architecture](#-security-architecture)
7. [Data Model](#-data-model)
8. [API Reference](#-api-reference)
9. [Background Jobs](#-background-jobs)
10. [Project Structure](#-project-structure)
11. [Getting Started](#-getting-started)
12. [Docker](#-docker)
13. [Environment Variables](#-environment-variables)
14. [Connecting Real Cloud Accounts](#-connecting-real-cloud-accounts)
15. [Kubernetes Clusters](#-kubernetes-clusters)
16. [AI Cost Assistant](#-ai-cost-assistant-groq)
17. [Two-Factor Authentication](#-two-factor-authentication)
18. [Testing & CI/CD](#-testing--cicd)
19. [Scripts](#-scripts)
20. [Known Limitations](#-known-limitations)
21. [Roadmap](#-roadmap)
22. [FAQ](#-faq)
23. [License](#-license)

---

## 🎯 Feature Highlights

| Area | What you get |
| --- | --- |
| **Unified Overview** | Cross-provider spend, resource totals, VM health, and a signature "resource map" strip — served from a cached snapshot. |
| **VM Management** | Sortable/filterable fleet table with **start / stop / restart** live actions across all three providers. |
| **Scheduled Auto-Stop** | Per-VM daily stop schedules in any IANA timezone (DST-safe). |
| **Storage** | Unified bucket / container inventory across providers. |
| **Billing Analytics** | Cost trend, cost-by-service and provider-comparison charts (Recharts). |
| **Budget Alerts** | Overall or per-provider spend thresholds with optional SMTP e-mail. |
| **Cost Anomalies** | Baseline-based spend-spike detection (acknowledge / dismiss). |
| **Kubernetes** | Clusters, nodes, pods, pod logs and pod restart. |
| **Security Posture** | Recurring scans for public buckets and world-open risky ports. |
| **IaC Drift** | Upload Terraform state, compare against live resources, get drift findings. |
| **AI Cost Assistant** | Natural-language spend Q&A powered by Groq, grounded in your estate. |
| **Audit Log + Search** | Every mutating action recorded; one search box across the estate. |
| **Auth & RBAC** | NextAuth credentials (optional Google OAuth), JWT sessions, `admin`/`viewer` roles, TOTP 2FA. |
| **Onboarding Wizard** | Guided 3-step AWS → GCP → Azure connect, or one-click demo data. |

---

## 📸 Screenshots

| | |
| --- | --- |
| Home dashboard (admin) | ![Home dashboard](step1-home-admin.png) |
| Cost anomaly acknowledged | ![Anomaly](step3-anomaly-acknowledged.png) |
| Security findings | ![Security](step4-security-findings.png) |
| Kubernetes overview | ![K8s](step5-kubernetes-cleaned.png) |
| Pod logs | ![Pod logs](step5-pod-logs.png) |
| IaC drift detection | ![Drift](step6-iac-drift.png) |
| 2FA enrollment | ![2FA](step7-2fa-enrollment.png) |
| Viewer read-only view | ![Viewer](step8-viewer-home.png) |

---

## 🧰 Tech Stack

All runtime dependencies are **exact-pinned** (no `^`/`~`) for reproducible builds and deliberate, reviewed upgrades.

| Layer | Technology | Version |
| --- | --- | --- |
| Framework | Next.js (App Router, standalone output) | 14.2.35 |
| Language | TypeScript | 5.9.3 |
| Database / ODM | Mongoose + MongoDB 6/7 | 8.24.4 |
| Auth | NextAuth v4 (JWT, credentials + optional Google) | 4.24.15 |
| Passwords | bcryptjs | 3.0.3 |
| UI | React 18, Tailwind CSS, shadcn/ui (Radix), lucide-react, sonner, vaul | pinned |
| Charts | Recharts | 3.10.1 |
| Validation | Zod | 4.4.3 |
| AWS | @aws-sdk/client-ec2, /client-s3, /client-cost-explorer | 3.1118.0 |
| GCP | @google-cloud/compute, /storage, /billing | 7.1.0 / 8.0.1 / 6.0.0 |
| Azure | @azure/identity, arm-compute, arm-storage, arm-network, arm-consumption | 4.13.2 / 25.1.1 / 20.1.0 / 33.3.0 / 10.0.0 |
| Kubernetes | @kubernetes/client-node | 1.4.0 |
| YAML parsing | yaml (kubeconfig, no eval) | 2.9.0 |
| AI | openai SDK → Groq endpoint (default `openai/gpt-oss-120b`, override via `GROQ_MODEL`) | 7.8.0 |
| 2FA | otplib (TOTP) + qrcode.react (enrollment QR) | 12.0.1 / 4.2.0 |
| Cron | node-cron | 4.6.0 |
| E-mail | nodemailer (also pinned via `overrides`) | 9.0.5 |
| Testing | Vitest (Mongo-free unit tests) | 4.1.11 |
| Script runner | tsx | 4.23.12 |
| Container | Docker multi-stage on node:22-alpine, Next `standalone` output | — |

---

## 🏗️ System Design & Architecture

### High-level architecture

```mermaid
flowchart TB
    Browser["Browser<br/>Next.js App Router UI<br/>(Tailwind + shadcn)"]
    subgraph App["Next.js 14 (App Router)"]
        MW["middleware.ts<br/>CSP nonce + security headers"]
        Pages["Pages (RSC)<br/>read snapshots"]
        API["API route handlers /api/*<br/>session → RBAC → CSRF →<br/>body caps → 2FA → rate limits"]
        Sync["Sync engine / K8s sync /<br/>Security scan / Schedules<br/>(node-cron, instrumentation)"]
        subgraph Providers["Provider plug-in pattern"]
            AWS["AWS SDK v3"]
            GCP["GCP SDK"]
            Azure["Azure ARM SDK"]
        end
    end
    DB[("MongoDB<br/>(cache)")]
    Cloud["AWS / GCP / Azure APIs<br/>+ Kubernetes API server"]

    Browser -->|HTTPS, JWT session cookie| MW --> Pages
    Pages --> DB
    Browser --> API
    API --> DB
    Sync -->|bulk upserts + stale sweep| DB
    Sync --> Providers --> Cloud
    API -.->|live actions only| Cloud
```

### Cache-first sync architecture

The UI **never calls cloud APIs on page load**. Instead:

1. The **sync engine** (`src/lib/sync/engine.ts`) polls each connected account through a provider plug-in and writes normalized `resources` + `costRecords` into MongoDB (bulk upserts + stale sweep).
2. **node-cron** jobs (registered once at boot via `src/instrumentation.ts`) re-sync every `SYNC_INTERVAL_MINUTES` (default 10), sync Kubernetes on the same cadence, run the security scan every `SECURITY_SCAN_INTERVAL_MINUTES` (default 30), and execute due VM schedules every minute.
3. Pages and API routes **read only from MongoDB**, so dashboards render instantly and survive provider outages.

The intentional exceptions that hit live APIs: **VM power actions**, **pod restart/logs**, **account connection tests**, and **manual "Sync now"**.

### Provider plug-in pattern

Every cloud adapter (AWS, GCP, Azure, Mock) implements a single `CloudProvider` interface (`src/lib/providers/types.ts`):

```
testConnection() / listVMs() / listStorage() / listCosts(months)
startVM() / stopVM() / restartVM()
scanSecurity()?            ← optional (security module)
```

All consumers (sync engine, resource API, billing API, security scan) depend only on **normalized shapes** (`NormalizedVM`, `NormalizedStorage`, `CostEntry`, `NormalizedSecurityFinding`) — never on raw SDK payloads. The registry (`src/lib/providers/index.ts`) is the *only* place that decrypts vault credentials and constructs providers. Kubernetes has its own parallel registry (`src/lib/k8s/provider.ts`) because clusters are owned by `k8sClusters`, not `cloudAccounts`.

### Mock-first demo mode

Accounts and clusters with `isMock: true` are served by a **deterministic seeded provider** (`src/lib/providers/mock.ts`): a PRNG (xmur3 → mulberry32) seeded with the account label + id always produces the same fleet, costs and findings. Start/stop mutate a module-level store kept on `globalThis` so actions survive dev hot-reloads. Mock accounts never touch the vault or the network — the whole product is demoable credential-free.

### Request hardening chain

Every mutating API route passes through the same defensive pipeline:

```mermaid
flowchart LR
    A[Request] --> B[CSRF same-origin guard]
    B --> C[Session guard]
    C --> D[RBAC write-access gate]
    D --> E[Body-size cap]
    E --> F[Zod validation]
    F --> G[2FA gate<br/>if destructive]
    G --> H[Rate limit]
    H --> I[Handler]
```

### Sessions & RBAC

- **NextAuth v4 with JWT strategy** (7-day `maxAge`). Role + Mongo user id are embedded in the token; the `session` callback re-reads the role from the DB on every resolution so promotions/demotions apply without re-login.
- **RBAC**: `admin` may do everything; `viewer` is read-only — every mutating route calls `requireWriteAccess()` which rejects non-GET methods from viewers with 403.
- **Data isolation**: every read query is scoped to the session user's accounts/clusters/alerts (`cloudAccountId $in userAccountIds`) — one user's data is never visible to another.

---

## 📦 Feature Modules

### Auth & RBAC
Credentials login, optional Google OAuth, registration, password change, lockout, `admin`/`viewer` roles. Google sign-in is **gated** — unknown Google accounts are denied. `src/lib/auth.ts`, `src/lib/session.ts`, `src/lib/lockout.ts`.

### Cloud account connect + credential vault
Connect AWS/GCP/Azure (or mock) accounts. Credentials are validated with zod, `testConnection()` runs **live**, then secrets are AES-256-GCM encrypted and stored. Deletion is a destructive, 2FA-gated action.

### Sync engine
Per-account in-flight guard → parallel `listVMs`/`listStorage`/`fetchCostsBestEffort` → 500-op `bulkWrite` upserts → **stale sweep** (delete resources older than the scan start + orphan-clean schedules). Cost sync is **best-effort** — a billing failure never bricks VM/storage sync. Auth-shaped failures mark the account `reauth_required`.

### VM management
Cached snapshot with rich filters; **start/stop/restart** are live provider calls (AWS regional EC2, GCP zone-resolved, Azure ARM — `stopVM` *deallocates* so billing stops). Every action: session → write-access → 2FA → provider call → audit → optimistic cache update.

### Billing, alerts & anomalies
`GET /api/billing/*` aggregates `costrecords` (6-month window). The **budget evaluator** runs after every sync (pure `decideAlertState`, never throws, optional SMTP). **Anomaly detection** flags services spiking ≥ `ANOMALY_THRESHOLD_PERCENT` (default 40%) vs. their 3-month baseline, with a $10 floor to suppress noise.

### Scheduled auto-stop
A `* * * * *` cron runs `processDueSchedules()`: enabled schedules whose `HH:mm` matches the **schedule's own IANA timezone** (DST-safe) fire `stopVM`. De-duped by `lastRunAt`, isolated per schedule.

### Audit log + global search
`logAudit()` is awaited but failure-swallowing — an audit write never breaks the action it records. `GET /api/audit-logs` supports text/action filtering; `GET /api/search?q=` regex-searches resource names/ids.

### AI Cost Assistant
See [dedicated section](#-ai-cost-assistant-groq).

### Security posture scanner
Providers optionally implement `scanSecurity()`. A shared rule engine (`src/lib/security/rules.ts`) flags world-open ports (**22/3389 → critical**, **3306/1433 → medium**) and public buckets (**high**). Runs on its own cron with upsert-dedupe and auto resolve/re-open.

### Kubernetes
Connect by kubeconfig (live-tested, HTTPS-only, vault-encrypted). Paginated node + pod sync (1,500-pod cap), curated `rawMeta` whitelist so full pod specs (with env secrets) never enter the DB. Pod restart + tail-capped logs.

### IaC drift detection
Upload Terraform state (v4, hardened parser — prototype-pollution-proof, bounded). The pure comparator produces `unmanaged`, `missing_in_cloud` and `attribute_mismatch` findings against the cached estate, with auto resolve/re-open.

---

## 🔐 Security Architecture

Security is treated as a first-class feature, not an afterthought.

### Credential vault — AES-256-GCM (`src/lib/crypto.ts`)
- Wire format: `enc:v1:<iv>:<authTag>:<ciphertext>` (all base64).
- Fresh random **12-byte IV per encryption**, generated internally (no IV-reuse footguns). 16-byte GCM auth tag; decryption throws on tampering/wrong key.
- **Key rotation**: ordered key list — slot 0 is the primary; decryption tries keys in order. `reEncryptIfNeeded()` re-wraps ciphertexts still on a retired key. Protects **all four** ciphertext fields: cloud credentials, kubeconfigs, TOTP secrets and uploaded Terraform states.

### Middleware — CSP & security headers (`src/middleware.ts`)
- Per-request **CSP nonce** (Edge-safe Web Crypto), strict CSP (`default-src 'self'`, nonce + `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`).
- Ships **Report-Only** by default; `CSP_ENFORCE=true` enforces.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` (always), `Permissions-Policy`, **HSTS only when `NEXTAUTH_URL` is https**.

### Login protection
- **Lockout state machine**: 5 wrong passwords → 15-minute lock. Generic errors (no account enumeration); failures/locks audit-logged.
- **Per-email+IP rate limit**: 5 attempts / 10 min, before any DB work.

### Hardening primitives
- **CSRF**: same-origin guard on every mutating route (`crossOriginGuard` → 403).
- **Body-size budgets**: JSON 64 KB, AI 128 KB, kubeconfig 512 KB, tfstate 5 MB — rejected with 413 before parsing.
- **Secret redaction**: everything logged from provider errors passes through `redact()` (PEM blocks, `enc:v1:` ciphertext, AWS key IDs, tokens).
- **Error hygiene**: generic messages for unexpected failures; auth-shaped errors mapped mechanically via `AuthApiError`.

### TOTP 2FA for destructive actions
- Opt-in enrollment from Settings; secret stored vault-encrypted in a **pending** state — only a valid code arms `twoFactorEnabled`.
- Destructive actions (all VM power ops, pod restart, cluster/account DELETE) call `requireTwoFactorForDestructive()` first — a pure pass-through when 2FA is off.
- **Single-use codes**: every successful verification persists `SHA-256(totp:<userId>:<code>:<step>)`; replaying a valid code inside its ±1-step window is rejected.
- **Fail-closed**: unreadable secret returns 500, never lets the action through.

### Rate-limit budget (complete)

| Surface | Key | Budget |
| --- | --- | --- |
| Login | `login:<email>:<ip>` | 5 / 10 min |
| Register | `register:<ip>` | 10 / min |
| Change password | `change-password:<user>:<ip>` | 10 / min |
| Manual account sync | `sync:<accountId>` | 3 / min |
| Manual K8s sync | `k8s-sync:<clusterId>` | 3 / min |
| Pod actions | `pod-action:<userId>` | 20 / min |
| 2FA verification | `2fa-verify:<userId>` | 5 / min |
| AI queries | `ai:<userId>` | 10 / min |
| Security scan (per account) | `security-scan:<accountId>` | 2 / min |
| Security scan (user-wide) | `security-scan:user:<userId>:<ip>` | 2 / min |
| Tfstate upload | `iac-upload:<userId>` | 5 / min |
| Drift check | `iac-check:<userId>` | 5 / min |

---

## 🗄️ Data Model

13 Mongoose models (`src/models/`), all `{ versionKey: false }`. Fields marked **secret** use `select: false` and are vault ciphertext.

| Collection | Purpose |
| --- | --- |
| `users` | Accounts & auth state (role, lockout, 2FA). |
| `cloudaccounts` | Connected AWS/GCP/Azure accounts (+ encrypted credentials). |
| `resources` | Unified VM / storage / k8s inventory. |
| `costrecords` | Monthly cost per service. |
| `alerts` | Budget thresholds. |
| `vmschedules` | Scheduled auto-stop. |
| `auditlogs` | Action trail. |
| `costanomalies` | Spend-spike findings. |
| `aiquerylogs` | AI assistant usage log. |
| `securityfindings` | Security posture findings. |
| `k8sclusters` | Connected clusters (+ encrypted kubeconfig). |
| `iacstates` | Uploaded Terraform states (+ encrypted raw state). |
| `driftfindings` | IaC drift findings. |

**Resource partial unique indexes** (one canonical record per provider resource):

```
unique { cloudAccountId, provider, externalId }  WHERE cloudAccountId exists
unique { k8sClusterId, externalId }              WHERE k8sClusterId exists
```

**Vault-encrypted fields** (`select: false`, AES-256-GCM): `cloudaccounts.encryptedCredentials`, `k8sclusters.encryptedKubeconfig`, `users.twoFactorSecret`, `iacstates.encryptedRawState`.

---

## 🔌 API Reference

All custom routes require a session; mutating routes additionally enforce the same-origin guard, viewer read-only gate, and 2FA where destructive.

<details>
<summary><strong>Full endpoint table</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create account (10/min/IP) |
| POST | `/api/auth/change-password` | Change own password (10/min) |
| * | `/api/auth/[...nextauth]` | NextAuth (login/logout/session/CSRF) |
| GET | `/api/users` | List users (admin) |
| PATCH | `/api/users/[id]` | Update user role (admin) |
| GET/POST | `/api/cloud-accounts` | List / connect account (live test) |
| GET/PATCH/DELETE | `/api/cloud-accounts/[id]` | Read / rename / disconnect (2FA) |
| POST | `/api/cloud-accounts/[id]/sync` | Manual sync (3/min) |
| GET | `/api/resources` | Filtered/paginated resource snapshot |
| POST | `/api/resources/[id]/start` | Live VM start (2FA) |
| POST | `/api/resources/[id]/stop` | Live VM stop (2FA) |
| POST | `/api/resources/[id]/restart` | Live VM restart (2FA) |
| POST | `/api/resources/[id]/pod-restart` | Live pod restart (2FA, 20/min) |
| GET | `/api/resources/[id]/pod-logs` | Tail pod logs (20/min) |
| GET/POST | `/api/schedules` | List / create auto-stop schedule |
| PATCH/DELETE | `/api/schedules/[id]` | Toggle / delete schedule |
| GET | `/api/dashboard/overview` | Home dashboard aggregate snapshot |
| GET | `/api/billing/summary` | Monthly totals |
| GET | `/api/billing/trend` | Cost trend series |
| GET | `/api/billing/by-service` | Spend by provider+service |
| GET/POST | `/api/alerts` | List / create budget alert |
| PATCH/DELETE | `/api/alerts/[id]` | Update / delete alert |
| GET | `/api/anomalies` | List cost anomalies |
| PATCH | `/api/anomalies/[id]` | Acknowledge / dismiss |
| GET | `/api/security/findings` | List posture findings |
| PATCH | `/api/security/findings/[id]` | Acknowledge / resolve |
| POST | `/api/security/scan` | Manual re-scan (2/min) |
| GET/POST | `/api/k8s-clusters` | List / connect cluster (live test) |
| GET/DELETE | `/api/k8s-clusters/[id]` | Read / disconnect (2FA) |
| POST | `/api/k8s-clusters/[id]/sync` | Manual cluster sync (3/min) |
| GET/POST | `/api/iac-states` | List / upload tfstate (5/min, 5 MB) |
| DELETE | `/api/iac-states/[id]` | Delete uploaded state |
| POST | `/api/iac-states/[id]/check` | On-demand drift check (5/min) |
| GET | `/api/drift/summary` | Drift summary per state |
| PATCH | `/api/drift/findings/[id]` | Resolve / re-open finding |
| GET | `/api/audit-logs` | Searchable audit trail |
| GET | `/api/search?q=` | Global resource search |
| GET | `/api/ai/config` | AI assistant enabled? |
| POST | `/api/ai/query` | Ask the cost assistant (10/min) |
| GET/POST | `/api/settings/two-factor` | 2FA status / enroll-confirm-disable |

</details>

---

## ⏱️ Background Jobs

Registered once at server boot by `src/instrumentation.ts` → `registerCronJobs()` in `src/lib/sync/scheduler.ts`.

| Job | Schedule | Env |
| --- | --- | --- |
| Cloud fleet sync | `*/N * * * *` (N = `SYNC_INTERVAL_MINUTES`, default 10) | `SYNC_INTERVAL_MINUTES` |
| Kubernetes sync | same cadence | same |
| Security scan | `*/M * * * *` (M = `SECURITY_SCAN_INTERVAL_MINUTES`, default 30) | `SECURITY_SCAN_INTERVAL_MINUTES` |
| VM schedules | `* * * * *` (every minute) | — |

A `globalThis.__cloudunifyCronRegistered` guard prevents cron stacking across Next.js dev hot-reloads. **Single-instance requirement**: run ONE app instance per database.

---

## 📁 Project Structure

```
src/
├── app/
│   ├── (auth)/                    # /login, /register
│   ├── (dashboard)/               # authenticated pages (vms, billing, k8s, …)
│   ├── api/                       # route handlers (see API Reference)
│   ├── layout.tsx  page.tsx       # root layout + home
│   └── globals.css
├── components/
│   ├── layout/                    # DashboardShell, Sidebar, Topbar
│   ├── charts/                    # CostTrend, CostByService, ProviderComparison
│   ├── k8s/                       # ConnectClusterDialog, PodLogsSheet
│   ├── ui/                        # shadcn primitives
│   └── …                          # HomeDashboard, ResourceTable, AiChatPanel, …
├── lib/
│   ├── providers/                 # plug-in pattern (aws, gcp, azure, mock)
│   ├── sync/                      # engine, k8s, scheduler, schedules, securityScan
│   ├── k8s/                       # provider (kubeconfig decrypt), normalize
│   ├── security/rules.ts          # shared scanner rules (pure)
│   ├── ai/                        # client (Groq), context, anomaly detection
│   ├── drift/                     # hardened tfstate parser + comparator
│   ├── alerts/evaluator.ts        # budget threshold evaluation
│   ├── notify/email.ts            # SMTP notifications
│   ├── __tests__/                 # 22 Mongo-free vitest specs
│   ├── auth.ts  session.ts        # NextAuth options, requireSession/RBAC
│   ├── crypto.ts                  # AES-256-GCM vault + key rotation
│   ├── http.ts                    # body caps, CSRF guard, client IP
│   ├── rateLimit.ts  lockout.ts  twoFactor.ts  redact.ts  audit.ts
│   └── db.ts  api.ts  utils.ts
├── models/                        # 13 Mongoose models
├── middleware.ts                  # CSP nonce + security headers
└── instrumentation.ts             # server-boot cron registration

scripts/
├── seed.ts                        # idempotent demo seed
├── migrate-resource-indexes.ts    # Phase 1 → Phase 2 resource indexes
└── rotate-encryption-key.ts       # vault re-encryption (all 4 fields)

Dockerfile                         # node:22-alpine multi-stage, standalone, unprivileged
docker-compose.yml                 # app + MongoDB 7
nginx.conf.example                 # TLS-termination template
.github/workflows/ci.yml           # lint→typecheck→test→build→docker + audit
```

---

## 🚀 Getting Started

Prerequisites: **Node.js 22+**, **MongoDB 6/7** running locally (or use the [Docker](#-docker) quickstart).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local
```

Then edit `.env.local` and generate the two secrets:

```bash
# NEXTAUTH_SECRET (base64, 32 random bytes)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# CREDENTIAL_ENCRYPTION_KEY (hex, 32 random bytes — must be 64 hex chars)
openssl rand -hex 32
```

```bash
# 3. Seed demo data (admin/viewer users, 3 mock accounts, resources,
#    cost records, a budget alert, a +75% cost spike for the anomaly demo)
npm run seed

# 4. Start the dev server
npm run dev
```

Open <http://localhost:3000>.

### Demo credentials

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@demo.local` | `demo1234` |
| Viewer | `viewer@demo.local` | `demo1234` |

---

## 🐳 Docker

Runs MongoDB 7 + CloudUnify with sensible defaults:

```bash
docker compose up --build
```

Then open <http://localhost:3000>, register an account, and use the onboarding wizard's **"Use demo data instead"** button to explore instantly.

> **Production:** override `NEXTAUTH_SECRET` and `CREDENTIAL_ENCRYPTION_KEY` via a `.env` file next to `docker-compose.yml` — the built-in defaults are for local demos only. `nginx.conf.example` contains a TLS-termination template (443 → app:3000, websocket upgrade headers, certbot notes).

The `Dockerfile` is a multi-stage build (`deps → build → runner`) on `node:22-alpine` producing a small image from Next's `standalone` output, running as an unprivileged user.

---

## ⚙️ Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MONGODB_URI` | yes | — | MongoDB connection string. |
| `NEXTAUTH_URL` | prod | — | Public URL; `https://` enables `__Secure-` cookies + HSTS. |
| `NEXTAUTH_SECRET` | yes | — | JWT signing secret (32 random bytes, base64). |
| `CREDENTIAL_ENCRYPTION_KEY` | yes | — | Vault primary key — 32 bytes as 64 hex chars. |
| `CREDENTIAL_ENCRYPTION_KEYS` | no | blank | Colon-separated retired keys, newest first. |
| `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY` | no | blank | Single retired-key convenience slot. |
| `CSP_ENFORCE` | no | Report-Only | `true` enforces the CSP header. |
| `SYNC_INTERVAL_MINUTES` | no | `10` | Cloud + K8s sync cadence (clamped 1–59). |
| `SECURITY_SCAN_INTERVAL_MINUTES` | no | `30` | Security scan cadence (clamped 1–59). |
| `ANOMALY_THRESHOLD_PERCENT` | no | `40` | Upward deviation % for anomalies. |
| `GROQ_API_KEY` | no | blank | AI assistant; unset = 503 + hidden launcher. Server-side only. |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | Override the Groq model id. |
| `ALLOW_MOCK_ACCOUNTS` | no | false | Allow demo accounts (ships `true` in compose/.env.example). |
| `SMTP_HOST` / `SMTP_PORT` | no | blank / 587 | Alert e-mail relay (blank disables; 465 = implicit TLS). |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | no | — | SMTP auth + sender. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | blank | Enable Google OAuth provider. |

---

## 🔑 Connecting Real Cloud Accounts

Use the **onboarding wizard** (`/onboarding`) or **Settings → Connect**. Credentials are tested live before saving and stored encrypted; **read-only access is all CloudUnify needs.**

### AWS
1. Create a dedicated IAM user (e.g. `cloudunify-reader`).
2. Attach **read-only policies only**: `EC2ReadOnlyAccess`, `AmazonS3ReadOnlyAccess`, Cost Explorer read (`ce:GetCostAndUsage`).
3. Enable **Cost Explorer** in the Billing console (can take ~24 h to activate).
4. Create an access key (usage: Other/CLI) and paste both into CloudUnify.

### GCP
1. Create a service account with read-only roles (**Viewer**, or Compute Viewer + Storage Viewer + Billing Viewer).
2. Create a **JSON key** and paste it into the form, optionally with Project ID + Billing account ID.

### Azure
1. Create an app registration / service principal: `az ad sp create-for-rbac --role Reader --scope /subscriptions/<id>`.
2. Create a client secret and grant **Reader** on the subscription.
3. Enter Tenant ID, Client ID, client secret and Subscription ID.

---

## ☸️ Kubernetes Clusters

Connect a cluster from **Kubernetes → Connect cluster** by pasting its **kubeconfig**.

- Valid YAML kubeconfig with a non-empty `clusters` array; the API server URL must be **https://**.
- Static token/cert credentials only — **exec-based authenticators are NOT executed** server-side.
- Credentials are vault-encrypted exactly like cloud credentials and never returned by any API.

Provider notes: **EKS** `aws eks update-kubeconfig` (export static creds), **GKE** `gcloud container clusters get-credentials`, **AKS** `az aks get-credentials`. The API server host must be reachable from the CloudUnify host.

The sync lists nodes + pods with pagination and stores only a curated `rawMeta` whitelist — full Pod specs (which can embed env secrets) never enter the database.

---

## 🤖 AI Cost Assistant (Groq)

The cost assistant answers questions about **your** synced estate using Groq's OpenAI-compatible endpoint.

1. Create an API key at <https://console.groq.com/keys>.
2. Set `GROQ_API_KEY` in the environment and restart.
3. The chat launcher appears in the dashboard; queries are answered strictly from the synced estate snapshot (the model is instructed to never invent numbers), rate-limited per user and logged.

**Design details:**
- Default model `openai/gpt-oss-120b`; override with `GROQ_MODEL` (Groq retires models periodically).
- A ~12,000-char (≈3k-token) plain-text estate snapshot is built per query — strictly scoped to the user's accounts, never credentials, never `rawMeta`.
- Reasoning-model aware: `max_tokens` starts at 2048 and widens to 4096 on a single empty-answer retry.
- When `GROQ_API_KEY` is unset, the feature is fully gated off: the API answers 503 and the UI hides the launcher. Key changes are picked up on the next request (client cache is keyed on the current key value).

---

## 🔒 Two-Factor Authentication

Opt-in from **Settings → Two-Factor Authentication**:

1. **Enroll** — a TOTP secret is generated and stored vault-encrypted in a *pending* state. The UI renders a **scannable QR code** (`qrcode.react`, client-side) with the setup key / raw `otpauth://` URI as fallback.
2. **Confirm** — 2FA only activates after a valid code proves the key was entered correctly (a mistyped entry can never arm 2FA).
3. **Use** — destructive actions prompt for a 6-digit code. Codes are **single-use** (replay-protected) and rate-limited 5/min.

---

## 🧪 Testing & CI/CD

- **Unit suite**: 309 test cases across 22 spec files in `src/lib/__tests__`, all **Mongo-free** (pure logic + mocked SDK transports) — crypto vault, lockout, 2FA (incl. replay), rate limits, HTTP hardening, redaction, injection attempts, sync engine, schedules, anomaly/alert decisions, security rules, all four providers, k8s, drift parser/comparator, AI client/context.
- **CI gates** (`.github/workflows/ci.yml`): `lint` → `typecheck` → `test` → `build` → **Docker image build**.
- **Dependency audit** job: `npm audit --audit-level=high`, deliberately **non-blocking** (known Next 14 advisories are mitigated operationally).
- **E2E approach**: manual walkthroughs captured as repo screenshots (`step1-…` … `step8-…`).

---

## 🛠️ Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server. |
| `npm run build` | Production build (standalone output). |
| `npm run start` | Serve the production build. |
| `npm run lint` | ESLint (`next lint`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Vitest suite (Mongo-free unit tests). |
| `npm run seed` | Wipe + rebuild demo data (`tsx scripts/seed.ts`). |
| `npm run migrate-resource-indexes` | Create/verify Phase 2 resource indexes. **MUST run before deploying Phase 2 to a Phase 1 database.** |
| `npm run rotate-key` | Re-encrypt vault ciphertexts (all four fields) onto the primary key. |

---

## ⚠️ Known Limitations

- **Monthly anomaly granularity** — cost records are monthly; day/week spike windows are out of scope.
- **IAM no-MFA scanner skipped** — scans cover world-open ports + public buckets only in v1.
- **Single-instance rate limits** — in-memory/in-process; run ONE app instance per database (Redis is the drop-in upgrade path).
- **Cost sync best-effort** — billing failures never fail a sync; accounts may show zero cost data.
- **Externally triggerable lockout** — accepted trade-off (short window + audit + rate limit).
- **GCP costs limited** — Cloud Billing API only; BigQuery export recommended for production.
- **Azure IPs omitted** — private IPs live on NICs (recorded in `rawMeta`).
- **K8s exec kubeconfigs unsupported** — static token/cert kubeconfigs required.
- **K8s sync cap** — 1,500 pods/cluster.
- **No shared-org model** — accounts/data are per-user.

---

## 🗺️ Roadmap

- [ ] Redis-backed rate limiting for multi-instance deployments.
- [ ] Shared-organization resource pool (team-owned accounts).
- [ ] IAM no-MFA security check.
- [ ] Day/week-granular cost anomaly windows.
- [ ] Next.js 15 upgrade (routes/models are already App Router-native).

---

## ❓ FAQ

**Who owns cloud accounts and data?**
Cloud accounts are **per-user owned**: every account you connect belongs to your user, and all resources/cost data flows from your own accounts only. The `viewer` role provides **read-only** access to the data owned by that viewer's own connected accounts. There is no shared-organization pool yet — one user's accounts are never visible to another.

**Do I need real cloud credentials to try it?**
No. Run `npm run seed` and sign in as the demo admin — three deterministic mock fleets make every feature explorable offline, credential-free.

**Where is the deep technical reference?**
See [`PROJECT_DOCUMENTATION.md`](PROJECT_DOCUMENTATION.md) for the full data model, security architecture, per-module internals and operations runbooks.

---

## 📄 License

Private / proprietary. All rights reserved.

---

<div align="center">

**CloudUnify** — one calm dashboard for your entire multi-cloud estate.

*Built with ❤️ using Next.js, TypeScript and MongoDB.*

</div>
