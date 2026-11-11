# System Architecture

> **Panoptes** — Multi-cloud management platform.  
> Last updated: 2026-09-20

---

## Overview

Panoptes is a Next.js 14 (App Router) application with a MongoDB backend. It connects to multiple cloud providers (AWS, Azure, GCP) and Kubernetes clusters, normalizes their data into a unified schema, and surfaces cost intelligence, security posture, savings recommendations, and operational management features through a single dashboard.

```
┌─────────────────────────────────────────────────────────────┐
│                        Browser                              │
│              Next.js React Server Components                │
└───────────────────────┬─────────────────────────────────────┘
                        │ HTTPS
┌───────────────────────▼─────────────────────────────────────┐
│                  Next.js API Routes                         │
│    /api/auth  /api/cloud-accounts  /api/k8s-clusters        │
│    /api/billing  /api/ai  /api/health  ...                  │
└──────┬──────────────┬───────────────┬────────────────┬──────┘
       │              │               │                │
  ┌────▼────┐   ┌─────▼────┐  ┌──────▼──────┐  ┌─────▼──────┐
  │ MongoDB │   │ Provider │  │ K8s Provider│  │ OpenRouter │
  │ (Atlas) │   │ Layer    │  │    Layer    │  │  AI API    │
  └─────────┘   └─────┬────┘  └──────┬──────┘  └────────────┘
                      │              │
              ┌───────▼──────────────▼────────┐
              │  AWS / Azure / GCP / K8s APIs │
              └───────────────────────────────┘
```

---

## Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 14 (App Router, RSC) |
| Language | TypeScript (strict) |
| Database | MongoDB 6 via Mongoose |
| Auth | NextAuth.js v4 (JWT + credentials) |
| Styling | Tailwind CSS + shadcn/ui |
| AI | OpenRouter (model-agnostic) |
| Testing | Vitest |
| Container | Docker + Docker Compose |

---

## Directory structure

```
src/
├── app/
│   ├── (dashboard)/          # Authenticated app pages
│   │   ├── billing/
│   │   ├── kubernetes/
│   │   ├── plans/
│   │   ├── security/
│   │   └── settings/
│   ├── api/                  # API routes (Next.js Route Handlers)
│   │   ├── ai/
│   │   ├── billing/
│   │   │   └── webhook/      # Stripe webhook (HMAC-verified)
│   │   ├── cloud-accounts/
│   │   ├── health/           # Public health probe
│   │   ├── k8s-clusters/
│   │   ├── recommendations/
│   │   ├── resources/
│   │   ├── security/
│   │   └── subscription/
│   └── auth/                 # Login / register pages
├── components/               # Shared React components
├── lib/
│   ├── billing/
│   │   └── entitlements.ts   # Server-side plan matrix + enforcement
│   ├── k8s/
│   │   ├── normalize.ts      # K8s event/metrics normalizers
│   │   └── provider.ts       # Live + Mock K8s provider
│   ├── providers/            # Cloud provider adapters (AWS/Azure/GCP)
│   ├── reports/              # Excel / PDF report generators
│   ├── audit.ts              # Audit log helper
│   ├── crypto.ts             # AES-256-GCM credential encryption
│   ├── logger.ts             # Structured JSON logger (Phase 12)
│   ├── rateLimit.ts          # In-memory rate limiter
│   ├── session.ts            # Session helpers + role enforcement
│   └── twoFactor.ts          # TOTP 2FA enforcement
├── models/                   # Mongoose models
│   ├── AuditLog.ts
│   ├── CloudAccount.ts
│   ├── K8sCluster.ts
│   ├── Organization.ts
│   ├── Resource.ts
│   ├── Subscription.ts       # Plan tiers: free/starter/growth/enterprise
│   ├── SystemIncident.ts
│   └── User.ts
└── middleware.ts              # CSP nonce + security headers (Edge)
```

---

## Security model

### Credential encryption
Cloud provider credentials and kubeconfigs are encrypted at rest using AES-256-GCM (`lib/crypto.ts`). The encryption key is stored in `CREDENTIAL_ENCRYPTION_KEY` env var — never in the database or source code. Decryption happens in-memory in the provider layer only.

