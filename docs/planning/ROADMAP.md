# Panoptes — Roadmap & Task Tracker

> **Last updated:** 2026-12-07 (provider + security-slice reconciliation after the 2026-11-11 deep audit)
> **Status legend:** `[x]` Done · `[~]` Partial / Needs work · `[ ]` Not started

---

## ✅ PHASE 1 — Core Platform (DONE)

- [x] Auth — Login / Register / NextAuth session / Google OAuth
- [x] 2FA — TOTP enroll / verify / disable / replay protection (atomic lastTotpStep)
- [x] Login lockout + rate limiting (per email+IP)
- [x] Password reset (hashed token, 1hr expiry, single-use)
- [x] Cloud Account connect — AWS, GCP, Azure, DigitalOcean, Hetzner, Linode (AES-256-GCM vault)
- [x] Resource Inventory — VMs, Storage (sorted, filtered, paginated, CSV export)
- [x] VM Start / Stop / Restart — real provider SDK calls + 2FA gate
- [x] VM Auto-stop schedules — cron-based per-resource scheduler
- [x] FinOps Optimization Engine — idle VMs, right-sizing, tag compliance (estimates only)
- [x] Optimization Excel Export — VIP style XML spreadsheet
- [x] IaC Drift Detection — Terraform .tfstate upload + diff engine
- [x] Security Scanning — public buckets, SSH/RDP/MySQL/SQL Server world-open ports, IAM no-MFA, unencrypted EBS, storage logging/versioning, insecure transport, CIS reference mapping
- [x] Security event log — login failures, lockouts, CSP violations, key/session events (web UI + API)
- [x] Secrets scan on Terraform state upload
- [x] Scoped API keys — security:read / resources:read / billing:read (plaintext shown once)
- [x] Org IP allowlist — owner-managed, lockout-risk guard
- [x] Passkeys — WebAuthn enrollment + sign-in (TOTP still available)
- [x] Promo signup links — owner-restricted creation, trial-days/no-AI/max-uses/expiry options
- [x] Kubernetes Observability — pods, nodes, namespaces, deployments, events, pod logs, pod restart, pod delete, deployment scale
- [x] Kubernetes rollout history + rollback (API + engine — no full web UI yet)
- [x] Billing API — cost summary, 6-month trend, by-service, run-rate forecast, CSV/XLSX export
- [x] Anomaly Detection — rule-based monthly baseline (not ML)
- [x] Alerts — budget threshold rules, CRUD, triggered state
- [x] Audit Log — every mutation logged, searchable, filterable, plan-based retention
- [x] Team Invitations — token, role assignment, manual link recovery
- [x] AI Copilot — Groq LLM, org-scoped context, rate limited, prompt-injection tested
- [x] Approval workflow — independent owner/admin approval, state machine, 2FA gate, atomic execution claim
- [x] Webhooks — HMAC signed, retry with exponential backoff, dead-letter, delivery history, SSRF protection
- [x] Slack notifications — webhook-based integration
- [x] Email notifications — SMTP, HTML templates, invitation/welcome/alert/reset emails
- [x] Executive report — spreadsheet export; PDF + scheduled delivery + share links in API/CLI
- [x] Stripe billing — checkout, portal, webhook, 14-day Pro trial, plan enforcement on every route
- [x] Background sync workers — node-cron, per-provider, security scan, VM schedules, trial lifecycle
- [x] Health endpoint `/api/health` — DB ping, memory, env checks, active incidents
- [x] Multi-tenant organization scoping — every query includes organizationId
- [x] Role system — owner / admin / member / viewer with write/read enforcement
- [x] Session tracking — sign-out-everywhere, sessionVersion invalidation
- [x] Landing page, Docs page, Onboarding wizard, custom 404/500, sitemap, robots.txt
- [x] Docker + docker-compose, structured logging, audit-log redaction, key-rotation script

---

## 🔴 CRITICAL BUGS — Must Fix Before Any Customer Traffic

> These are confirmed broken behaviors found in the 2026-11-11 deep audit.
> Some fixes are already applied (marked ✓). The rest need immediate attention.

- [x] ✓ **IaC drift export: cross-tenant data disclosure** — `DriftFinding.find({})` had no organizationId filter. Fixed 2026-11-11.
- [x] ✓ **Account deletion model fields missing** — `deletionScheduledAt` / `deletionReason` added to User and Organization schemas. Fixed 2026-11-11.
- [ ] **Account deletion: no purge worker** — DELETE endpoint schedules deletion but no background job actually purges data after 30 days. Privacy compliance gap.
- [ ] **Account deletion: no cascade** — Organization deletion must cascade to CloudAccounts, Resources, CostRecords, Alerts, etc.
- [ ] **`approvedBy` set on rejections** — PATCH `/api/action-requests/[id]` sets `approvedBy: session.userId` even when `newStatus === "rejected"`. Semantically wrong, audit log misleading.
- [x] **CSP enforcement** — single nonce-based policy in `middleware.ts`, enforced by default (`CSP_ENFORCE=false` = report-only). Fixed 2026-11-11, browser-verified.

