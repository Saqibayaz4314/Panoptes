# Panoptes — Enterprise Roadmap & Task Tracker

> **How to use:** Har session mein jo implement karo, usse `[x]` mark karo.
> Status: `[ ]` Todo · `[/]` In Progress · `[x]` Done

---

## ✅ PHASE 1 — Core Platform (COMPLETED)

- [x] Auth — Login / Register / NextAuth session
- [x] 2FA — TOTP enroll / verify / disable (otplib)
- [x] Cloud Account connect — AWS, GCP, Azure (AES-256 vault)
- [x] Resource Inventory — VMs, Storage (sorted, filtered, paginated)
- [x] VM Start / Stop / Restart — real provider SDK calls + 2FA gate
- [x] VM Auto-stop schedules — cron-based per-resource scheduler
- [x] FinOps Optimization Engine — idle VMs, orphaned volumes, right-sizing
- [x] Optimization Excel Export — VIP style .xml + .xlsx
- [x] IaC Drift Detection — Terraform .tfstate upload + diff engine
- [x] Security Scanning — CSPM, 12+ rules, A-F grade
- [x] Kubernetes Observability — EKS/GKE/AKS pods, nodes, logs, restart
- [x] Billing API — cost summary, trend, by-service, CSV export
- [x] Alerts — budget threshold rules, CRUD, triggered state
- [x] Anomaly Detection — auto cost spike detection after every sync
- [x] Audit Log — every mutation logged, searchable + filterable
- [x] Team Invitations — token generated, role assignment
- [x] AI Copilot — Groq LLM, org-scoped context, streaming
- [x] Search API — cross-resource full-text
- [x] Background sync workers — node-cron, per-provider
- [x] Performance — orgCache (30s TTL), MongoDB pool, Cache-Control headers
- [x] Landing Page — professional SaaS design
- [x] Docs Page — product user guide
- [x] Seed script — demo data with 3 mock cloud accounts

---

## 🔴 NOW — Fix Partial Features to 100% (NO PAYMENT)

> Yeh saari cheezein exist karti hain lekin gap hai. Pehle inhe complete karo.

### Chunk A — Forgot Password + Reset Password
> ~2-3 ghante | Critical — bina is ke real users stuck ho jaate hain

- [x] `User` model mein `resetToken` + `resetTokenExpiry` fields
- [x] `/api/auth/forgot-password` route — token generate + email bhejo
- [x] `/api/auth/reset-password` route — token verify + password update
- [x] `src/app/(auth)/forgot-password/page.tsx` — UI page
- [x] `src/app/(auth)/reset-password/page.tsx` — reset link landing
- [x] Login page par "Forgot password?" link add karo

### Chunk B — Email HTML Templates
> ~2-3 ghante | Required for real user experience

- [x] `src/lib/notify/emailTemplates.ts` — HTML template builder (responsive)
- [x] Invitation email template — join link + org name + role
- [x] Welcome email template — sent on successful registration
- [x] Password reset email template — secure link with expiry notice
- [x] Alert triggered email template — threshold, provider, amount
- [x] Invitation API mein actual email delivery wire karo
- [x] Register route mein welcome email wire karo

### Chunk C — Quick Polish Wins
> ~1-2 ghante | Easy but big visual impact

- [x] `src/app/not-found.tsx` — custom branded 404 page
- [x] `src/app/error.tsx` — custom branded 500/error page
- [x] `public/favicon.ico` + `public/favicon.svg` — Panoptes icon
- [x] `public/robots.txt` — public pages allow, `/api` disallow
- [x] `src/app/sitemap.ts` — auto-generated sitemap for SEO
- [x] OpenGraph meta tags — landing, docs pages mein

### Chunk D — Settings Page Completions
> ~1-2 ghante | UX gap

- [x] Settings → Plan section — hardcoded "Growth" hata ke `org.plan` se real plan dikhao
- [x] Settings → Usage meters — cloud accounts count vs plan limit
- [x] Invitation flow — email fail hone par manual link copy option add karo

### Chunk E — Onboarding & Empty State Polish
> ~1-2 ghante | First-run UX

- [x] Dashboard — naye accounts ke liye first-time hints / empty chart states.
- [x] Onboarding wizard — "Syncing in background" toast jab user wizard finish kare.
- [x] VMs / Storage / K8s pages — agar resources 0 hain to "Connect account" ka bada CTA dikhao.

---

## 🟡 NEXT — Integrations & Exports (PHASE 3)

### Chunk F — Security/Drift Excel Export
> ~2-3 ghante | Data extraction

- [x] Security issues ke liye Excel export API route.
- [x] Drift issues ke liye Excel export API route.
- [x] Dono tables par "Export" button lagao jo Excel file download kare.
- [ ] Audit log export — CSV download button on audit log page

### Chunk G — Webhook System
> ~4-5 ghante

