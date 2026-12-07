# Panoptes — Feature Matrix (Current)

**Reviewed:** 2026-12-06 (Security slices A–F added; deep audit against `D:/client/Panoptes` source code)
**Previous version:** 2026-11-11

> This matrix reflects **verified source code behavior**, not marketing claims or roadmap plans.
> Legend: ✅ Working · ⚠️ Partial · ❌ Broken/Missing · 🔴 Security/Critical Issue

---

## Authentication & Security

| Feature | Status | Access | Notes |
|---------|--------|--------|-------|
| Credentials login | ✅ Working | Web / CLI | bcrypt hash, lockout after failures |
| Google OAuth | ✅ Working | Web | Requires `GOOGLE_CLIENT_ID/SECRET` |
| Password reset | ✅ Working | Web / CLI | Hashed token, 1hr expiry, single-use |
| Login rate limiting | ⚠️ Partial | Server | In-memory only — bypassed with 2+ replicas |
| Login lockout | ✅ Working | Server | Per-account failed attempt counter |
| TOTP 2FA (enrollment) | ✅ Working | Web / CLI | otplib, QR code, confirm code required |
| TOTP 2FA (destructive gate) | ✅ Working | API | Atomic replay protection via lastTotpStep |
| Session invalidation ("sign out everywhere") | ✅ Working | Web / API | sessionVersion bump |
| Role change → JWT invalidation | 🔴 Missing | — | Role in JWT not refreshed on demotion (up to 30d exposure) |
| SAML SSO | ❌ Not built | — | Enterprise plan flag only |
| SCIM provisioning | ❌ Not built | — | Enterprise plan flag only |
| API Keys / Bearer token | ✅ Working | API / CLI | Scoped read-only keys, audit-logged revocation; Bearer subset (findings, summary, resources, billing summary). Keys managed via Settings or `pnpt api-keys` |
| WebAuthn / Security keys (passkeys) | ⚠️ Partial | Web; CLI lists/removes | Implemented + unit/route tested; live-browser enrollment/sign-in acceptance pending |

---

## Content Security Policy & Headers

| Feature | Status | Notes |
|---------|--------|-------|
| CSP (middleware.ts) | 🔴 Report-only | Never enforced — `CSP_ENFORCE` defaults to `false` everywhere |
| CSP (next.config.mjs) | 🔴 Unsafe | Contains `'unsafe-inline' 'unsafe-eval'` — nullifies any XSS protection |
| X-Frame-Options | ✅ Set | `DENY` in middleware, `SAMEORIGIN` in next.config — inconsistent |
| X-Content-Type-Options | ✅ Set | `nosniff` |
| HSTS | ✅ Conditional | Only when `NEXTAUTH_URL` starts with `https://` |
| Cross-origin guard | ✅ Working | `crossOriginGuard()` on all mutating routes |

---

## Cloud Inventory

| Feature | Status | Access | Notes |
|---------|--------|--------|-------|
| AWS VM inventory (EC2) | ✅ Working | Web / CLI | Multi-region, 4 parallel, 30s timeout/region |
| AWS Storage inventory (S3) | ✅ Working | Web / CLI | Size = null (not measured, too slow) |
| Azure VM inventory | ✅ Working | Web / CLI | Service principal auth |
| Azure Storage inventory | ✅ Working | Web / CLI | |
| GCP VM inventory (Compute Engine) | ✅ Working | Web / CLI | Service account JSON |
| GCP Storage inventory (Cloud Storage) | ✅ Working | Web / CLI | |
| DigitalOcean inventory (Droplets + Volumes) | ✅ Working | Web / CLI | API token; VM power actions + resize |
| Hetzner inventory (Servers + Volumes) | ✅ Working | Web / CLI | API token; VM power actions + resize; spend unavailable (no billing API) |
| Linode inventory (Linodes + Volumes) | ✅ Working | Web / CLI | API token; VM power actions + resize |
| DigitalOcean cost data (invoices) | ✅ Working | Server | Per-product monthly invoices, USD |
| Linode cost data (invoice items) | ✅ Working | Server | Per-service invoice items, USD |
| Resource filters (provider, region, type, status) | ✅ Working | Web / CLI | |
| Resource search | ✅ Working | Web / CLI | |
| Partial sync → stale deletion protection | ✅ Working | Server | `sweepableResourceTypes()` skips failed regions |
| Managed databases inventory | ❌ Missing | — | Not a resource type |
| Disks / volumes inventory | ❌ Missing | — | Not a resource type |
| Load balancers inventory | ❌ Missing | — | Not a resource type |
| Owner / team / environment filter | ❌ Missing | — | |
| Resource detail drawer | ⚠️ Partial | Web | Basic info only |
| Live per-resource refresh | ⚠️ Partial | Web | Not available for all types |

