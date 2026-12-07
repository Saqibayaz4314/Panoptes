# Panoptes — Missing and Incomplete Features

**Last audit:** 2026-11-11 (Deep source code audit by senior developer)
**Previous audit:** 2026-09-28

> This document lists features that are missing, partially implemented, broken, or not production-safe. It is based on actual source code review, not documentation claims.

## Status Legend
- ✅ **Done** — Code complete, tested, working
- ⚠️ **Partial** — Some code exists but incomplete workflow
- 🔴 **Broken** — Code exists but confirmed not working correctly
- ❌ **Missing** — No complete implementation
- 🔒 **Config-dependent** — Requires external credentials/services

---

## 1. Security & Authentication

### Done
- ✅ Credentials login (bcrypt, lockout, rate limiting)
- ✅ Google OAuth
- ✅ Password reset (hashed, single-use, 1hr expiry)
- ✅ TOTP 2FA with atomic replay protection
- ✅ Session tracking + "sign out everywhere"
- ✅ Cross-origin guard on all mutating routes
- ✅ AES-256-GCM credential encryption + key rotation

### Broken
- 🔴 **CSP never enforced** — `CSP_ENFORCE=false` by default everywhere. Report-only only.
- 🔴 **`unsafe-eval` in next.config.mjs** — `script-src 'unsafe-inline' 'unsafe-eval'` nullifies any XSS protection
- 🔴 **Two conflicting CSP policies** — `middleware.ts` and `next.config.mjs` have different rules for different routes
- 🔴 **Role changes don't invalidate JWT** — Demoted user retains old role for up to 30 days

### Missing
- ❌ SAML SSO
- ❌ SCIM provisioning
- ❌ API keys / Bearer token authentication
- ❌ WebAuthn / security keys
- ❌ IP allowlist
- ❌ Fine-grained custom RBAC
- ❌ Device / session management UI (API exists, no web UI)
- ❌ Security header + CSP production verification

---

## 2. Organization & Team Management

### Done
- ✅ Organization creation + tenant scoping
- ✅ Role system (owner/admin/member/viewer)
- ✅ Member invitations + email delivery
- ✅ Manual link recovery when email fails

### Partial
- ⚠️ **Invitation member cap** — Pending invitations not counted against plan limit; acceptance doesn't re-check cap
- ⚠️ **Ownership transfer** — API + CLI done; no web UI
- ⚠️ **Organization cascade deletion** — API route exists; purge worker missing; completeness unverified

### Missing
- ❌ Multi-organization switching UI
- ❌ Organization deletion cancellation (during grace period)
- ❌ Fine-grained custom roles
- ❌ BillingViewer / SecurityViewer dedicated roles
- ❌ IP allowlist

---

## 3. Cloud Resource Inventory