---

## 🟠 HIGH — Broken Production Behavior

- [ ] **Rate limiter not safe across replicas** — in-memory Map; multiple containers = independent buckets. Login/2FA brute-force bypass possible. Replace with Redis-backed limiter.
- [ ] **Cron runs on every web replica** — trial reminders send twice, cloud syncs double, VM schedules execute twice on scale-out. Add distributed locking or move to external scheduler.
- [ ] **Health endpoint leaks operational details publicly** — returns memory, DB latency, incident titles, env var check results with no auth. Split into public liveness + authenticated readiness.
- [ ] **`canExecute()` allows regular `member` role on high-risk actions** — vm_resize, bucket_block_public, sg_revoke_rule should require owner/admin only.
- [ ] **Role changes don't invalidate JWT** — user demoted to viewer retains old role in JWT until expiry (~30 days). Must bump `sessionVersion` on role change.
- [ ] **Invitation acceptance doesn't re-check member cap** — Free plan (1 member limit) can accept unlimited invitations without enforcement at acceptance time.

---

## 🟡 MEDIUM — Incomplete Features

- [ ] **GCP billing shows $0 without warning** — when BigQuery export is not configured, provider returns `[]`. Dashboard shows $0 silently instead of "unavailable".
- [ ] **No minimum observation window for idle recommendations** — a VM created 10 minutes ago can be flagged "idle". Add minimum age threshold.
- [ ] **GDPR export incomplete** — audit log capped at 500 records; missing action requests, AI history, VM schedules, alert rules, delivery history created by user.
- [ ] **Optimization: stop + resize recommendations can overlap for same VM** — deduplicate mutually exclusive recommendations.
- [ ] **`ignoreDuringBuilds: true` in next.config.mjs** — `next build` silently skips ESLint. Remove or keep lint as explicit blocking step.
- [ ] **Dependency vulnerabilities non-blocking in CI** — `continue-on-error: true` on audit job. Make critical/high severity failures blocking.
- [ ] **Instrumentation has no error boundary** — if `registerCronJobs()` throws, server startup fails entirely. Wrap in try/catch.
- [ ] **Other export routes need org-scoping audit** — `/api/billing/export`, `/api/audit-logs/export`, `/api/billing/forecast` should be verified against tenantIsolation tests.

---

## 🔵 PHASE 2 — Features With Partial Implementation (Need Completion)

### Reports (API/CLI done, Web UI incomplete)
- [~] PDF executive report — library wired, needs web button on existing report page
- [~] Scheduled report delivery — worker coded, no full web scheduling screen
- [~] Report share links — API done, returns JSON (not a branded public webpage)
- [ ] Audit log CSV export — button missing on audit log page

### Organization & Team Management
- [~] Org cascade deletion — API exists, cascade completeness unverified, no purge worker
- [~] Ownership transfer — API exists, no web UI
- [~] Session list / revoke — API exists, no web UI
- [ ] Multi-org switching UI — users belong to exactly one org; no switching UI
- [ ] Organization deletion cancellation during grace period

### Approval Workflow (Engine solid, some gaps)
- [~] vm_resize provider execution — wired for AWS only
- [~] bucket_block_public — wired for AWS only
- [~] sg_revoke_rule — wired for AWS only
- [ ] Azure + GCP remediation actions
- [ ] Recommendation → approval request creation from every recommendation card

### Kubernetes
- [ ] Browser-based pod terminal (xterm.js / WebSocket)
- [ ] Full deployment management UI (rollout controls in main web page)
- [ ] Historical CPU/memory charts
- [ ] Rollout history web UI
- [ ] Bulk pod operations
- [ ] Resource quotas, limit ranges, network policy visibility

---

## 🟠 PHASE 3 — Not Started (Future)

### Enterprise Identity
- [ ] SAML SSO (samlify or passport-saml)
- [ ] SCIM provisioning
- [ ] Enterprise IdP setup wizard (Okta, Azure AD)
- [x] API keys and Bearer token auth — scoped keys done (Slice D); full Bearer subset on all routes still pending
- [x] WebAuthn / security keys — passkeys enrollment + sign-in done (Slice F)

### Advanced RBAC
- [ ] Custom roles with fine-grained permissions
- [x] IP allowlist — owner-managed CIDR allowlist with lockout-risk guard (Slice E)
- [ ] BillingViewer / SecurityViewer dedicated roles