---

## Cost Analysis

| Feature | Status | Access | Notes |
|---------|--------|--------|-------|
| AWS cost data (Cost Explorer) | ✅ Working | Web / CLI | Degrades to [] if Cost Explorer not enabled — no warning shown |
| Azure cost data (Consumption API) | ✅ Working | Web / CLI | Incomplete-month handling repaired |
| GCP cost data (BigQuery export) | ⚠️ Partial | Web / CLI | Returns $0 silently if BigQuery export not configured. See `docs/GCP_BILLING_SETUP.md` |
| 6-month cost history | ✅ Working | Web / CLI | |
| Cost by service breakdown | ✅ Working | Web / CLI | |
| Cost trend chart | ✅ Working | Web | Recharts |
| Run-rate forecast (linear) | ✅ Working | Web / CLI | Not ML-based |
| ML-based forecasting | ❌ Not built | — | Planned |
| Cost allocation by team/tag/env | ❌ Not built | — | Planned |
| Reserved Instance / Savings Plan coverage | ❌ Not built | — | Planned |
| Multi-currency normalization | ❌ Not built | — | Planned |
| Cost export (CSV/XLSX) | ✅ Working | Web / CLI | |

---

## Cost Anomaly Detection

| Feature | Status | Notes |
|---------|--------|-------|
| Rule-based spike detection | ✅ Working | Compares current month vs recent baseline, configurable threshold |
| Anomaly acknowledge | ✅ Working | |
| ML-based anomaly detection | ❌ Not built | |

---

## FinOps Optimization & Recommendations

| Feature | Status | Notes |
|---------|--------|-------|
| Idle VM detection | ⚠️ Partial | Based on status + instance type, not measured CPU/memory. No minimum observation window — new VMs can be flagged. |
| Right-sizing recommendations | ⚠️ Partial | Static estimates; no utilization data |
| Tag compliance check | ✅ Working | |
| Recommendation snooze | ⚠️ Partial | UI exists; full lifecycle unverified |
| Accept risk | ⚠️ Partial | UI exists |
| Dismiss / implemented tracking | ✅ Working | |
| Recommendation → approval request | ⚠️ Partial | Not available from every recommendation card |
| Stop + resize overlap deduplication | ❌ Missing | Same VM can appear in both |
| Realized savings tracking | ❌ Missing | |

---

## Security Posture

| Feature | Status | Scope |
|---------|--------|-------|
| Public S3 bucket detection | ✅ Working | AWS |
| Public Azure Blob Container | ✅ Working | Azure |
| Public GCP Storage bucket | ✅ Working | GCP |
| SSH port 22 open to internet | ✅ Working | AWS (security groups) |
| RDP port 3389 open to internet | ✅ Working | AWS |
| MySQL port 3306 open to internet | ✅ Working | AWS |
| SQL Server port 1433 open to internet | ✅ Working | AWS |
| IAM no-MFA scanning | ✅ Working | AWS (root + console-capable users) |
| Root access key detection | ⚠️ Partial | AWS root account flagged via `no_mfa` (`iam:root`); no per-access-key age/rotation check |
| Disk encryption posture | ✅ Working | AWS (EBS) |
| Storage logging disabled | ✅ Working | AWS / GCP |
| Storage versioning disabled | ✅ Working | AWS / GCP |
| Insecure transport (HTTP) | ✅ Working | Azure |
| CIS / SOC 2 / ISO 27001 mapping | ⚠️ Partial | CIS benchmark reference IDs on findings (informational); SOC 2 / ISO 27001 mapping not built |
| Org security event log | ✅ Working | Web / API, org-scoped, paginated; login failures, lockouts, CSP violations, key/session events |
| CSP violation intake | ✅ Working | Public `POST /api/security/csp-report`, rate limited |
| Terraform-state secrets scan | ✅ Working | Flags embedded credentials/keys in uploaded state |
| Policy engine | ❌ Not built | |
| Finding ignore/exception management | ⚠️ Partial | Acknowledge/resolve only |
| Terraform fix generation from findings | ❌ Not built | UI placeholder |

---

## IaC Drift Detection

| Feature | Status | Notes |
|---------|--------|-------|
| Terraform v4 state file upload | ✅ Working | |
| Unmanaged resource detection | ✅ Working | |
| Missing resource detection | ✅ Working | |
| Attribute mismatch detection | ✅ Working | |
| Drift export (XLSX) | ✅ Working (fixed) | 🔴 Was missing org filter — fixed 2026-11-11 |
| Secrets scan on state upload | ✅ Working | Flags embedded credentials/keys in uploaded Terraform state |
| Remote state ingestion | ❌ Not built | |
| Scheduled drift checks | ❌ Not built | |
| Auto-reconciliation | ❌ Not built | |
| OpenTofu compatibility | ⚠️ Unverified | |

