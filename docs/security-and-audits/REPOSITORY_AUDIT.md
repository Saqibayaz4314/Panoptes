# Panoptes — Repository Audit
**Phase 0 | Date: 2026-09-18 | Auditor: Antigravity AI**

---

## 1. Stack & Architecture

| Layer | Technology | Version |
|-------|-----------|---------|
| Framework | Next.js (App Router) | 14.2.35 |
| Language | TypeScript | 5.9.3 |
| Database | MongoDB via Mongoose | 8.24.4 |
| Auth | NextAuth.js (JWT sessions) | 4.24.15 |
| UI | Radix UI + shadcn/ui + Tailwind CSS | Tailwind 3.4.19 |
| Charts | Recharts | 3.10.1 |
| AI | OpenAI SDK | 7.8.0 |
| K8s | @kubernetes/client-node | 1.4.0 |
| Validation | Zod | 4.4.3 |
| 2FA | otplib (TOTP) | 12.0.1 |
| Encryption | Node.js crypto (AES-256-GCM) | built-in |
| Exports | ExcelJS | 4.4.0 |
| Email | Nodemailer | 9.0.5 |
| Scheduler | node-cron | 4.6.0 |
| Testing | Vitest | 4.1.11 |
| Theme | next-themes | 0.4.6 |

---

## 2. Folder Structure

```
src/
├── app/
│   ├── (auth)/           — login, register, forgot-password, 2FA
│   ├── (dashboard)/      — 13 protected routes
│   ├── api/              — 24 API route groups
│   ├── home/             — public landing page
│   ├── pricing/          — public pricing page
│   ├── docs/             — public docs page
│   └── status/           — public status page
├── components/
│   ├── layout/           — Sidebar, Topbar, DashboardShell
│   ├── ui/               — shadcn/ui primitives
│   ├── charts/           — Recharts wrappers
│   ├── landing/          — LandingPage.tsx (34 KB)
│   ├── k8s/              — Kubernetes UI components
│   └── docs/             — Documentation components
├── models/               — 20 Mongoose models
├── lib/
│   ├── providers/        — aws.ts, azure.ts, gcp.ts, mock.ts
│   ├── sync/             — engine.ts, k8s.ts, securityScan.ts, scheduler.ts
│   ├── security/         — rules.ts
│   ├── ai/               — AI context/client utilities
│   ├── reports/          — Report generation
│   ├── optimization/     — Savings recommendation engine
│   ├── drift/            — IaC drift detection
│   ├── notify/           — Alert dispatch
│   └── __tests__/        — 24 test files (vitest)
├── hooks/                — use-toast.ts
└── types/                — next-auth.d.ts augmentation
```

---

## 3. Dashboard Routes

| Route | File Exists | Status |
|-------|------------|--------|
| `/` (Dashboard) | ✅ | Partial — data partially real |
| `/vms` | ✅ | Partial — real API exists |
| `/storage` | ✅ | Partial — real API exists |
| `/kubernetes` | ✅ | Partial — deploy list, scale, events |
| `/billing` | ✅ | Partial — TS errors in page |
| `/optimization` | ✅ | Partial — recommendations list |
| `/alerts` | ✅ | Partial — alert list UI |
| `/anomalies` | ✅ | Partial — TS errors in page |
| `/security` | ✅ | Partial — findings list |
| `/iac-drift` | ✅ | Partial — TS errors in page |
| `/audit-log` | ✅ | Partial — TS errors in page |
| `/plans` | ✅ | UI Only — not connected to entitlements |
| `/settings` | ✅ | Partial — profile, 2FA, team, cloud accounts |
| `/onboarding` | ✅ | Partial — cloud account connect flow |

---

## 4. API Routes Inventory

| Route Group | Exists | Notes |
|-------------|--------|-------|
| `/api/auth` | ✅ | NextAuth — credentials + Google OAuth |
| `/api/cloud-accounts` | ✅ | CRUD + connect/disconnect |
| `/api/resources` | ✅ | Inventory list + detail |
| `/api/dashboard` | ✅ | Aggregated stats |
| `/api/search` | ✅ | Global resource search |
| `/api/security` | ✅ | Findings CRUD |
| `/api/optimization` | ✅ | Recommendations CRUD |
| `/api/anomalies` | ✅ | Cost anomaly list |
| `/api/billing` | ✅ | Cost records + breakdown |
| `/api/k8s-clusters` | ✅ | K8s cluster CRUD |
| `/api/ai` | ✅ | AI Copilot chat endpoint |
| `/api/alerts` | ✅ | Alert rules CRUD |
| `/api/audit-logs` | ✅ | Audit log query |
| `/api/drift` | ✅ | IaC drift findings |
| `/api/iac-drift` | ✅ | Duplicate? needs audit |
| `/api/iac-states` | ✅ | IaC state uploads |
| `/api/invitations` | ✅ | Team invitation flow |
| `/api/users` | ✅ | User profile |
| `/api/settings` | ✅ | Org settings |
| `/api/schedules` | ✅ | VM schedule management |
| `/api/slack` | ✅ | Slack integration |
| `/api/subscription` | ✅ | Subscription status |
| `/api/webhooks` | ✅ | Outbound webhook CRUD |
| `/api/health` | ✅ | Health check endpoint |

