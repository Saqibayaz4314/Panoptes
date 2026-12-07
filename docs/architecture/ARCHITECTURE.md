# System Architecture

> **Panoptes** — Multi-cloud management platform.
> Last updated: **2026-11-11** (Updated from deep audit; previous version dated 2026-09-20 was stale)

---

## Overview

Panoptes is a **Next.js 14 (App Router)** application with a **MongoDB/Mongoose** backend. It connects to multiple cloud providers (AWS, Azure, GCP, DigitalOcean, Hetzner, Linode) and Kubernetes clusters, normalizes their data into a unified schema, and surfaces cost intelligence, security posture, savings recommendations, and operational management features through a single dashboard.

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser                                   │
│              Next.js React Client Components                     │
└──────────────────────────┬──────────────────────────────────────┘
                           │ HTTPS (same-origin only)
┌──────────────────────────▼──────────────────────────────────────┐
│                  Next.js 14 App Router                           │
│    /api/auth  /api/cloud-accounts  /api/k8s-clusters            │
│    /api/billing  /api/ai  /api/health  /api/action-requests     │
│    /api/alerts  /api/audit-logs  /api/organizations  ...        │
└──────┬───────────────┬───────────────┬────────────────┬─────────┘
       │               │               │                │
  ┌────▼────┐   ┌──────▼─────┐  ┌─────▼──────┐  ┌────▼────────┐
  │ MongoDB │   │  Provider  │  │K8s Provider│  │ Groq (AI)   │
  │(Mongoose│   │   Layer    │  │   Layer    │  │ OpenAI-compat│
  │  ODM)   │   │aws/gcp/az/ │  │            │  │ API endpoint │
  │         │   │ do/hz/lin  │  │            │  │             │
  └─────────┘   └──────┬─────┘  └─────┬──────┘  └─────────────┘
                        │              │
                ┌───────▼──────────────▼────────────────────────┐
                │ AWS / Azure / GCP / DigitalOcean / Hetzner /  │
                │ Linode / K8s APIs                             │
                └───────────────────────────────────────────────┘

Background (in-process, via src/instrumentation.ts + node-cron):
  syncAll()          — cloud resource + cost sync (every N minutes)
  syncAllK8s()       — Kubernetes cluster sync
  scanAllAccounts()  — security posture scan
  processDueSchedules() — VM auto-stop/start schedules
  runTrialLifecycle()   — trial reminders + expiry downgrade
  processDueDeliveries() — webhook/Slack retry worker
  processDueScheduledReports() — scheduled email reports