---

## Approval-Based Remediation

| Feature | Status | Notes |
|---------|--------|-------|
| Request creation | ✅ Working | With payload validation |
| Risk classification (low/medium/high) | ✅ Working | |
| State machine (pending→approved→executing→completed/failed) | ✅ Working | Atomic claim |
| Self-approval prevention | ✅ Working | `canApprove()` checks `actorId !== requestedBy` |
| Independent owner/admin approval | ✅ Working | |
| `approvedBy` set on rejections | 🔴 Bug | Should only be set on approval — fix pending |
| Execute requires write role (member allowed) | ⚠️ Concern | High-risk actions (resize, bucket, SG) should require owner/admin only |
| 2FA requirement | ✅ Working | For high-risk and enabled users |
| VM start/stop/restart execution | ✅ Working | AWS + Azure + GCP |
| VM resize execution | ⚠️ Partial | AWS only |
| Bucket block public access | ⚠️ Partial | AWS only |
| Security group rule revoke | ⚠️ Partial | AWS only |
| K8s rollback + restart deployment | ✅ Working | Via `resolveApprovalTarget` |
| Dry-run preview | ✅ Working | Before/after evidence captured |
| Rollback guidance | ✅ Working | Stored on result |
| Audit logging | ✅ Working | Every transition logged |
| Approval web UI | ✅ Working | Repaired Approvals page |

---

## Kubernetes

| Feature | Status | Access |
|---------|--------|--------|
| Cluster connection (kubeconfig) | ✅ Working | Web / CLI |
| Mock clusters (demo) | ✅ Working | Seed script |
| Node list | ✅ Working | Web / CLI |
| Pod list / status | ✅ Working | Web / CLI |
| Namespace list | ✅ Working | Web / CLI |
| Deployment list | ✅ Working | Web / CLI |
| Pod logs | ✅ Working | Web / CLI |
| Pod restart (with 2FA + approval) | ✅ Working | Web / CLI |
| Pod delete (with 2FA + approval) | ✅ Working | Web / CLI |
| Deployment scale (0-20 replicas) | ✅ Working | API / CLI |
| Kubernetes events | ✅ Working | Web / CLI |
| Node + pod metrics | ⚠️ Conditional | Requires Metrics Server installed |
| Rollout history | ✅ Working | API / CLI — no web UI |
| Rollback | ✅ Working | API / CLI — no web UI |
| Browser-based pod terminal | ❌ Not built | |
| Historical CPU/memory charts | ⚠️ Partial | API partial — no web charts |
| Bulk pod operations | ❌ Not built | |
| Resource quotas / limit ranges | ❌ Not built | |
| Network policy visibility | ❌ Not built | |
| Ingress / service inventory | ⚠️ Partial | |

---

## Reports

| Feature | Status | Access |
|---------|--------|--------|
| Executive report (spreadsheet) | ✅ Working | Web button |
| Executive report (PDF) | ⚠️ Partial | API / CLI — no web button |
| Scheduled report delivery | ⚠️ Partial | API / CLI — no web scheduling UI |
| Report share links (expiring) | ⚠️ Partial | API / CLI — returns JSON, not branded page |
| Scheduled report delivery history | ⚠️ Partial | API / CLI — no web UI |
| Optimization XLSX export | ✅ Working | Web |
| Security findings export | ✅ Working | Web |
| Drift findings export | ✅ Working (fixed) | Web (org-scoping fix applied) |
| Audit log export | ⚠️ Partial | API — no web export button |
| Billing export (CSV/XLSX) | ✅ Working | Web / CLI |

---

## AI Copilot

| Feature | Status | Notes |
|---------|--------|-------|
| Organization-scoped context | ✅ Working | Org cloud accounts + costs + findings |
| Spend questions | ✅ Working | |
| Security context | ✅ Working | |
| Recommendation context | ✅ Working | |
| Rate limiting | ✅ Working | Per org, per day |
| Query history / logging | ✅ Working | |
| Prompt injection protection | ✅ Working | Test coverage exists |
| Direct action execution from AI | ❌ Intentionally absent | Safety design decision |
| Structured tool calls | ⚠️ Partial | |
| Provider/model fallback | ❌ Not built | Single Groq endpoint |
| Per-org usage analytics | ❌ Not built | |

---

## Alerts & Notifications

