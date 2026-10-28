# Panoptes — current feature/access matrix

Reviewed **26 October 2026** against **D:/client/Panoptes**, `master` at `f6fe87b` **plus the existing uncommitted implementation**. This replaces the September Phase 0 matrix. A code path, a mounted UI, mocked tests and real-provider acceptance are different evidence. This matrix is not a production certificate.

| Area | Current implementation | How to access | Limits / evidence still needed |
|---|---|---|---|
| Cloud connections | AWS access keys, GCP service-account JSON, Azure service principal; connection test and encrypted storage | Settings, CLI accounts commands | No AWS Role ARN/AssumeRole onboarding. Test inventory, security and billing permissions separately |
| Inventory | Supported VMs/storage, filters/search/CSV, stored snapshots and freshness | Virtual machines, Storage, CLI | Not full service inventory. Storage size can be a placeholder. Verify missing/stale observations |
| Cost analysis | Monthly provider/service views, trends and run-rate forecast | Cost analysis, CLI billing | GCP project-scoped BigQuery export importer implemented: net credits, exported USD conversion, source evidence, pagination and query limits. Real GCP acceptance pending; broader Azure/cross-provider currency limits remain |
| Anomalies | Rule-based monthly baseline, default 40% threshold | Cost anomalies, CLI | Not ML, streaming or a guaranteed invoice comparison |
| Recommendations | VM/tag heuristics, snooze, accept-risk, review status, recommendation-to-request | Savings/Optimization, APIs, CLI tracking commands | Idle duration and utilization not measured. Static estimates may overlap. UI review actions exceed some CLI tracking options |
| Selected security | Public storage and world-open SSH/RDP/MySQL/SQL Server checks | Security page, CLI | No IAM/root/MFA, disk encryption or compliance framework evaluation |
| Terraform drift | Local v4 JSON upload; manual selected-attribute comparison | Terraform drift/IaC Drift, CLI | Cached inventory, unsupported types/data sources. No remote-state ingestion, scheduled checks or auto-reconciliation. OpenTofu compatibility unverified |
| Kubernetes inventory/logs | Clusters, Nodes, Pods; periodic log fetch and selected pod writes | Main three-tab UI, CLI | Namespace/deployment/event/metrics endpoints/components do not prove complete main-page UI. Metrics auth/units and cluster network boundaries need review |
| Kubernetes rollout | History, approval request for restart/rollback, execution branch | New API/CLI | Main page has no completed rollout control. Real-cluster acceptance and interruption recovery pending |
| Remediation | Independent owner/admin approval, bound VM/storage targets, atomic review/execution; supported cloud/K8s operations and previews | Repaired Approvals page, APIs/CLI; local mocked-provider browser/API acceptance | No self-approval. Owner/admin/member execute; enabled TOTP includes VM start. Uncertain outcomes remain held. Direct controls/schedules bypass mandatory approval; durable recovery and real-provider acceptance pending |
| AI | Groq-backed bounded stored context, tier and operational rate limit | Copilot, CLI | User question/labels/selected IDs go externally. No general secret scrubbing or complete knowledge guarantee |
| Notifications | Budget rules, Slack/webhooks, retries/backoff, delivery history | Settings/alerts, API/CLI | Requires SMTP/receiver/worker configuration. Test real delivery; not every product event goes to every channel |
| Executive report | Shared assembly service, spreadsheet and PDF generation | Web spreadsheet button, PDF API/CLI | No PDF option on existing web button. Data quality limits carry into exports |
| Scheduled reports | Weekly/monthly schedules, delivery rows, send-now and due-job claims | New API/CLI | No full web scheduling screen. SMTP + running process required. 08:00 UTC, monthly day 1–28, up to five recipients |
| Share links | Expiring/revocable report token + branding data | New API/CLI | Shared endpoint returns JSON, not a branded public report webpage. Possession grants access; default 7-day/max 30-day expiry |
| Membership/orgs | Membership rows, list/switch active org, transfer ownership, immediate cascade deletion | New API/CLI; existing invitation/role Settings controls | Not every feature has a web control. Migration, concurrent role changes, cascade failure and backups need acceptance |
| Sessions | Tracked sign-ins, list/revoke, sign-out-everywhere; password rotation/reset increments version and revokes all tokens, including legacy | API/CLI; password change in Settings | Isolated API acceptance passed. Legacy tokens do not have individually revocable rows; sign-out-everywhere covers them. Database failure denies session access. Broader identity/recovery acceptance pending |
| Invitations | Create, copy-link recovery, authenticated acceptance for existing users, resend/renew | Existing Settings plus new APIs/CLI | New recovery/acceptance paths need browser acceptance. Real email configuration required |
| Commercial access | Canonical public Free/Pro/Enterprise mapping, automatic 14-day trial, Stripe checkout/portal/webhook code | Register, Plans, APIs/CLI | Requires configured Stripe and live test-mode acceptance. Annual billing/custom commercial terms not assumed complete |
| Audit/security settings | Search/filter/export, access-window limits, optional action TOTP with atomic shared replay counter | Audit log, Settings, CLI | Eight concurrent real local-DB code consumers accept once. Access-window retention is not physical erasure. No tamper-evident/immutable/SOC 2 claim |
| Personal data deletion | Legacy endpoint returns scheduling message | Older account-data API/CLI | Complete personal purge worker absent. Do not promise 30-day erasure. Separate from immediate organization cascade |
| Enterprise/future | Some entitlement flags and deployment files exist | Requirements discussion | SAML/SCIM, custom roles, WebAuthn, broad compliance, DB/disk/LB inventory and contractual SLA are not completed features |

Source review: `src/components/docs/DocsClient.tsx`, `packages/cli/src/commands.ts`, `src/lib/providers`, `src/lib/approval/engine.ts`, `src/app/api/reports`, `src/app/api/organizations`, `src/app/api/sessions`, `src/lib/sessionStore.ts`, `src/lib/billing/plans.ts`, `src/lib/k8s/provider.ts`, `PROGRESS.md`. Progress notes guide discovery; implementation is the evidence.

Step-by-step user instructions are in the public `/docs` page. Current claim findings and verification: [CLAIMS_REVIEW_2026-10-26.md](CLAIMS_REVIEW_2026-10-26.md).

27 October follow-up: [security fixes and remaining plan](SECURITY_FIXES_2026-10-27.md). Idle candidates now mark duration unknown and utilization unmeasured; estimates remain static and overlapping opportunities are not realized savings.

CLI entries in this internal matrix refer to the current working-copy client. The inspected public npm release is 0.1.1 and lacks several newer command groups. Public `/docs` now documents the shipped client and labels newer workflows as beta availability; repository setup is kept in [internal maintainer notes](CLI_MAINTAINERS.md).

## Cloud follow-up — 27 October 2026

Collection health now distinguishes basic connectivity from partial inventory/billing. Partial scans retain earlier resources; live storage usage is `null`/Not measured after sync. AWS S3/Cost Explorer pagination and Azure incomplete-month handling were repaired. Real read-only AWS testing found successful connection/billing reads but permission-denied VM reads in 16 regions. GCP/Azure records available for this review were demo accounts. See [cloud verification and remaining work](CLOUD_VERIFICATION_2026-10-27.md). Do not treat mock tests or a green connection badge as full provider acceptance.