### Cost Intelligence
- [ ] Cost allocation by tags/teams (showback/chargeback)
- [ ] Reserved Instance / Savings Plan coverage analysis
- [ ] ML-based 30/90-day cost forecasting (currently linear run-rate only)
- [ ] Budget cooldowns, snooze, maintenance windows
- [ ] Multi-currency normalization

### Compliance & Security
- [~] CIS Benchmark mapping — informational reference IDs on findings (Slice A); formal audit-grade mapping not done
- [ ] SOC 2 control mapping
- [ ] ISO 27001 control mapping
- [ ] Compliance evidence collection
- [x] IAM / MFA / root access key scanning — no_mfa finding for AWS root + console users (Slice A)
- [~] Disk and database encryption posture — unencrypted EBS (AWS) only
- [ ] Policy engine and policy exceptions

### Integrations
- [ ] Microsoft Teams
- [ ] Jira
- [ ] Linear
- [ ] Per-channel notification preferences
- [ ] Notification acknowledgement / cooldown / maintenance windows

### Inventory Gaps
- [ ] Managed databases as first-class resource type
- [ ] Disks / volumes inventory
- [ ] Load balancers inventory
- [ ] Public IPs as separate resource type
- [ ] Owner/team/environment filter
- [ ] Full tag-management workflow

### Commercial
- [ ] Annual billing
- [ ] Seat-based pricing
- [ ] Tax / VAT handling
- [ ] Self-serve Enterprise (currently sales-led)

---

## 📋 Required Before Any Production Launch

| Checklist Item | Status |
|---|---|
| `npm run typecheck` passes | ✅ Passes |
| `npm run lint` passes | ✅ Passes |
| `npm test` passes (1597 tests, 107 files) | ✅ Passes |
| `npm run build` completes without error | ⚠️ Needs verification |
| `npm audit --audit-level=high` has 0 high/critical | ❌ 1 critical, 13 high |
| IaC drift export org-scoping fix applied | ✅ Fixed 2026-11-11 |
| Account deletion model fields added | ✅ Fixed 2026-11-11 |
| Account deletion purge worker implemented | ❌ Not done |
| CSP enforced in production (default) | ✅ Done 2026-11-11 |
| One full Stripe test-mode checkout completed | ❌ Not verified |
| Real AWS/Azure/GCP/DigitalOcean/Hetzner/Linode acceptance test | ❌ Not verified |
| Real Kubernetes cluster connection test | ❌ Not verified |
| Real SMTP email delivery test | ❌ Not verified |
| Backup and restore drill | ❌ Not done |

---

## 📊 Honest Status Summary (2026-11-11)

| Area | Actual Status |
|---|---|
| Cloud Inventory (VM/Storage) | ✅ Working, partial coverage |
| Cost Analysis | ✅ Working (GCP may show $0 silently) |
| Security Scanning | ✅ Working, narrow rule set by design |
| IaC Drift Detection | ✅ Working (tenant fix applied) |
| Kubernetes (read) | ✅ Working |
| Kubernetes (write / rollout) | ⚠️ API done, web UI incomplete |
| AI Copilot | ✅ Working (requires GROQ_API_KEY) |
| Alerts & Anomalies | ✅ Working |
| Audit Log | ✅ Working |
| Approval Workflow | ⚠️ Working for VM ops; has race + role bugs |
| Team & RBAC | ⚠️ Working, but role change doesn't invalidate JWT |
| VM Schedules | ✅ Working (unsafe with multi-replica cron) |
| Webhooks / Slack | ✅ Working |
| Email Notifications | ✅ Working (requires SMTP config) |
| Executive Reports | ⚠️ Spreadsheet done; PDF/scheduled web UI missing |
| Stripe Billing | ⚠️ Code done; needs test-mode verification |
| Account Deletion | 🔴 Fields now in schema; purge worker missing |
| Rate Limiting | 🔴 Single-process only; unsafe with replicas |
| Cron Jobs | 🔴 Duplicate execution with multiple replicas |
| CSP / Security Headers | ✅ Enforced by default (nonce-based; report-only via `CSP_ENFORCE=false`) |
| SAML SSO | ❌ Not built |
| SCIM | ❌ Not built |
| API Keys | ✅ Scoped keys done (security:read / resources:read / billing:read); full Bearer subset on all routes pending |
| Compliance Mapping | ⚠️ CIS reference IDs on findings (informational only) |
| ML Cost Forecasting | ❌ Linear only |
| Pod Terminal | ❌ Not built |
| Multi-org Switching | ❌ Not built |

---

*This roadmap reflects actual code behavior as verified by deep source audit on 2026-11-11.
It supersedes all previous "100%" completion claims in older roadmap versions.*