### Authentication
NextAuth.js JWT sessions. Tokens are signed with `NEXTAUTH_SECRET`. Session contains `userId`, `organizationId`, and `role` (`admin` | `viewer`). Every protected API route calls `requireSession()` which throws with a 401 HTTP error if the session is absent or expired.

### Multi-tenancy (org isolation)
Every database query on org-scoped models includes an `organizationId` filter. The `requireSession()` helper extracts `organizationId` from the JWT — users can never query another org's data. Cross-tenant isolation is tested in `src/lib/__tests__/tenantIsolation.test.ts`.

### Role-based access
`session.role` is checked at the API layer:
- `viewer` — read access only
- `admin` — write, destructive actions, 2FA-gated operations

### Two-factor authentication (TOTP)
High-risk operations (pod delete, cloud account delete, account deletion) require a TOTP code via `requireTwoFactorForDestructive()`. The TOTP secret is stored `select: false` and never returned to clients.

### Content Security Policy
The Edge middleware (`middleware.ts`) generates a per-request CSP nonce and attaches it plus other hardening headers (`X-Frame-Options`, `X-Content-Type-Options`, HSTS) to every page response. The webhook endpoint (`/api/billing/webhook`) does its own HMAC-SHA256 verification.

---

## Plan tiers and entitlements

Plans are enforced server-side via `lib/billing/entitlements.ts`. The feature matrix:

| Feature | Free | Starter | Growth | Enterprise |
|---------|------|---------|--------|------------|
| Cloud accounts | 1 | 3 | ∞ | ∞ |
| Resources | 100 | 2,000 | ∞ | ∞ |
| Cost analytics | ✗ | ✓ | ✓ | ✓ |
| Security scanning | ✗ | ✓ | ✓ | ✓ |
| AI Copilot | ✗ | ✗ | ✓ | ✓ |
| Kubernetes | ✗ | ✗ | ✓ | ✓ |
| SSO/SAML | ✗ | ✗ | ✗ | ✓ |
| Audit log retention | 7d | 30d | 90d | 365d |

`getEffectiveTier()` downgrades `past_due`/`cancelled` subscriptions to `free` automatically.

---

## Kubernetes provider layer

```
IK8sProvider interface
    ├── LiveK8sProvider     — real @kubernetes/client-node calls
    │   └── kubeconfig decrypted in-memory only
    └── MockK8sProvider     — deterministic PRNG (xmur3 + mulberry32)
        └── no credentials, safe for demos
```

Provider selected at request time based on `cluster.isMock`. Live provider decrypts the kubeconfig from MongoDB (`select: false` field) using AES-256-GCM.

---

## Background jobs

Background sync jobs are invoked via Next.js API routes triggered by external schedulers (cron, Vercel cron, or custom runner). Each job:
- Records start/end time, status, duration, error message
- Is org-scoped (never processes another org's data)
- Uses idempotent upsert writes (no duplicates on retry)

---

## Observability

- **Health endpoint:** `GET /api/health` — DB ping, memory, env checks, active incidents. Returns 200/206/503.
- **Structured logging:** `lib/logger.ts` — NDJSON to stdout in production. Sensitive fields auto-redacted.
- **Audit log:** Every sensitive action (credential create/delete, pod delete, 2FA ops, GDPR export/deletion) is recorded in `AuditLog` collection.
- **Error tracking:** Application errors are logged with `logger.error()`. Integrate Sentry by wrapping `logger.error()` with `Sentry.captureException()`.

---

## Key environment variables

See [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md) for the complete list.

| Variable | Purpose |
|----------|---------|
| `MONGODB_URI` | Database connection |
| `NEXTAUTH_SECRET` | JWT signing |
| `CREDENTIAL_ENCRYPTION_KEY` | Credential vault key |
| `GROQ_API_KEY` | AI Copilot |
| `STRIPE_WEBHOOK_SECRET` | Billing webhook HMAC |
