# Panoptes — Implementation Status

**Updated:** 2026-12-06 (Security slices A–F added)
**Supersedes:** 2026-11-11 version

> This document records what is verifiably present in source code vs what is missing, broken, or incomplete.
> No completion percentage is assigned. Source implementation ≠ production deployment or external integration success.

---

## ✅ Confirmed Working (Source + Tests)

### Authentication & Access Control
- Credentials login with bcrypt, lockout, rate limiting
- Google OAuth via NextAuth
- Password reset (hashed token, 1hr expiry, single-use, replay protection)
- TOTP 2FA with atomic replay protection (`lastTotpStep`)
- WebAuthn passkeys (`@simplewebauthn`): enrollment + management in Settings, second-step passkey login with single-use challenge/token, signature-counter anomaly events — live-browser acceptance pending
- Scoped API keys (read-only Bearer subset: findings, summary, resources, billing summary) with audit-logged revocation
- Org IP allowlist (owner-managed) enforced on every session resolve, with lockout-risk guard on changes
- Session tracking + "sign out everywhere" via `sessionVersion` bump
- Multi-tenant organization scoping on every DB query
- Role system: owner / admin / member / viewer
- Cross-origin guard on all mutating routes
- Audit log on all sensitive operations
- Credential encryption: AES-256-GCM, key rotation script

### Cloud Inventory
- AWS EC2 (multi-region, partial-scan protection via `sweepableResourceTypes`)
- AWS S3 (location, public access status; size not measured)
- Azure VMs + Storage
- GCP Compute Engine VMs + Cloud Storage
- DigitalOcean Droplets + Volumes
- Hetzner Servers + Volumes
- Linode Instances + Volumes
- Filters: provider, region, type, status, search, pagination, CSV export
- Freshness labels per resource
- Collection health tracking (partial scan ≠ deletion)

### Cost Intelligence
- AWS Cost Explorer integration (degrades gracefully when not enabled)
- Azure Consumption API (incomplete-month handling fixed)
- GCP BigQuery billing export integration (see note below)
- DigitalOcean invoice costs (USD), Linode invoice items — Hetzner has no billing API, so its costs are unavailable (reported via collection health)
- 6-month history, by-service breakdown, run-rate forecast (linear)
- Cost anomaly detection (rule-based, configurable threshold)
- Budget alert rules with email/Slack/webhook delivery

### Security Posture
- Public storage bucket detection (AWS S3, Azure Blob, GCP Storage)
- World-open port detection (SSH 22, RDP 3389, MySQL 3306, SQL Server 1433) via AWS security groups
- Deep CSPM checks: IAM no-MFA (AWS root + console users), unencrypted EBS volumes, storage logging/versioning off (AWS/GCP), insecure transport (Azure)
- CIS benchmark reference IDs shown on findings (informational mapping, not an audit)
- Finding acknowledge + resolve workflow
- Security findings export (org-scoped)
- Org security event log (`SecurityEvent`) with web UI + paginated API; wired to login failures, lockouts, CSP violations, key and session events
- CSP violation intake (`POST /api/security/csp-report`, rate limited) fed by the report-only policy
- Terraform-state secrets scan: flags embedded credentials/keys on upload

### IaC Drift
- Terraform v4 state file upload + diff engine
- Unmanaged / missing / attribute-mismatch detection
- Drift export XLSX — **org-scoping fix applied 2026-11-11** (was cross-tenant before)

### Approval Workflow
- State machine: pending → approved → executing → completed/failed
- Atomic execution claim via `findOneAndUpdate`
- Independent owner/admin approval (no self-approval)
- 2FA gate for high-risk and enabled users
- VM start/stop/restart: AWS + Azure + GCP + DigitalOcean + Hetzner + Linode wired
- VM resize, bucket block public, SG rule revoke: AWS wired with before/after evidence
- K8s rollback + restart deployment wired
- Dry-run preview endpoint
- Audit log on every transition
- Working Approvals web page

### Kubernetes
- Cluster connection (live kubeconfig + mock for demos)
- Nodes, pods, namespaces, deployments, events
- Pod logs, restart, delete (all with 2FA + approval gates)
- Deployment scale (0-20)
- Rollout history + rollback (API/CLI — no web UI yet)
- Metrics (when Kubernetes Metrics Server is installed)

### Notifications
- Email (SMTP, HTML templates)
- Slack (webhook-based)
- Outbound webhooks (HMAC signed, SSRF protected)
- Retry with exponential backoff + lease (multi-replica safe for delivery worker)
- Dead-letter + manual re-send
- Auto-disable on repeated failures
- Delivery history + inspection

### Billing & Plans
- Stripe checkout, customer portal, webhook handler
- 14-day Pro trial (automatic, no card, one per org)
- Trial reminder email (3 days) + expiry downgrade
- Plan enforcement: every paid route returns 402
- Plan limits: cloud accounts, members, resources, audit retention
- Coverage test that fails if any route loses its plan check

### Reports
- Executive report spreadsheet (web button)
- Executive PDF + scheduled delivery + share links (API/CLI only — no web buttons yet)
- Optimization XLSX export
- Billing export CSV/XLSX
- Security findings export
- Drift export (tenant fix applied)

### AI Copilot
- Org-scoped context (costs + resources + security)
- Rate limiting per org per day
- Query history + logging
- Prompt injection protection (test coverage)