---

## 5. Database Models (20 total)

| Model | Key Fields |
|-------|------------|
| User | email, passwordHash, role, organizationId, 2FA, lockout |
| Organization | name, slug, plan, ownerId |
| Invitation | email, role, token, organizationId |
| CloudAccount | provider, credentials (encrypted), status, lastSyncedAt |
| Resource | provider, resourceType, region, tags, metadata |
| CostRecord | provider, date, service, amount, currency |
| CostAnomaly | baseline, current, severity, status |
| CostRecommendation | category, estimatedSaving, confidence, status |
| SecurityFinding | checkId, severity, status, evidence, remediationGuidance |
| DriftFinding | resource, expected, actual, severity |
| IacState | provider, stateData, uploadedAt |
| AuditLog | userId, action, metadata, ipAddress |
| Alert | type, severity, status, channels |
| K8sCluster | name, kubeconfig (encrypted), cloudAccountId |
| Subscription | plan, status, stripeCustomerId |
| VmSchedule | resourceId, startCron, stopCron |
| SlackIntegration | webhookUrl (encrypted) |
| Webhook | url, events, secret (encrypted) |
| AiQueryLog | query, response, userId, organizationId |
| SystemIncident | title, severity, status |

---

## 6. Cloud Provider Adapters

| Provider | File Size | Status |
|----------|-----------|--------|
| AWS | aws.ts (20 KB) | Implemented — EC2, S3, Cost Explorer |
| Azure | azure.ts (22 KB) | Implemented — Compute, Storage, Consumption |
| GCP | gcp.ts (21 KB) | Implemented — Compute, Storage, Billing |
| Mock | mock.ts (16 KB) | Demo data fallback — clearly labelled |

---

## 7. Background Jobs (Cron)

| Job | Schedule | File |
|-----|----------|------|
| syncAll (inventory + costs) | Every 30 min | sync/engine.ts |
| syncAllK8s | Every 30 min | sync/k8s.ts |
| Security scan | Every 59 min | sync/securityScan.ts |
| VM schedule processing | Every 1 min | sync/schedules.ts |

---

## 8. Authentication & Security Controls

| Control | Status |
|---------|--------|
| JWT sessions (NextAuth) | ✅ Complete |
| Credentials login | ✅ Complete |
| Google OAuth (optional) | ✅ Complete (gated by env vars) |
| TOTP 2FA | ✅ Complete (otplib) |
| bcrypt password hashing | ✅ Complete |
| Account lockout (5 attempts) | ✅ Complete |
| Rate limiting (login) | ✅ Complete |
| RBAC (owner/admin/member/viewer) | ✅ Complete |
| Tenant isolation (organizationId scoping) | ✅ Complete |
| requireSession() helper | ✅ Complete |
| tenantScope() helper | ✅ Complete |
| requireWriteAccess() | ✅ Complete |
| Credential encryption (AES-256-GCM) | ✅ Complete |
| Audit logging | ✅ Complete |
| CSRF origin check | ✅ Complete |
| Body size limits | ✅ Complete |
| Secure cookies | ✅ Complete |
| CSP / security headers | ⚠️ Partial |
| Input validation (Zod) | ⚠️ Partial — not all routes use Zod |

---

## 9. Theme System

| Feature | Status |
|---------|--------|
| CSS design tokens (light) | ✅ Complete |
| CSS design tokens (dark) | ✅ Complete |
| ThemeProvider (next-themes) | ✅ Complete |
| ThemeToggle component | ✅ Complete |
| ThemeToggle in Topbar | ✅ Added |
| darkMode: ["class"] in Tailwind | ✅ Configured |

---

## 10. Test Coverage

24 test files in `src/lib/__tests__/` covering:
AWS/Azure/GCP adapters, crypto, IaC drift, AI client/context/rate-limit, security rules, session helpers, sync engine, 2FA, HTTP helpers, optimization engine, resource filtering, VM schedules, mock provider.

---

## 11. Known TypeScript Errors (Pre-existing)

| File | Lines | Issue |
|------|-------|-------|
| `audit-log/page.tsx` | 161-167 | `never` type inference |
| `billing/page.tsx` | 213, 244, 390 | `never` type inference |
| `iac-drift/page.tsx` | 234-258 | `never` type inference |
| `k8s/DeploymentTable.tsx` | 95 | Wrong argument type |
| `k8s/provider.ts` | 167 | Unknown K8s API property |

---

## 12. Missing vs Plan Requirements

| Plan Requirement | Status |
|-----------------|--------|
| Multi-org switching UI | ❌ Missing |
| Feature entitlement enforcement | ❌ Missing — UI only |
| Budget tracking + alerts | ⚠️ Partial |
| Approval-based remediation workflow | ⚠️ Partial — model exists, UI incomplete |
| Executive report PDF | ❌ Missing |
| Scheduled email reports | ❌ Missing |
| Shareable read-only report links | ❌ Missing |
| Tenant isolation tests | ⚠️ Partial — session.test.ts exists |
| Zod validation on all API routes | ⚠️ Partial |
| Governance/policy engine | ❌ Missing |