| Feature | Status | Notes |
|---------|--------|-------|
| Budget alert rules (CRUD) | ✅ Working | Web / CLI |
| Email notifications | ✅ Working | Requires SMTP config |
| Slack integration | ✅ Working | Webhook-based |
| Outbound webhooks (HMAC signed) | ✅ Working | |
| Webhook retry with exponential backoff | ✅ Working | Lease-based, multi-replica safe |
| Dead-letter + manual re-send | ✅ Working | |
| Auto-disable on repeated failures | ✅ Working | |
| SSRF protection on webhook URLs | ✅ Working | |
| Delivery history + inspection | ✅ Working | |
| Notification cooldown periods | ❌ Not built | |
| Maintenance windows | ❌ Not built | |
| Microsoft Teams | ❌ Not built | |
| Jira integration | ❌ Not built | |
| Linear integration | ❌ Not built | |
| Per-channel notification preferences | ❌ Not built | |

---

## Organization & Team Management

| Feature | Status | Access |
|---------|--------|--------|
| Organization creation (on register) | ✅ Working | Web |
| Roles: owner / admin / member / viewer | ✅ Working | Web / CLI |
| Member invitations (token + email) | ✅ Working | Web / CLI |
| Invitation manual link recovery | ✅ Working | Settings |
| Member count plan enforcement | ⚠️ Partial | Pending invitations not counted |
| Multi-org switching | ❌ Not built | UI only shows current org |
| Ownership transfer | ⚠️ Partial | API / CLI — no web UI |
| Organization deletion (cascade) | ⚠️ Partial | API — purge worker missing |
| Active session list + revoke | ⚠️ Partial | API / CLI — no web UI |
| IP allowlist | ✅ Working | Web / CLI (owner) + session enforcement; lockout-risk guard on changes |
| Fine-grained custom RBAC | ❌ Not built | |

---

## GDPR & Account Deletion

| Feature | Status | Notes |
|---------|--------|-------|
| Personal data export (GET) | ⚠️ Partial | Audit log capped at 500; missing action requests, AI history, VM schedules, etc. |
| Account deletion schedule (30-day grace) | ⚠️ Fixed (fields added 2026-11-11) | `deletionScheduledAt` and `deletionReason` now in schema |
| Actual purge worker (after 30 days) | 🔴 Missing | No background job executes the actual deletion |
| Organization cascade deletion | ⚠️ Partial | API route exists; completeness unverified; no purge worker |
| Cancellation during grace period | ❌ Not built | |

---

## Platform Operations

| Feature | Status | Notes |
|---------|--------|-------|
| Docker + docker-compose | ✅ Working | `output: 'standalone'` |
| Health endpoint `/api/health` | ⚠️ Concern | Public endpoint leaks memory/DB latency/incident titles |
| Structured logging (NDJSON) | ✅ Working | `lib/logger.ts` + `lib/redact.ts` |
| MongoDB indexes + migration scripts | ✅ Working | `scripts/migrate-*.ts` |
| Encryption key rotation | ✅ Working | `scripts/rotate-encryption-key.ts` |
| In-process cron (single-process safe) | ⚠️ Partial | Multi-replica unsafe — no distributed locks |
| Rate limiting (multi-replica safe) | 🔴 Missing | In-memory only — requires Redis for horizontal scale |
| CI pipeline (lint + typecheck + test + build) | ✅ Working | `.github/workflows/ci.yml` |
| Dependency audit (blocking) | 🔴 Non-blocking | `continue-on-error: true` — 1 critical, 13 high vulns |
| CSP enforcement | ✅ Enforced by default | Nonce-based `'strict-dynamic'`; `CSP_ENFORCE=false` = report-only |
| Public status page | ✅ Working | SystemIncident model + UI |

---

## CLI (`packages/cli`)

| Feature | Status | Notes |
|---------|--------|-------|
| Login / logout / whoami | ✅ Working | Cookie session |
| Cloud account CRUD + sync | ✅ Working | |
| VM list / start / stop / restart | ✅ Working | |
| Billing export | ✅ Working | |
| Optimization list + actions | ✅ Working | |
| Security findings | ✅ Working | |
| Drift findings | ✅ Working | |
| Kubernetes cluster + pod + deployment ops | ✅ Working | |
| Action request create / approve / execute | ✅ Working | |
| Org / membership management | ✅ Working | |
| Scheduled reports + share links | ✅ Working | |
| API key / Bearer token auth | ❌ Not built | Uses cookie session only |

---

*Source evidence: `src/app/api/`, `src/lib/`, `src/models/`, deep source audit 2026-11-11.
This matrix supersedes the 2026-10-26 version. Use this as the single source of truth for feature status.*
