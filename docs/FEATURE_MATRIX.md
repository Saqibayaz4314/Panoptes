# Panoptes — Feature Matrix
**Phase 0 | Date: 2026-09-18**

Legend:
- ✅ **Complete** — Code exists, connected to UI, works with realistic data, has validation and error handling
- ⚠️ **Partial** — Some parts implemented but incomplete
- 🔧 **Backend Only** — API/logic exists but no UI
- 🖼️ **UI Only** — Frontend exists but no real API connection
- 🎭 **Mock/Demo** — Returns demo data, not real provider data
- ❌ **Missing** — Not implemented

---

## Module A — Organization & Multi-Tenancy

| Feature | Status | Notes |
|---------|--------|-------|
| User model | ✅ | Complete with roles, 2FA, lockout |
| Organization model | ✅ | Complete |
| OrganizationMember / roles | ✅ | owner/admin/member/viewer |
| Invitation flow | ✅ | Email invitations with token |
| Tenant isolation (API) | ✅ | organizationId scoped on every query |
| Multi-org switching | ❌ | Missing — user tied to single org |
| Role: BillingViewer | ❌ | Not in plan — only 4 roles exist |
| Tenant isolation tests | ⚠️ | session.test.ts partial — no full cross-tenant test |
| Organization deletion | ❌ | Missing |
| Ownership transfer | ❌ | Missing |

---

## Module B — Cloud Account Connections

| Feature | Status | Notes |
|---------|--------|-------|
| AWS connection (IAM role + external ID) | ✅ | Implemented |
| Azure connection (service principal) | ✅ | Implemented |
| GCP connection (service account) | ✅ | Implemented |
| Credential encryption (AES-256-GCM) | ✅ | Implemented |
| Connection validation UI | ✅ | ConnectCloudAccountModal.tsx |
| Connection status display | ✅ | pending/validating/connected/error |
| Last successful sync display | ✅ | Shown in dashboard |
| Last error display | ⚠️ | Partial |
| Disconnect flow | ⚠️ | API exists, UI incomplete |
| Credential rotation support | ❌ | Missing |
| Permission scope display | ❌ | Missing |
| Connection audit logs | ⚠️ | Partial |

---

## Module C — Unified Cloud Inventory

| Feature | Status | Notes |
|---------|--------|-------|
| Virtual machines | ✅ | List + detail |
| Storage buckets | ✅ | List + detail |
| Provider filter | ✅ | Implemented |
| Region filter | ✅ | Implemented |
| Search | ✅ | Global search wired |
| Resource type filter | ✅ | Implemented |
| Sort by cost/name/region | ⚠️ | Partial |
| Resource detail drawer | ⚠️ | Partial |
| Managed databases | ❌ | Not in inventory |
| Disks/volumes | ❌ | Not in inventory |
| Public IPs | ❌ | Not in inventory |
| Load balancers | ❌ | Not in inventory |
| Owner filter | ❌ | Missing |
| Tag filter | ❌ | Missing |
| Environment filter | ❌ | Missing |
| Account filter | ❌ | Missing |
| Last synced timestamp per resource | ✅ | Implemented |
| Empty/loading/error states | ✅ | Implemented |

---

## Module D — Cost Intelligence

| Feature | Status | Notes |
|---------|--------|-------|
| Current month spend | ✅ | Dashboard stat card |
| Spend by provider | ✅ | Chart implemented |
| Spend by service | ✅ | Breakdown exists |
| Daily spend trend | ✅ | Chart implemented |
| Month-over-month change | ⚠️ | Partial |
| Forecasted end-of-month | ⚠️ | Partial — basic calculation |
| Six-month historical trend | ⚠️ | Partial |
| Spend by account | ❌ | Missing |
| Spend by region | ❌ | Missing |
| Spend by environment | ❌ | Missing |
| Spend by team/project | ❌ | Missing |
| Budget tracking | ⚠️ | Partial — Alert model exists |
| Cost anomaly detection | ✅ | Engine implemented + UI |
| Export to CSV | ⚠️ | Partial |
| Export to XLSX | ✅ | ExcelJS implemented |

---

## Module E — Cloud Waste Detection & Recommendations

| Feature | Status | Notes |
|---------|--------|-------|
| Recommendation model | ✅ | Complete |
| Idle VM detection | ✅ | Implemented in optimization engine |
| Underutilized VM detection | ✅ | Implemented |
| Unattached disk detection | ✅ | Implemented |
| Unused public IP detection | ✅ | Implemented |
| Old snapshot detection | ✅ | Implemented |
| Non-production schedule detection | ✅ | Implemented |
| Over-provisioned resource detection | ✅ | Implemented |
| Savings dashboard | ✅ | /optimization page |
| Dismiss with reason | ⚠️ | API exists, UI partial |
| Snooze | ❌ | Missing |
| Accept risk | ❌ | Missing |
| Terraform suggestion generation | ⚠️ | Partial |
| Approval request creation | ❌ | Missing |
| Evidence displayed | ✅ | Implemented |
| Estimated savings (labelled) | ✅ | Shown as estimated |

---

## Module F — Security Posture Management