- [x] `Webhook` Mongoose model — url, events[], secret, active.
- [x] UI for managing webhooks (Settings > Webhooks).
- [x] Background job jo audit events listen kare aur webhooks par POST request bheje.
- [x] Ping/Test webhook functionality (Test button in UI).
- [ ] Retry with exponential backoff (3 attempts)
- [ ] Triggers: anomaly detected, drift finding, security critical, sync complete
- [ ] Webhooks UI page — list, add endpoint, test, delete

### Chunk H — Slack notifications
> ~2 ghante

- [x] `SlackIntegration` Mongoose model — workspace, token, channelId.
- [x] Slack Webhook setup instructions in UI.
- [x] `src/lib/slack.ts` — chat.postMessage wrapper (or webhook push).
- [x] Send alert to Slack when `severity === "critical"` security issue is found.

### Chunk I — Health Check & Status Page
> ~1 ghanta

- [x] `/api/health` route — DB latency, Redis (if any), CPU load.
- [x] UI page (`/status` ya `/health`) public-facing dashboard.
- [x] Incident banner support (schema + UI).

---

## 🟠 THEN — Stripe Payments (DEFER)

> Baad mein — pehle product 100% polish ho jaye

- [ ] `npm install stripe @stripe/stripe-js`
- [ ] `src/lib/stripe.ts` — Stripe SDK wrapper
- [ ] Stripe mein 3 products (Starter/Pro/Enterprise)
- [ ] `/api/billing/checkout` — Checkout session
- [ ] `/api/billing/portal` — Customer Portal
- [ ] `/api/billing/webhook` — subscription events
- [ ] Organization model — `stripeCustomerId`, `planStatus`
- [ ] Plan enforcement middleware
- [ ] `/pricing` — standalone pricing page
- [ ] Settings → Billing — plan info, invoices, upgrade button

---

## 🟠 ENTERPRISE — Phase 4

### SSO & API Keys
- [ ] SAML 2.0 (samlify) + `/api/auth/saml/*` routes
- [ ] Okta / Azure AD setup wizard
- [ ] `/api/api-keys` CRUD — create, list, revoke
- [ ] API key Bearer token auth middleware

### Advanced RBAC
- [ ] Custom roles with fine-grained permissions
- [ ] IP allowlist — restrict to specific CIDR ranges
- [ ] Session management — list active sessions, force logout

### Compliance
- [ ] CIS / SOC 2 / ISO 27001 control mapping
- [ ] Compliance report page (pass/fail per framework with evidence)
- [ ] Data retention policy + GDPR right-to-erasure

### Self-Host
- [ ] Dockerfile + docker-compose.yml
- [ ] Complete `.env.example` documentation
- [ ] Public `/status` page

---

## 🟢 FUTURE — Phase 5

- [ ] Budget forecasting (ML-based 30/90 day prediction)
- [ ] Cost allocation by tags/teams (showback/chargeback)
- [ ] Reserved instance coverage analysis
- [ ] GitHub App — PR cost/drift impact comments
- [ ] Mobile responsive dashboard
- [ ] Dark/light mode toggle
- [ ] Cmd+K global search shortcut
- [ ] Dashboard widget customization (drag-and-drop)

---

## 🔑 ENV VARS NEEDED (before production)

```env
# Database
MONGODB_URI=

# Auth
NEXTAUTH_SECRET=
NEXTAUTH_URL=

# AI Copilot
GROQ_API_KEY=

# Email (Chunk B — required for forgot password + invitations)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=                         # "Panoptes <noreply@panoptes.software>"

# Stripe (defer — implement baad mein)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=

# Sync intervals
SYNC_INTERVAL_MINUTES=30
SECURITY_SCAN_INTERVAL_MINUTES=60

# Encryption
CREDENTIAL_ENCRYPTION_KEY=         # 64-char hex (already in .env.local)
```

---

## 📊 Current Actual Status

| Area | Status | Next Action |
|---|---|---|
| Cloud Inventory (VM/Storage) | ✅ 100% | — |
| Billing & Cost | ✅ 100% | — |
| Security Scanning | ✅ 100% | — |
| IaC Drift Detection | ✅ 100% | — |
| Kubernetes | ✅ 100% | — |
| AI Copilot | ✅ 100% | — |
| Alerts & Anomalies | ✅ 100% | — |
| Audit Log | ✅ 100% | — |
| Team & RBAC | ✅ 100% | — |
| VM Schedules | ✅ 100% | — |
| Performance (cache + indexes) | ✅ 100% | — |
| **Forgot Password** | ✅ 100% | — |
| **HTML Email templates** | ✅ 100% | — |
| **Custom 404/500 pages** | ✅ 100% | — |
| **Favicon + robots.txt + sitemap** | ✅ 100% | — |
| **Settings plan info** | ✅ 100% | — |
| **Onboarding empty state** | ✅ 100% | — |
| Security/Drift Excel export | ✅ 100% | — |
| Webhooks | ✅ 100% | — |
| Slack notifications | ✅ 100% | — |
| Health check / status | ✅ 100% | — |
| Stripe payments | ❌ Missing | Deferred |
| SSO/SAML | ❌ Missing | Enterprise |

---

*Last updated: 2026-09-11*