### Platform
- Docker + docker-compose, `output: 'standalone'`
- Health endpoint (`/api/health`) — 200/206/503
- Structured NDJSON logging, sensitive field redaction
- MongoDB indexes + migration scripts
- Key rotation script
- In-process cron (single-process safe only)
- CI: lint + typecheck + 1429 tests + build

---

## 🔴 Critical — Confirmed Broken / Security Issues

| Issue | Status | Fixed? |
|-------|--------|--------|
| IaC drift export cross-tenant data disclosure | `DriftFinding.find({})` with no org filter | ✅ Fixed 2026-11-11 |
| Account deletion model fields missing | `deletionScheduledAt/deletionReason` not in User/Org schema; writes silently dropped by Mongoose | ✅ Fixed 2026-11-11 |
| Account deletion purge worker missing | DELETE endpoint returns success but no job ever executes the actual deletion | ❌ Not fixed |
| `approvedBy` set on rejections | PATCH route writes `approvedBy` even when `newStatus === "rejected"` | ❌ Not fixed |
| CSP never enforced | Single nonce-based policy in `middleware.ts`; static `next.config.mjs` CSP removed | ✅ Fixed 2026-11-11 (enforced by default) |
| `unsafe-eval` in `next.config.mjs` CSP | Static CSP headers removed; `'unsafe-eval'` present in dev builds only | ✅ Fixed 2026-11-11 |

---

## 🟠 High — Broken Production Behavior

| Issue | Notes |
|-------|-------|
| Rate limiter in-memory only | Multiple replicas = independent counters; login/2FA brute-force bypass possible |
| Cron runs on every web replica | Duplicate trial emails, double cloud syncs, duplicate VM schedules |
| Health endpoint leaks info publicly | Memory, DB latency, uptime, incident titles, env var state — no auth required |
| `canExecute()` allows `member` on high-risk actions | vm_resize, bucket_block_public, sg_revoke_rule should require owner/admin |
| Role change doesn't invalidate JWT | Demoted user retains old role for up to 30 days |
| Invitation acceptance doesn't re-check member cap | Free plan (1 member) can accept unlimited invitations |

---

## 🟡 Incomplete / Partial

| Feature | Current State | Gap |
|---------|--------------|-----|
| GCP billing | Returns `[]` silently when BigQuery not configured | Shows $0, not "unavailable" |
| Idle VM detection | No minimum observation window | New VMs flagged as idle |
| GDPR data export | 500-record audit cap; missing action requests, AI history, VM schedules, delivery history | Incomplete for real GDPR compliance |
| Organization cascade deletion | API route exists | Purge worker missing; completeness unverified |
| Account deletion cancellation | No endpoint to cancel during grace period | |
| PDF report | Library wired | No web button on executive report page |
| Scheduled reports web UI | Worker + API done | No web scheduling screen |
| Report share links | API done | Returns JSON, not a branded public page |
| Kubernetes rollout web UI | API/CLI done | No web controls on main K8s page |
| Ownership transfer web UI | API done | No web UI |
| Session list/revoke web UI | API done | No web UI |
| Multi-org switching | — | No switching UI; single org per user |
| Optimization deduplication | — | Stop + resize can overlap for same VM |
| Dependency vulnerabilities | 1 critical, 13 high (npm audit) | CI audit is non-blocking (`continue-on-error: true`) |

---

## ❌ Not Built (Planned Only)

- SAML SSO, SCIM provisioning, IdP setup wizard
- Custom RBAC + fine-grained permissions
- SOC 2 / ISO 27001 compliance mapping (CIS reference IDs on findings exist)
- Policy engine + policy exceptions
- ML-based cost forecasting (currently linear run-rate)
- Cost allocation by team/tag/environment (showback/chargeback)
- Reserved Instance / Savings Plan coverage analysis
- Budget cooldowns, snooze, maintenance windows
- Multi-currency normalization
- Microsoft Teams, Jira, Linear integrations
- Per-channel notification preferences
- Managed databases, disks/volumes, load balancers as inventory types
- Browser-based pod terminal
- Bulk pod operations
- Resource quota / limit range visibility
- Annual billing, seat-based pricing, tax/VAT
- Realized savings tracking

---

## Verification Still Required (Code Exists, Not Proven Live)

- One full Stripe checkout in test mode (card `4242 4242 4242 4242`) + renewal + cancel + failed-card paths
- Customer Portal activation in Stripe dashboard
- Email delivery with real SMTP (trial reminders, invitations, password reset)
- Real AWS read-only credentials (note: permission-denied in 16 regions observed in prior test)
- Real Azure, GCP, DigitalOcean, Hetzner and Linode account connections
- Real Kubernetes cluster (not mock)
- Background jobs in chosen hosting environment (cron does not run on sleep/serverless hosts)
- Backup and restore drill
- CSP header enforcement in production browser + live CSP violation intake
- Multi-tenant isolation against real database with two separate organizations
- Passkey enrollment + passkey-only sign-in in a real browser (secure context), plus TOTP regression
- Scoped API key acceptance against the Bearer subset with a real account
- IP allowlist live enforcement (member outside range blocked; owner change guard)
- Load and concurrency testing

---

*Full feature detail: [`docs/FEATURE_MATRIX.md`](FEATURE_MATRIX.md)*
*Architecture detail: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md)*
*Critical bugs and fix order: [`Project_Gaps.md`](../Project_Gaps.md)*