| Feature | Status | Notes |
|---------|--------|-------|
| Security check framework | ✅ | security/rules.ts |
| Storage checks (public bucket, encryption) | ✅ | Implemented |
| Network checks (SSH/RDP/DB open) | ✅ | Implemented |
| Identity checks (MFA, root, keys) | ✅ | Implemented |
| Monitoring checks (audit logs, flow logs) | ✅ | Implemented |
| SecurityFinding model | ✅ | Complete |
| Findings list UI | ✅ | /security page |
| Findings by severity | ✅ | Implemented |
| Security score | ⚠️ | Partial — SecuritySummaryCard |
| Finding detail page | ⚠️ | Partial |
| Remediation guidance | ⚠️ | Model has it, UI partial |
| Terraform fix | ❌ | Missing from UI |
| CLI fix | ❌ | Missing from UI |
| Mark resolved | ✅ | Implemented |
| Ignore with reason | ⚠️ | Partial |
| Export CSV/XLSX | ❌ | Missing |
| Audit trail for findings | ✅ | Audit log exists |
| Critical finding email/Slack alerts | ⚠️ | Partial |

---

## Module G — Governance & Policy Engine

| Feature | Status | Notes |
|---------|--------|-------|
| Built-in policy definitions | ❌ | Missing |
| Policy evaluation engine | ❌ | Missing |
| Policy list UI | ❌ | Missing |
| Policy detail page | ❌ | Missing |
| Policy exceptions | ❌ | Missing |

---

## Module H — Approval-Based Remediation

| Feature | Status | Notes |
|---------|--------|-------|
| ActionRequest model | ❌ | Missing |
| Approval UI | ❌ | Missing |
| Admin authorization gate | ❌ | Missing |
| 2FA confirmation for actions | ⚠️ | 2FA exists globally, not per-action |
| Dry-run preview | ❌ | Missing |
| Execution logs | ⚠️ | Audit log partial |
| Rollback guidance | ❌ | Missing |
| Stop VM action | ❌ | Missing (schedule exists) |
| Generate Terraform patch | ❌ | Missing |

---

## Module I — Executive Dashboard & Reports

| Feature | Status | Notes |
|---------|--------|-------|
| Monthly spend card | ✅ | Implemented |
| Projected spend | ⚠️ | Partial |
| Savings opportunity summary | ⚠️ | Partial |
| Security score | ⚠️ | Partial |
| Top cost drivers | ✅ | Chart implemented |
| Recommended next actions | ❌ | Missing |
| PDF report | ❌ | Missing |
| CSV/XLSX report | ⚠️ | Partial |
| Scheduled email reports | ❌ | Missing |
| Shareable read-only report links | ❌ | Missing |

---

## Module J — AI Copilot

| Feature | Status | Notes |
|---------|--------|-------|
| AI chat panel | ✅ | AiChatPanel.tsx exists |
| OpenAI integration | ✅ | Implemented |
| Organization-scoped queries | ✅ | Implemented |
| Rate limiting | ✅ | Implemented |
| Prompt injection protection | ✅ | injection.test.ts passes |
| Structured tool calls | ⚠️ | Partial |
| Data source references | ⚠️ | Partial |
| "Insufficient data" handling | ⚠️ | Partial |
| AI audit logging (AiQueryLog) | ✅ | Implemented |
| Safe action suggestions | ❌ | Missing |

---

## Module K — Kubernetes

| Feature | Status | Notes |
|---------|--------|-------|
| Cluster management (add/remove) | ✅ | Implemented |
| Deployment list | ✅ | Implemented |
| Scale deployment | ⚠️ | Partial — TS error in DeploymentTable |
| Rollout history | ❌ | Missing |
| Rollback with confirmation | ❌ | Missing |
| K8s events | ⚠️ | Partial |
| Node CPU/memory metrics | ⚠️ | Partial |
| Pod CPU/memory metrics | ⚠️ | Partial |
| Restart pod | ✅ | Implemented |
| Delete pod | ✅ | Implemented |
| Pod terminal | ❌ | Missing |
| Namespace filter | ✅ | Implemented |
| Audit log for K8s actions | ✅ | Implemented |

---

## Module — Billing & Subscription

| Feature | Status | Notes |
|---------|--------|-------|
| Subscription model | ✅ | Plan, status, trial dates, Stripe ids, cancel-at-period-end |
| Plan display (pricing page) | ✅ | Live Pro price read from Stripe; honest limits from the entitlement matrix |
| Feature entitlement enforcement | ✅ | Server-side 402 on every paid route (`lib/billing/gate.ts`), k8s provider guard, coverage test; UI locks + upgrade prompt |
| Usage limits | ✅ | Cloud accounts, members, resources (sync cap), audit-log retention (7/90/365 days) |
| Trial flow | ✅ | 14-day Pro trial at registration, reminder + auto-downgrade, `migrate-grant-trials` for old orgs |
| Upgrade flow | ✅ | Stripe Checkout, owner-only, trial days carried over |
| Billing portal | ✅ | Stripe Billing Portal, owner-only |
| Invoice history | ✅ | Settings → Plan, usage & billing |
| Stripe webhook handling | ✅ | Signature, idempotency ledger, out-of-order + stale guards |
| Failed payment handling | ✅ | past_due → Free access, owner email, auto-recover on paid invoice |
| Real-money end-to-end check | 🔎 | Needs a test-mode run with real keys (docs/BILLING.md) |

---

## Module — Alerts & Integrations

| Feature | Status | Notes |
|---------|--------|-------|
| Email alerts | ✅ | Nodemailer implemented |
| Slack integration | ✅ | SlackIntegration model + dispatcher |
| Webhook (generic outbound) | ✅ | Webhook model + HMAC signing |
| Jira/Linear integration | ❌ | Missing |
| Alert deduplication | ⚠️ | Partial |
| Cooldown/maintenance window | ❌ | Missing |
| Delivery history | ❌ | Missing |