```

> ⚠️ **Multi-replica warning:** Background cron runs inside the web process via `globalThis` guard (single-process duplicate prevention only). With 2+ replicas, every job runs on every instance. Add distributed locking or move to an external scheduler before horizontal scaling.

---

## Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Framework | Next.js 14 (App Router) | `output: 'standalone'` for Docker |
| Language | TypeScript 5.9 | Strict mode; `tsconfig.json` |
| UI | React 18, Tailwind CSS 3, Radix UI, Lucide | Recharts for charts |
| Database | MongoDB (Mongoose 8) | 23 models, indexed per-org |
| Auth | NextAuth 4 (JWT sessions) | Credentials + Google OAuth |
| AI | Groq (OpenAI-compatible endpoint via `openai` SDK) | Env: `GROQ_API_KEY` |
| Payments | Stripe (via `stripe` npm package) | Env: `STRIPE_SECRET_KEY` |
| Email | Nodemailer | Env: `SMTP_*` |
| Encryption | AES-256-GCM (Node.js `crypto`) | Env: `CREDENTIAL_ENCRYPTION_KEY` |
| Background jobs | node-cron 4 | In-process; not safe for multi-replica |
| Testing | Vitest 4 | 1597 tests, 107 files |
| Cloud SDKs | AWS SDK v3, `@azure/arm-*`, `@google-cloud/*`, `@kubernetes/client-node`; DigitalOcean/Hetzner/Linode via REST (shared `rest.ts` client) | |

---

## Directory Structure

```
src/
├── app/
│   ├── (auth)/              # Login, register, forgot/reset password pages
│   ├── (dashboard)/         # All protected dashboard pages
│   │   ├── dashboard/       # Main overview
│   │   ├── vms/             # VM inventory
│   │   ├── storage/         # Storage inventory
│   │   ├── billing/         # Cost analysis
│   │   ├── alerts/          # Budget alerts
│   │   ├── anomalies/       # Cost anomalies
│   │   ├── security/        # Security findings
│   │   ├── iac-drift/       # Terraform drift
│   │   ├── kubernetes/      # K8s observability
│   │   ├── copilot/         # AI assistant
│   │   ├── optimization/    # Savings recommendations
│   │   ├── action-requests/ # Approval workflow
│   │   ├── executive/       # Executive report
│   │   ├── audit-log/       # Audit log
│   │   ├── settings/        # Settings (plan, Slack, webhooks)
│   │   └── plans/           # Pricing / upgrade
│   ├── api/                 # ~60+ API route handlers
│   │   ├── auth/            # NextAuth + register + forgot/reset password
│   │   ├── cloud-accounts/  # CRUD + sync trigger
│   │   ├── resources/       # VM + storage inventory
│   │   ├── billing/         # Cost data + Stripe checkout/portal/webhook
│   │   ├── alerts/          # Alert rules CRUD
│   │   ├── anomalies/       # Cost anomaly list + acknowledge
│   │   ├── security/        # Security findings + acknowledge
│   │   ├── iac-drift/       # Drift findings + export (org-scoped fix applied 2026-11-11)
│   │   ├── k8s-clusters/    # Cluster CRUD + sync + pod/node/deploy ops
│   │   ├── ai/              # Copilot query + config + history
│   │   ├── optimization/    # Recommendations + snooze/dismiss/actions
│   │   ├── action-requests/ # Approval CRUD + approve/reject + execute
│   │   ├── executive/       # Report assembly + PDF + scheduled + share
│   │   ├── audit-logs/      # List + export
│   │   ├── account/data/    # GDPR export + deletion schedule (fields added 2026-11-11)
│   │   ├── organizations/   # Org management + membership
│   │   └── health/          # Liveness probe (see security note below)
│   └── layout.tsx           # Root layout, theme provider, toast
├── lib/
│   ├── providers/           # aws.ts, gcp.ts, azure.ts, digitalocean.ts, hetzner.ts, linode.ts, mock.ts, rest.ts + collectionHealth
│   ├── sync/                # engine.ts, scheduler.ts, k8s.ts, securityScan.ts
│   ├── k8s/                 # provider.ts (live + mock), rollout
│   ├── billing/             # entitlements.ts, gate.ts, plans.ts, stripe*, trial*
│   ├── approval/            # engine.ts (pure state machine), target.ts
│   ├── optimization/        # engine.ts, idleDetector.ts, rightSizer.ts
│   ├── security/            # rules.ts
│   ├── reports/             # executiveReport.ts, driftExcel.ts, pdfWriter.ts
│   ├── notify/              # emitters.ts, deliveryService.ts, emailTemplates.ts
│   ├── ai/                  # context.ts, anomaly.ts
│   ├── alerts/              # evaluator.ts
│   ├── auth.ts              # NextAuth config + callbacks
│   ├── session.ts           # requireSession(), requireWriteAccess()
│   ├── rateLimit.ts         # In-memory rate limiter (single-process only)
│   ├── lockout.ts           # Login lockout state machine
│   ├── twoFactor.ts         # TOTP verify + replay protection
│   ├── crypto.ts            # AES-256-GCM encrypt/decrypt
│   ├── audit.ts             # logAudit() helper
│   ├── tenancy.ts           # requireOrgScope() helper
│   ├── db.ts                # Mongoose connect (global singleton)
│   ├── http.ts              # crossOriginGuard(), readJsonBody()
│   └── redact.ts            # Sanitize sensitive values from logs
├── models/                  # 23 Mongoose models (all org-scoped)
│   ├── User.ts              # + deletionScheduledAt/deletionReason (added 2026-11-11)
│   ├── Organization.ts      # + deletionScheduledAt/deletionReason (added 2026-11-11)
│   ├── CloudAccount.ts
│   ├── Resource.ts
│   ├── CostRecord.ts
│   ├── CostAnomaly.ts
│   ├── CostRecommendation.ts
│   ├── Alert.ts
│   ├── SecurityFinding.ts
│   ├── DriftFinding.ts
│   ├── IacState.ts
│   ├── K8sCluster.ts
│   ├── ActionRequest.ts
│   ├── AuditLog.ts
│   ├── Invitation.ts
│   ├── OrgMembership.ts
│   ├── Subscription.ts
│   ├── BillingEvent.ts
│   ├── VmSchedule.ts
│   ├── ScheduledReport.ts
│   ├── ScheduledReportDelivery.ts
│   ├── NotificationDelivery.ts
│   ├── SlackIntegration.ts
│   ├── Webhook.ts
│   ├── ReportShareLink.ts
│   ├── UserSession.ts
│   ├── SystemIncident.ts
│   └── AiQueryLog.ts
├── types/next-auth.d.ts     # Augmented session type
├── middleware.ts             # CSP nonce + security headers (Edge runtime)
└── instrumentation.ts       # Server-boot hook: registers cron jobs
```

---

## Security Model

### Credential Encryption
Cloud provider credentials and kubeconfigs are encrypted at rest using **AES-256-GCM** (`lib/crypto.ts`). The key is in `CREDENTIAL_ENCRYPTION_KEY` env var — never in the database. Decryption is in-memory in the provider layer only. Key rotation: `scripts/rotate-encryption-key.ts`.

### Authentication
NextAuth.js JWT sessions. Tokens signed with `NEXTAUTH_SECRET`. Session payload: `userId`, `organizationId`, `role`, `sessionId`.

> ⚠️ **Known gap:** `role` is baked into the JWT at login. If a user is demoted, the old role remains valid until the JWT expires (~30 days). `sessionVersion` exists for "sign out everywhere" but is not bumped on role changes.

### Multi-Tenancy (Org Isolation)
Every database query on org-scoped models includes an `organizationId` filter. `requireSession()` extracts `organizationId` from the JWT. Cross-tenant isolation tested in `src/lib/__tests__/tenantIsolation.test.ts`.

> 🔴 **Fixed 2026-11-11:** IaC drift export `/api/iac-drift/export` previously had no org filter (`DriftFinding.find({})`). Now correctly scoped to the requesting org's cloud accounts.

### Role-Based Access
`session.role` checked at the API layer:
- `viewer` — read-only
- `member` — write access to most operations
- `admin` — write + member management + action approvals
- `owner` — all admin permissions + cannot be demoted by others

### Two-Factor Authentication (TOTP)
High-risk operations require a TOTP code via `requireTwoFactorForDestructive()`. Secret stored `select: false`. Replay protection via `lastTotpStep` (atomic counter, never reused).

### Content Security Policy

> ✅ **Verified 2026-11-11:** `middleware.ts` serves a nonce-based, `'strict-dynamic'` CSP that is **enforced by default** (set `CSP_ENFORCE=false` for report-only). The static CSP headers previously duplicated in `next.config.mjs` were removed; `'unsafe-eval'` is present in development builds only. Verified in a production build with zero violations.

### Rate Limiting

> ⚠️ **Known gap:** `lib/rateLimit.ts` uses an in-memory `Map`. With multiple Node.js replicas, each has an independent counter. Redis or similar shared store is required for multi-instance deployments.

### Cross-Origin Protection
Every mutating API route calls `crossOriginGuard(req)` which checks the `Origin` header matches the app's base URL.

---

## Plan Tiers and Entitlements

Enforced server-side via `lib/billing/entitlements.ts` using `requireFeature(session, featureKey)`.

| Feature | Free | Starter | Growth (Pro) | Enterprise |
|---------|------|---------|--------|------------|
| Cloud accounts | 1 | 3 | ∞ | ∞ |
| Resources | 100 | 2,000 | ∞ | ∞ |
| Members | 1 | 5 | ∞ | ∞ |
| Cost analytics | ✗ | ✓ | ✓ | ✓ |
| Security scanning | ✗ | ✓ | ✓ | ✓ |
| AI Copilot | ✗ | ✗ | ✓ | ✓ |
| Kubernetes | ✗ | ✗ | ✓ | ✓ |
| Approval workflows | ✗ | ✗ | ✓ | ✓ |
| Advanced exports | ✗ | ✗ | ✓ | ✓ |
| Slack / Webhook alerts | ✗ | ✓ | ✓ | ✓ |
| Scheduled reports | ✗ | ✗ | ✓ | ✓ |
| SSO/SAML | ✗ | ✗ | ✗ | ✓ (not built) |
| SCIM | ✗ | ✗ | ✗ | ✓ (not built) |
| Custom roles | ✗ | ✗ | ✗ | ✓ (not built) |
| Audit log retention | 7d | 30d | 90d | 365d |

Stored plan tier `growth` is displayed as **Pro** everywhere. Legacy `starter` tier is hidden. `getEffectiveTier()` downgrades `past_due`/`cancelled`/expired-trial subscriptions to `free`.

---

## Approval Workflow State Machine

```
         ┌─────────┐
 create  │         │ approve (owner/admin, non-self)
 ───────▶│ pending ├────────────────────────────────▶ ┌──────────┐
         │         │                                   │ approved │
         └────┬────┘                                   └────┬─────┘
              │ reject (admin or requester)                 │ reject (admin)
              │                                             │
              ▼                                             │ execute (write role, non-self-approved)
         ┌──────────┐                                       │
         │ rejected │◀──────────────────────────────────────┘
         └──────────┘                                       │
                                                            ▼
                                                     ┌───────────┐
                                                     │ executing │ ← atomic findOneAndUpdate claim
                                                     └─────┬─────┘
                                                           │
                                           ┌───────────────┼───────────────┐
                                           │               │               │
                                           ▼               ▼               ▼
                                      ┌─────────┐    ┌────────┐    ┌──────────────┐
                                      │completed│    │ failed │    │ unconfirmed  │
                                      └─────────┘    └────────┘    │ (held open)  │
                                                                    └──────────────┘
```

> ⚠️ **Known bug:** `approvedBy` is currently set even on rejected transitions. Fix pending.

---

## Background Jobs (Cron)

Registered once at server boot via `src/instrumentation.ts` → `lib/sync/scheduler.ts`:

| Job | Schedule | Notes |
|-----|----------|-------|
| `syncAll()` | Every `SYNC_INTERVAL_MINUTES` (default: 10) | Cloud resource + cost sync |
| `syncAllK8s()` | Same as syncAll | Kubernetes cluster sync |
| `scanAllAccounts()` | Every `SECURITY_SCAN_INTERVAL_MINUTES` (default: 30) | Security posture scan |
| `processDueSchedules()` | Every minute | VM auto-stop/start |
| `runTrialLifecycle()` | Hourly (at :05) | Trial reminders + expiry downgrade |
| `processDueDeliveries()` | Every minute | Webhook/Slack retry with lease |
| `processDueScheduledReports()` | Every minute | Scheduled email reports |

> ⚠️ Only `processDueDeliveries()` has lease-based idempotency for multi-replica safety.

---

## Kubernetes Provider Layer

```
IK8sProvider (interface)
    ├── LiveK8sProvider     — real @kubernetes/client-node calls
    │   └── kubeconfig decrypted in-memory only (never stored plain)
    └── MockK8sProvider     — deterministic PRNG (xmur3 + mulberry32)
        └── no credentials, safe for demos / seed data
```

Provider selected per request based on `cluster.isMock`.

---

## Observability

- **Health endpoint:** `GET /api/health` — DB ping + latency, memory, env var presence, active incidents (200/206/503)
  > ⚠️ Public endpoint exposes memory, DB latency, uptime, incident titles. Should be split into public liveness + authenticated readiness.
- **Structured logging:** `lib/logger.ts` — NDJSON to stdout in production. Sensitive fields auto-redacted via `lib/redact.ts`.
- **Audit log:** Every sensitive action recorded in `AuditLog` collection.
- **Error tracking:** Logs via `logger.error()`. Integrate Sentry by wrapping with `Sentry.captureException()`.

---

## Key Environment Variables

See [`.env.example`](../.env.example) and [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md) for the complete reference.

| Variable | Purpose | Required |
|----------|---------|----------|
| `MONGODB_URI` | Database connection | ✅ Yes |
| `NEXTAUTH_SECRET` | JWT signing key | ✅ Yes |
| `NEXTAUTH_URL` | Public app URL | ✅ Yes |
| `CREDENTIAL_ENCRYPTION_KEY` | AES-256-GCM vault key (64-char hex) | ✅ Yes |
| `GROQ_API_KEY` | AI Copilot (Groq endpoint) | Optional |
| `GROQ_MODEL` | Override Groq model ID | Optional |
| `SMTP_HOST/PORT/USER/PASS/FROM` | Email delivery | Optional |
| `STRIPE_SECRET_KEY` | Stripe payments | Optional |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook HMAC | Optional |
| `STRIPE_PRICE_PRO` | Pro plan price ID | Optional |
| `GOOGLE_CLIENT_ID/SECRET` | Google OAuth | Optional |
| `CSP_ENFORCE` | Enforced by default; set `false` to run report-only | Optional |
| `SYNC_INTERVAL_MINUTES` | Cloud sync cadence (default: 10) | Optional |
| `SECURITY_SCAN_INTERVAL_MINUTES` | Security scan cadence (default: 30) | Optional |
| `ALLOW_MOCK_ACCOUNTS` | Enable demo/mock cloud accounts | Optional |
| `ANOMALY_THRESHOLD_PERCENT` | Cost spike threshold (default: 40) | Optional |

> **Removed/renamed from older docs:**
> - `ENCRYPTION_KEY` → now `CREDENTIAL_ENCRYPTION_KEY`
> - `OPENROUTER_API_KEY` → now `GROQ_API_KEY` (Groq endpoint, OpenAI-compatible)
> - Roles `admin`/`viewer` expanded to `owner`/`admin`/`member`/`viewer`