### Done
- ✅ AWS EC2, S3; Azure VMs, Storage; GCP Compute Engine, Cloud Storage
- ✅ Partial scan protection (failed regions don't delete valid resources)
- ✅ Filters, search, pagination, CSV export, freshness labels

### Missing
- ❌ Managed databases as inventory type
- ❌ Disks / volumes as inventory type
- ❌ Load balancers as inventory type
- ❌ Owner/team/environment filter
- ❌ Full tag management workflow
- ❌ Resource detail drawer (complete)
- ❌ Live per-resource refresh for all types

---

## 4. Billing & Cost Intelligence

### Done
- ✅ AWS Cost Explorer, Azure Consumption API, GCP BigQuery billing export
- ✅ 6-month history, service breakdown, run-rate forecast
- ✅ CSV/XLSX export, budget alerts

### Broken / Partial
- 🔴 **GCP billing shows $0 silently** — When BigQuery export not configured, provider returns `[]`. Dashboard shows $0, not "unavailable".

### Missing
- ❌ Cost allocation by team / project / environment / tags
- ❌ Reserved Instance / Savings Plan coverage analysis
- ❌ ML-based 30/90-day forecasting (currently linear run-rate)
- ❌ Budget cooldowns, snooze, maintenance windows
- ❌ Multi-currency normalization

---

## 5. FinOps Optimization

### Done
- ✅ Idle VM detection, right-sizing, tag compliance (estimates)
- ✅ Snooze, accept-risk, dismiss/implemented tracking

### Broken / Partial
- 🔴 **No minimum observation window** — Freshly created VMs can be flagged as idle immediately
- ⚠️ **Stop + resize overlap** — Same VM can appear in both idle (stop) and right-size recommendations
- ⚠️ **No utilization data** — Estimates based on status + instance type only; no actual CPU/memory metrics

### Missing
- ❌ Approval request creation from every recommendation card
- ❌ Realized savings tracking
- ❌ Implementation lifecycle tracking

---

## 6. Security Posture

### Done
- ✅ Public bucket detection (AWS S3, Azure Blob, GCP Storage)
- ✅ World-open SSH/RDP/MySQL/SQL Server port detection (AWS security groups)

### Missing
- ❌ IAM no-MFA scanning
- ❌ Root access key detection
- ❌ Disk / database encryption posture
- ❌ Full CSPM coverage
- ❌ Policy engine + exceptions
- ❌ CIS / SOC 2 / ISO 27001 mapping
- ❌ Compliance evidence collection
- ❌ Terraform fix generation from findings (UI placeholder only)

---

## 7. Approval-Based Remediation

### Done
- ✅ State machine with atomic execution claim
- ✅ Independent owner/admin approval (no self-approval)
- ✅ 2FA gate, audit logging
- ✅ VM start/stop/restart: AWS + Azure + GCP + DigitalOcean + Hetzner + Linode
- ✅ VM resize, bucket block public, SG rule revoke: AWS (with before/after evidence)
- ✅ K8s rollback + restart deployment wired
- ✅ Dry-run preview

### Broken
- 🔴 **`approvedBy` set on rejections** — PATCH route writes `approvedBy: session.userId` even when rejecting
- ⚠️ **`canExecute()` too permissive** — Regular `member` can execute high-risk actions; should be owner/admin only

### Missing
- ❌ Azure + GCP remediation (vm_resize, bucket block, SG revoke)
- ❌ Complete rollback / undo support
- ❌ Durable execution monitoring for interrupted operations

---

## 8. Kubernetes

### Done
- ✅ Cluster connection (live + mock)
- ✅ Nodes, pods, namespaces, deployments, events
- ✅ Pod logs, restart, delete (all with 2FA + approval)
- ✅ Deployment scale (0-20)
- ✅ Rollout history + rollback (API/CLI)
- ✅ Metrics (when Metrics Server available)

### Missing
- ❌ Browser-based pod terminal (xterm.js / WebSocket)
- ❌ Kubernetes rollout controls in web UI (API/CLI done only)
- ❌ Historical CPU/memory charts
- ❌ Bulk pod operations
- ❌ Resource quota / limit range views
- ❌ Network policy visibility
- ❌ Ingress / service inventory

---

## 9. Reports & Executive Visibility

### Done
- ✅ Executive report spreadsheet (web button)
- ✅ Optimization XLSX export
- ✅ Billing export CSV/XLSX
- ✅ Security findings export
- ✅ Drift export (org-scoping fixed 2026-11-11)

### Partial (API/CLI done, no web UI)
- ⚠️ PDF executive report — no web button
- ⚠️ Scheduled email reports — no web scheduling screen
- ⚠️ Shareable report links — returns JSON, not branded page
- ⚠️ Audit log CSV export — no web button

---

## 10. AI Copilot

### Done
- ✅ Org-scoped context, rate limiting, injection protection
- ✅ Spend + resource + security questions

### Missing / Partial
- 🔒 Requires `GROQ_API_KEY`
- ⚠️ Structured tool calls partial
- ❌ Provider/model fallback strategy
- ❌ Per-org AI usage analytics
- ❌ Direct action execution (intentionally not built — safety decision)

---

## 11. Alerts & Notifications

### Done
- ✅ Email, Slack, HMAC-signed webhooks
- ✅ Retry with exponential backoff + lease (multi-replica safe for delivery worker)
- ✅ Dead-letter, delivery history, auto-disable, SSRF protection

### Missing
- ❌ Cooldown periods
- ❌ Maintenance windows
- ❌ Microsoft Teams, Jira, Linear integrations
- ❌ Per-channel notification preferences
- ❌ Notification acknowledgement workflow

---

## 12. GDPR & Account Deletion

### Fixed (2026-11-11)
- ✅ `deletionScheduledAt` / `deletionReason` added to User and Organization schemas

### Broken
- 🔴 **Account deletion purge worker missing** — DELETE endpoint schedules deletion but no background job ever executes it
- 🔴 **Account deletion cascade missing** — Organization deletion doesn't cascade to CloudAccounts, Resources, etc.
- ⚠️ **GDPR export incomplete** — Audit log capped at 500; missing action requests, AI history, VM schedules, delivery history, alert rules

---

## 13. Platform Operations

### Done
- ✅ Docker, docker-compose, structured logging, MongoDB indexes
- ✅ Health endpoint, public status page, CI pipeline

### Broken
- 🔴 **In-memory rate limiter** — Not safe across replicas (requires Redis)
- 🔴 **Cron runs on every replica** — No distributed locking; duplicate job execution
- 🔴 **Health endpoint leaks info publicly** — Memory, DB latency, incident titles exposed without auth
- 🔴 **Dependency vulnerabilities non-blocking** — 1 critical, 13 high vulns; CI `continue-on-error: true`
- 🔴 **`ignoreDuringBuilds: true`** — ESLint silently skipped during `next build`

---

## Priority Fix Order

### Phase 1 — Stop Data Leaks & False Guarantees
1. ✅ Fix IaC drift export org scoping (done 2026-11-11)
2. ✅ Add deletion fields to User + Organization schemas (done 2026-11-11)
3. Implement account deletion purge worker with cascade
4. Fix `approvedBy` written on rejections
5. Set `CSP_ENFORCE=true` in production docker-compose
6. Remove `'unsafe-eval'` from `next.config.mjs` CSP

### Phase 2 — Fix Multi-Instance Operations
7. Replace in-memory rate limiter with Redis
8. Add distributed locking to cron jobs (or move to external scheduler)
9. Split health endpoint (public liveness only)
10. Restrict `canExecute()` to owner/admin for high-risk actions
11. Bump `sessionVersion` on role change
12. Re-check member cap on invitation acceptance

### Phase 3 — Upgrade & Harden
13. Upgrade vulnerable dependencies (make audit blocking in CI)
14. Remove `ignoreDuringBuilds: true`
15. Wrap cron registration in try/catch
16. Audit all export routes for org scoping
17. Add GCP billing unavailability indicator

### Phase 4 — Complete Partial Features
18. Add web buttons for PDF report, scheduled reports
19. Complete Kubernetes rollout web UI
20. Add minimum observation window to idle detector
21. Deduplicate overlapping optimization recommendations
22. Complete GDPR data export (all collections)

---

*For complete architecture details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)*
*For current feature matrix: [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md)*
