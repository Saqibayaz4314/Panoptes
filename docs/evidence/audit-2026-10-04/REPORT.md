# Panoptes: independent implementation and claims audit

Date: 4 October 2026. Source commit: `9a39cedabebc90e817b24e031e4ab8ffc340e20b`.

## Verdict

**The claim that all features are 100% complete and production ready is false for this checkout.** There is substantial real implementation, including actual cloud SDK adapters, authentication, inventory, reports, and tests. However, customer isolation, uploaded kubeconfig handling, approval workflows, commercial billing, data deletion, and several advertised capabilities have material gaps. Public multi-tenant launch should wait for the critical defects below.

Do not attach an invented completion percentage to this assessment. A unit-tested function, a route, a visible button, a successful demo, and a verified production workflow are different levels of evidence.

This is a repository and local execution audit, not certification of the deployed website, cloud permissions, customer savings, compliance, uptime, or business contracts. No live customer cloud operation or external notification was performed. Product source was left unchanged; audit artifacts are in this directory.

## 1. What the project actually does

The repository contains 301 source files under `src`, 81 API route files, 21 models, and 32 existing test files at the reviewed commit. It is one Next.js 14 / React 18 / TypeScript application, with MongoDB through Mongoose and JWT sessions through NextAuth. The lockfile uses npm. There is no separate durable worker service.

| Area | Location | Responsibility |
|---|---|---|
| Public site | `src/components/landing/LandingPage.tsx`, `src/components/docs/DocsClient.tsx` | Marketing, pricing, FAQs, documentation |
| Public routing | `src/app/page.tsx`, `/home`, `/pricing`, `/docs`, `/status`, `/privacy`, `/terms` | Root chooses landing vs authenticated dashboard |
| Authentication | `src/app/(auth)`, `src/lib/auth.ts`, `src/lib/session.ts` | Registration, credentials/optional Google login, session, role checks |
| Dashboard | `src/app/(dashboard)`, `src/components` | Inventory, costs, optimization, security, IaC, K8s, team/settings, reports |
| HTTP API | `src/app/api` | Data queries and live provider actions |
| Persistence | `src/models` | Organizations, users, accounts, resources, costs, findings, subscriptions |
| Cloud adapters | `src/lib/providers` | AWS, Azure, GCP and a separate deterministic mock adapter |
| Kubernetes | `src/lib/k8s` | Kubeconfig-based access, normalization, operations, mock cluster |
| Background work | `src/instrumentation.ts`, `src/lib/sync` | In-process cron, cloud/K8s sync, security scans, scheduled VM stop |
| Intelligence | `src/lib/optimization`, `drift`, `ai`, `reports`, `approval` | Rules, comparisons, summaries and Groq chat |
| Delivery | `Dockerfile`, `docker-compose.yml`, `.github/workflows` | Container deployment and CI configuration |

### Actual user/data flow

1. A user registers and becomes owner of a new organization, or accepts an invitation into one organization. Google OAuth is optional. Multi-organization membership/switching is absent.
2. The user submits cloud credentials. The backend tests them and encrypts them using AES-256-GCM before storing them. AWS currently takes access keys, not an implemented cross-account AssumeRole/external-ID flow.
3. Manual sync or the default 10-minute cron calls provider APIs. Normalized VM/storage snapshots and monthly service costs go into MongoDB. Ordinary dashboard reads use these cached records.
4. Cost ingestion triggers budget evaluation, monthly-baseline anomalies and heuristic optimization. A separate default 30-minute cron scans public storage/open network ports. A per-minute job executes scheduled VM stops.
5. Terraform state is uploaded as JSON, encrypted, and reduced to a few attributes. A manual check compares it against cached inventory. There is no scheduled drift check or remote state backend ingestion.
6. Kubernetes is connected separately with a kubeconfig. Nodes/pods sync into the resource model; logs and selected operations call the cluster directly.
7. VM controls invoke live provider write APIs. If that user enabled TOTP, the operation requests a code. The separate approval workflow is not mandatory for those direct controls.
8. AI sends a bounded organization summary and the user's question to Groq. It does not execute cloud actions. Its evidence quality depends on the completeness and correctness of the stored data.

## 2. Verification and its limits

- Existing suite: **628 tests passed in 32 files**. See [tests.log](tests.log).
- Lint: **failed with 12 errors**, in status, terms and docs components. See [lint.log](lint.log).
- Typecheck: **passed**. Production build: **passed**. Build explicitly skips lint, so it does not override the lint failure. See [typecheck.log](typecheck.log) and [build.log](build.log).
- [probes.ts](probes.ts) / [probes.log](probes.log): offline checks against actual implementation and the installed K8s client. No kubeconfig command was executed.
- [http-probes.mjs](http-probes.mjs) / [http-probes.log](http-probes.log): isolated loopback API checks using a disposable MongoDB database. The script explicitly fixes its host and database to local audit endpoints.

The existing suite primarily verifies pure helpers and mocked provider behavior. `tenantIsolation.test.ts` explicitly says it does not test cross-tenant API requests against a real server/database. Passing all 628 tests therefore does not disprove the export leak or UI/API contract errors found here. Screenshots already in the repository are historical artifacts, not verification of this commit.

Initial installation was blocked by sandbox network access and then a registry connection reset; a cache-assisted retry installed all 854 packages. Early checks during the failed/incomplete install were discarded. Build initially needed network access for Google Fonts; that environment issue must not be counted as a product defect. Dependency installation used `--ignore-scripts`. No dependency advisory clearance or production penetration-test claim is made.

## 3. Implemented capabilities: credit for real work

These capabilities have substantive source implementation. “Implemented” here does not imply every provider/environment or complete production lifecycle has been certified.

| Capability | What is genuinely present | Boundary |
|---|---|---|
| Authentication | Registration, bcrypt passwords, JWT sessions, optional Google OAuth, reset tokens, lockout/rate limits | Email delivery/configuration not externally tested; TOTP is an action challenge, not login MFA |
| Organization/team foundation | Owner/admin/member/viewer roles, invitations, role changes, organization-scoped core queries | Not universal isolation; see export leak and integration RBAC exceptions |
| Credential vault | AES-256-GCM, random IV, hidden credential fields, old-key support and rotation script | Credentials reach the Panoptes backend; unsafe kubeconfig handling remains a separate critical issue |
| Cloud connections | Real AWS EC2/S3/Cost Explorer, Azure compute/storage/consumption/network, GCP compute/storage clients; connection test, disconnect paths | Actual customer account behavior/permissions not verified here |
| Inventory | VM/storage/K8s resource schema; filters, search, sort, pagination, sync timestamps, CSV | Not full cloud inventory; bucket size is reported as zero in live adapters |
| VM controls | SDK start/stop/restart, cached state update, audit, per-user optional TOTP; daily auto-stop with timezone | Write permission required; direct controls do not require ActionRequest approval |
| Cost dashboards | Monthly totals, service/provider breakdown, historical trend, simple forecast, exports | GCP actual costs absent; Azure scope limitations; currency and stale-data limitations below |
| Anomalies/budget alerts | Rule-based monthly baseline, finding lifecycle, budget thresholds, optional email | Not ML or streaming cost detection; email delivery is best effort |
| Optimization | Idle/right-size/tag recommendation generation, lifecycle UI, summaries and exports | Heuristic suggestions, not measured waste/savings; no disk/IP/snapshot detector |
| Basic security posture | Public storage/open dangerous port checks, severity, finding status, manual/background scans, guidance, export | Not the broader IAM/encryption/compliance coverage advertised |
| Basic IaC workflow | Terraform v4 state upload, encrypted raw state, limited comparison, findings/status UI | Manual, cached snapshot comparison; export leaks tenant data and unsupported types create false positives |
| Basic K8s | Cluster connection, nodes/pods, pod logs with periodic refresh, pod restart | V2 APIs/components are only partly connected; metrics implementation is broken |
| AI | Groq client, bounded org context, query/history UI, rate limit, Growth entitlement gate | No live model call verified; no complete cloud knowledge or action execution |
| Reports | Executive aggregation, prioritized suggestions, CSV/Excel-compatible XML and some XLSX generation | PDF, scheduled delivery and share links absent; source-data correctness propagates into reports |
| Notifications | SMTP templates, Slack critical-finding dispatch, signed generic webhooks | RBAC/SSRF/delivery reliability gaps; integrations are not uniformly organization-wide |
| Operations material | Health API, Docker/Compose, CI, runbooks and logger helper | Status UI broken; deployment durability/scaling still needs work |

## 4. Confirmed defects and launch blockers

### F01 — Critical: untrusted kubeconfig can invoke server commands

`src/lib/k8s/normalize.ts:695` validates only the first cluster's HTTPS URL and basic YAML shape. It does not prohibit `users[].user.exec`, auth-provider execution, file-backed credentials or unsafe alternate contexts. `src/app/api/k8s-clusters/route.ts` passes the accepted configuration to a connection probe; `src/lib/k8s/provider.ts:136` loads it into `KubeConfig` and calls the SDK.

The installed `@kubernetes/client-node` implementation in `dist/exec_auth.js` uses `child_process.spawn(exec.command, exec.args, ...)` for these supplied auth commands. An authenticated write-role tenant can reach this path. YAML parsing without `eval` does not make the subsequent SDK behavior safe. The offline probe confirms an exec-bearing kubeconfig passes validation; no command/exploit was executed. Reject executable and file-reference auth configurations, validate the selected context and all relevant endpoints, and establish an explicit server-side network access policy before exposing uploads to untrusted tenants.

### F02 — High: IaC export crosses organization boundaries

`src/app/api/iac-drift/export/route.ts:13` runs `DriftFinding.find({})` after checking only whether the requester has a session. The XML includes resource identifiers and details for all organizations. This is a concrete broken tenant boundary, not an absence of tests. Scope through the requester's owned accounts and add a two-organization route regression test.

### F03 — High: partial provider failures can erase inventory or falsely resolve risks

AWS VM region failures are logged and converted to empty lists in `src/lib/providers/aws.ts:315`. `src/lib/sync/engine.ts` then deletes every older cached resource for the account and its schedules. A temporary region timeout can therefore look like actual resource deletion. Likewise, security adapters skip failed checks, while `src/lib/sync/securityScan.ts` resolves findings absent from the incomplete result. Introduce completeness information per region/check; do not reconcile unobserved scopes as successfully empty. This behavior is established by source tracing; live provider fault injection was not performed.

### F04 — High: the approval UI and API cannot complete their advertised flow

The API/model use `pending` and `risk`; `src/app/(dashboard)/action-requests/page.tsx` expects `pending_approval` and `riskLevel`. A real pending item gives `STATUS_CONFIG[req.status] === undefined`, followed by `sc.color` access. Approval calls the execute endpoint before changing state, which rejects pending requests; rejection sends POST to a PATCH-only route. The Optimization page does not implement the request-creation flow the empty state promises. There is no corresponding 2FA dialog in this action UI.

Separately, `src/lib/approval/engine.ts:53` accepts only literal `admin`, rejecting the organization's `owner`. Admin self-approval is allowed despite a contradictory code comment; separation of duties is not implemented. Execution uses read/check/save instead of an atomic status claim, so concurrent execution is not reliably prevented. `vm_resize`, `bucket_block_public` and `sg_revoke_rule` explicitly return 501. The model/helper/backend scaffold exists; end-to-end approval remediation is incomplete.

### F05 — High: viewer can mutate integrations; outbound URLs are unrestricted

Slack create/delete/test and generic webhook mutation routes call `requireSession` but omit the appropriate role guard. Slack integrations are organization-owned, so a viewer can change a shared notification destination. The Slack create schema allows any valid URL; generic webhooks only require a truthy URL. Their fetch paths do not block loopback/private/metadata destinations or redirects. This creates a server-side request forgery surface. No remote/internal service probing was performed. Enforce role, origin, body limits, destination/network policy, and secret-safe serializers consistently.

Slack GET also returns webhook URLs to all organization sessions. Generic webhook dispatch is keyed to the acting `userId`, not all organization events, so an owner's configured webhook does not automatically receive a colleague's action.

### F06 — High: deletion returns success without scheduling deletion

`src/app/api/account/data/route.ts:195` and `:217` write `deletionScheduledAt`/`deletionReason`, but neither User nor Organization defines these fields. Mongoose's default strict update handling discards unknown fields. No deletion purge worker exists in the scheduler. The endpoint nevertheless says deletion is scheduled in 30 days. Organization deletion additionally excludes owners by requiring exactly `admin`. The data export is also a limited export (500 personal audit entries and selected models), not a complete organization archive. Fix persistence, lifecycle, cancellation/purge and authorization before promising deletion automation.

### F07 — High: advertised multi-cloud costs and measured FinOps savings are incomplete

`src/lib/providers/gcp.ts:347` always returns empty actual costs, even when billing-account lookup succeeds; BigQuery billing export is not implemented. Azure consumption uses a limited subscription-scope path and swallows billing failures. Core sync can still mark the account connected, without exposing a distinct missing/stale-billing state. Dashboard/provider totals can therefore show zero or old values as if complete.

`src/lib/optimization/idleDetector.ts` has no CPU/network history and assigns seven idle days even to a freshly synced untagged running VM. `rightSizer.ts` maps instance names to smaller sizes without utilization evidence. Rates are static estimates, and summing stop and resize recommendations for the same VM can double-count mutually exclusive savings. The engine runs only idle, right-size and tag checks. Orphaned volumes, old snapshots, unused IPs and realized-savings measurement are absent.

Cost aggregation sums amounts across providers without grouping/converting `currency`, while display/AI assume dollars. Monthly anomaly detection compares partial current-month totals to complete prior months, not equivalent elapsed windows. These are unsuitable bases for guaranteed savings or complete multi-cloud billing claims.

### F08 — High: commercial billing is a scaffold, not a working purchase lifecycle

`src/app/(dashboard)/plans/PricingClient.tsx:96` displays “Stripe integration coming soon!”. There is no checkout/customer portal/trial-start route. Registration creates a free organization; the public 14-day Pro trial button simply navigates to registration.

The webhook exists, but `handleSubscriptionUpsert` in `src/app/api/billing/webhook/route.ts` upserts by Stripe subscription ID without linking/setting `organizationId`, while subscription reads require that field. Its advertised idempotency is also incomplete: subscription upserts do not gate duplicate IDs; one last-event ID cannot deduplicate historical replay or protect event ordering. Payment-success events can overwrite status without checking the current subscription lifecycle. These need signed webhook lifecycle tests and real Stripe sandbox checkout before sale.

### F09 — Medium/high: plan definitions, UI and enforcement disagree

Public pricing: Free = 2 accounts/50 resources; Pro = $29, unlimited accounts, 10 seats. README says $49. Runtime matrix: Free = 1 account/100 resources/1 member; Starter = 3 accounts/5 members; Growth = 25 members. Legacy `pro` is normalized to `starter` only in the subscription response, not consistently at enforcement sites.

Actual gates exist for cloud-account count, invite creation and AI access. Many declared paid features (K8s, drift, exports, reports, security, Slack, approvals) have no feature gate in their routes. Resource limits and plan-based retention are not enforced. Invitations count existing users only, not pending invites; acceptance does not recheck the cap. Usage reports read a nonexistent `Organization.memberCount` and default to 1. Unify plans and enforce at actual write/acceptance/use boundaries.

### F10 — Medium: default demo onboarding fails partway

`OnboardingWizard.tsx:360` creates three mock accounts sequentially and only then syncs them. A new Free organization is capped at one account, so the second creation fails and the first is left behind. Also, both cloud-account and K8s creation APIs accept `isMock` without enforcing `ALLOW_MOCK_ACCOUNTS`; the toggle controls presentation rather than backend authorization. Make demo setup a supported, bounded flow and enforce the server toggle.

### F11 — Medium: K8s V2 is not complete; live metrics cannot use the saved credentials

DeploymentTable and NamespaceTable exist but are not mounted by the Kubernetes page. Its tabs are clusters/nodes/pods. Events/metrics/explicit pod-delete APIs lack the complete dashboard flow promised in the V2 status.

`src/lib/k8s/provider.ts:298` reads `core.basePath`, which is absent on the installed client (offline probe confirmed), then raw-fetches a relative metrics URL using a global environment token rather than the cluster's saved auth/TLS configuration. Failure is reported as metrics unavailable. `parseQuantity` treats nanocore CPU values as whole cores; `250000000n` produces **250,000,000,000 mCPU**, expected **250 mCPU**. Historical metrics, web terminal, rollout history and rollback are absent. Logs are polled snapshots, not a streaming connection. Explicit pod-delete also excludes owner role.

### F12 — Medium: public status UI is incompatible with the health API

The API returns `healthy/degraded/unhealthy` and `metrics.processingTimeMs`. `StatusClient.tsx` expects `operational/degraded/outage` and reads `data.processingTimeMs.toFixed(0)` at line 127, so a valid current response can crash rendering. It also hardcodes “99.99% this month”; there is no availability history backing that figure. “Past Incidents” is fed from active incidents only. The landing footer separately hardcodes “All systems operational”.

### F13 — Medium: drift detection is narrower and less accurate than advertised

The parser accepts Terraform state v4 and only extracts ID, instance type, region, status and AMI; comparison uses only type/region/status. It does not exclude `mode: data`, and compares unsupported state resources against inventory containing only VMs/storage. The offline probe reproduces a data-source AMI and a VPC becoming false `missing_in_cloud` findings. Provider-specific identifier and attribute mappings (for example GCP machine type/zone and Azure size/location) are incomplete. Remote S3/GCS/Blob state retrieval, recurring checks, Terraform provider, patch generation and auto-reconciliation are not implemented.

### F14 — Medium: production reliability and audit guarantees are overstated

Cron and concurrency flags live inside one Node process; rate limits are in-memory. Multiple replicas do not share locks, and request-driven/serverless deployment does not supply a durable scheduler merely by using Next.js. Scheduled-stop dedupe reads `lastRunAt` before executing, then saves afterward; separate workers can race. No catch-up queue is present for missed execution windows.

Audit entries are ordinary MongoDB records, scoped to current user in the audit API. No immutable/WORM storage, tamper-evident chain, organization-wide audit view or plan retention job is implemented. Audit failures are swallowed. TOTP replay consumption similarly uses read-then-write and permits action on persistence failure; this is not an atomic single-use guarantee. Password changes/reset do not revoke existing seven-day JWT sessions. These are source-reviewed limitations, not claimed production exploit observations.

### F15 — Medium: authenticated API shared-cache headers need deployment verification

Inventory, billing, security summary and executive routes set `s-maxage` on organization-specific responses without defining a tenant cache key or `Vary: Cookie`. This is a cross-tenant cache risk **if** a deployment CDN/proxy honors these headers for cookie-authenticated responses; actual exploitability depends on deployed caching behavior. Do not equate this conditional risk with F02's definite unscoped DB query. Prefer private/no-store HTTP caching and keep any aggregate cache explicitly keyed by organization.

### F16 — Quality gate: lint fails although build skips it

The repository has 12 existing ESLint errors. `next.config.mjs` sets `eslint.ignoreDuringBuilds: true`, so a successful production build does not mean lint passed. CI separately invokes lint and will fail at that step for this checkout. Unit-test and production-build success are narrower than the “production-ready” claim.

## 5. Landing page and FAQ truth table

Primary source: `src/components/landing/LandingPage.tsx`. The current `/pricing` route renders the same entire landing component.

| Public claim | Verdict | Actual evidence / honest replacement |
|---|---|---|
| “Never. Read-only IAM roles only. Panoptes cannot modify or delete your resources.” | **False** | Live VM power, scheduled stop, deployment scale and pod delete/restart exist. Monitoring may use read-only credentials; operations require optional explicitly scoped writes. |
| “Credentials never leave your environment” | **False/ambiguous for hosted SaaS** | User submits credentials to Panoptes backend and encrypted DB. True narrower statement: cloud credentials are excluded from the constructed AI context. |
| “AI analyzes sanitized metadata only” | **Partly supported** | Whitelisted context excludes credential/rawMeta fields, but user question and free-text resource/account labels also reach Groq; no general-purpose secret-removal guarantee. |
| “Terraform .tfstate from local uploads or S3/GCS/Azure Blob” | **Partial; remote backends absent** | Local JSON upload exists. No remote-state ingestion implementation. |
| “OpenTofu fully supported” | **Unverified/overbroad** | Compatible v4 JSON may parse; no dedicated support/compatibility suite establishes full support. |
| “Enterprise includes self-hosting in VPC/on-prem Kubernetes” | **Partial** | Docker/Compose/runbooks exist. No complete Kubernetes packaging or verified enterprise deployment/support offering in this repo. |
| “Inventory … in under 50 ms” | **Unsubstantiated** | No representative benchmark, data-size limit or percentile evidence. |
| “Autonomous FinOps”, idle/orphaned-volume detection | **Partial/misleading** | Heuristic VM/tag engine exists; orphaned-volume collection/detection does not. No autonomous optimization execution. |
| “Continuously compares live state” | **False as described** | User-triggered check of uploaded state vs cached inventory. Cron does not run drift checks. |
| Security scans include unencrypted volumes | **False** | Live rules cover public storage/open ports; volume encryption checks not present. |
| “Stream live pod logs” | **Overstated** | Latest log text is periodically re-fetched; no continuous stream. |
| AI queries on your cloud context | **Supported with limits** | Groq and Growth entitlement required; snapshot coverage and truncation apply. |
| “355 automated tests passing” | **Stale** | Current existing suite has 628 passing tests; this does not prove feature completion. |
| “30% average cost reduction” | **Unsubstantiated** | No customer cohort, measured before/after savings or realized-savings engine provided. |
| “0 security blind spots” | **False/indefensible** | Limited scan coverage and failed-scan behavior create known blind spots. |
| “4 cloud platforms” | **Needs clearer wording** | AWS/Azure/GCP plus Kubernetes (orchestration), not four equivalent cloud billing integrations. |
| “<2 min setup”; elsewhere “under 5 minutes” | **Unsubstantiated** | No timed onboarding study; real IAM/network/billing prerequisites vary. Demo path currently fails for new Free orgs. |
| Automatically maps VPCs and K8s clusters into normalized graph | **Overstated** | Inventory lacks VPC/graph resource models; K8s cluster connection is separate. |
| “2 auto-reconciled” in preview | **Unsupported feature implication** | Static example; drift does not modify infrastructure. Label preview as illustrative and remove unsupported action. |
| “Live sync”, $18,420, 1,284 resources, $312 savings preview | **Illustrative static data** | Hardcoded marketing sample, not proof of live customers/results. Label it as demo. |
| GitHub integration tile | **Not implemented as customer product integration** | Repository CI exists; no customer GitHub connection/workflow integration found. |
| Bearer-token API auth | **Unsupported in current API** | Routes use NextAuth cookie sessions, with no API-key issuance/Bearer authentication layer. |
| cURL login at `/api/auth/login` | **Non-working example for current app** | NextAuth uses its provider callback flow; no advertised custom login/token endpoint. |
| `@panoptes/sdk`, Terraform provider `panoptes/panoptes ~>2.1` | **Not substantiated by this repository** | No SDK/provider implementation/release evidence or working integration with current auth API. External registry publication was not independently checked. Do not present examples as supported until validated. |
| Example endpoint response JSON | **Several contracts inaccurate** | Security scan returns `{report: ...}`, not `{grade,score}`; endpoint examples are marketing sketches, not reliable API contracts. |
| Free 2 accounts/50 resources | **Contradicted** | Backend caps accounts at 1; matrix specifies 100 resources but does not enforce resource cap. |
| Pro $29 / 14-day free trial | **Not purchasable / trial not wired** | Upgrade toast and registration link; runtime tiers differ. |
| Pro unlimited AI queries | **Needs qualification** | AI is Growth-gated, with 10 requests/min/user operational limit. |
| 7/90-day audit retention | **Not implemented as retention policy** | No tier-based deletion/query restriction. |
| Enterprise SSO/SAML | **Missing** | Optional Google OAuth is not enterprise SAML/SSO/SCIM. |
| Dedicated SLA, 24/7 support, guaranteed uptime | **Not verifiable from code** | Requires an actual operational/commercial offering and evidence. |
| “All systems operational” footer | **Hardcoded** | Connect to measured health or remove current-status implication. |
| AES-256 encrypted credentials | **Supported for cloud credentials/state/kubeconfig** | AES-256-GCM implementation exists. Do not generalize to all integration secrets. |
| Free signup/no credit card/agentless connection | **Supported basic flow** | Registration does not collect card; adapters use cloud APIs/kubeconfig. |

### Other documentation inconsistencies

`DocsClient.tsx` additionally advertises root keys, missing IAM MFA and disk encryption checks that live scanners do not perform. Its security-score formula differs from `executiveReport.ts`; its anomaly threshold is 30%, while code defaults to 40%. README calls anomaly detection ML, says IAM-role AWS connection and production-ready completeness, and lists K8s functionality whose UI is disconnected. `FEATURE_MATRIX.md` has older “missing” statuses for things later added; `IMPLEMENTATION_STATUS.md` marks all phases complete while retaining Phase 0 limitations. None should be used as completion evidence without regeneration from current behavior.

The business-plan document is strategy, not product acceptance evidence. Market estimates, competitor comparisons, projected revenue, customer claims, legal/privacy commitments and support agreements are outside what source code can establish. The current landing source does not contain the technology-company customer-logo strip mentioned in the older product overview; do not repeat that old finding as if it exists today.

## 6. Not built / future scope

| Area | Missing or future deliverable |
|---|---|
| Enterprise identity | SAML/SSO, SCIM, granular custom roles, enforced organizational MFA |
| Organization management | Multi-org membership/switching, ownership transfer, complete member removal, reliable org deletion |
| Cloud coverage | Cross-account AWS AssumeRole onboarding, full permission diagnostics, DBs/disks/IPs/load balancers/VPC inventory, real storage usage |
| Billing/FinOps | GCP actual billing export, broader Azure billing support, daily/currency-aware cost data, measured utilization, disk/IP/snapshot waste rules, deduplicated and realized savings |
| Security/governance | IAM/root/MFA, encryption/logging checks, policy definitions/evaluation/exceptions, compliance framework mapping |
| Remediation | Working create/approve/execute UI, atomic execution, enforced approval policy, provider implementations for resize/bucket/SG actions, dry-run/rollback |
| IaC | Remote backends, scheduled checks, resource-aware/provider-aware diff, OpenTofu validation, patches/GitHub integration |
| K8s | Mounted deployment/namespace/events/metrics workflows, correct authenticated metrics and units, history, rollback, pod terminal/bulk operations |
| Commercial | Checkout, customer portal, real trial lifecycle, unified pricing, complete entitlements, usage accounting and retention |
| Reporting | PDF, scheduled emails, shareable restricted report links |
| Notifications | Delivery history, retry/backoff, dead-letter handling, escalation/cooldown/maintenance windows, Jira/Linear |
| Operations | Durable jobs/locks, deployment validation, restore drills, end-to-end security tests, load tests, real availability measurement |

These items are not all mandatory for a narrow first release. They must either be implemented and verified or clearly removed from present-tense claims.

## 7. Recommended order of work

1. **Protect tenants first:** close kubeconfig execution/file access and unsafe network destinations; fix drift-export scoping and integration RBAC. Add real two-org negative API tests.
2. **Protect truth of data:** prevent partial-sync deletion and false risk resolution; surface unavailable/stale costs and scan coverage. Fix currency handling and remove fabricated idle evidence/double-counted savings.
3. **Repair advertised user flows:** approval contracts/permissions/2FA, status UI, demo onboarding, deletion lifecycle. Mount only K8s capabilities that work against the actual client.
4. **Finish the commercial path:** one plan/pricing matrix, checkout/trial/webhook-to-org mapping, ordered/idempotent lifecycle handling, enforcement and accurate usage.
5. **Correct public copy immediately:** remove absolute read-only, zero-blind-spots, unsupported integrations, guaranteed savings/performance, undeveloped enterprise features and fictional API examples. Publish explicit implemented/limited/planned statuses.
6. **Prove the chosen release scope:** clean lint/typecheck/build; real-provider sandbox acceptance tests with read-only and scoped-write credentials; SMTP/Slack delivery checks; two-tenant browser journeys; backup/restore; measured load and availability. Retain evidence for the exact release commit.

A defensible current positioning is: **“A developing multi-cloud operations dashboard with VM/storage visibility, selected cost integrations, basic security checks, manual Terraform snapshot comparison, and a configurable AI assistant.”** A production-readiness or universal-completion statement is not supported by this audit.

## 8. Final execution record

The following checks ran against the reviewed checkout, using an isolated local production server on port 3104 and disposable MongoDB on port 27028. No customer credentials or customer database were used. HTTP probes used locally signed NextAuth sessions; they verify protected route behavior, not the password-login journey.

| Check | Observed result |
|---|---|
| Existing Vitest suite | 32 files / 628 tests passed |
| TypeScript | `npm run typecheck`, exit 0 |
| Production build | Completed successfully, including route generation; lint intentionally skipped by existing Next configuration |
| Lint | 12 errors, failed |
| Anonymous resource listing | HTTP 401 |
| Authenticated resource listing | HTTP 200, own marker present, foreign marker absent |
| Authenticated resource cache header | `s-maxage=15, stale-while-revalidate=30`; actual CDN behavior was not tested |
| IaC drift export | HTTP 200, both own and foreign organization markers present: cross-tenant disclosure reproduced |
| Viewer Slack create/delete | HTTP 201 / 200: unauthorized role mutations reproduced; no webhook delivery attempted |
| Viewer cloud-account creation | HTTP 403: correct role enforcement on this route |
| Free plan second cloud account | HTTP 402, backend says maximum 1; landing advertises 2 |
| Health response | HTTP 200, status `healthy`, processing time nested inside `metrics` |
| User deletion request | HTTP 200, `success: true`, but database contains no `deletionScheduledAt` afterward |
| Action request creation | HTTP 201, status `pending`, field `risk`, no `riskLevel` |
| Owner approval PATCH | HTTP 403, "Only organization admins can approve action requests" |
| Approval UI's execute request for pending action | HTTP 409, requires prior approval |
| Rejection UI's POST request | HTTP 405 |
| Browser landing and FAQ | Loaded actual production build and expanded all four FAQs; disputed copy is present in rendered UI |
| Browser System Status link | Error boundary visibly shows "HTTP 500 / Something went wrong"; console reports `Cannot read properties of undefined (reading 'toFixed')` from status page |

The status error label is the rendered error-boundary text, not an assertion that the document HTTP response itself was 500. See [browser-observations.md](browser-observations.md). API results are retained in [http-probes.log](http-probes.log).

The authenticated dashboard was traced in source and selected APIs were exercised, but no full authenticated browser journey or real AWS/Azure/GCP/Kubernetes, Stripe, Groq, SMTP or Slack acceptance test was performed. These limits remain material. A broad repository audit cannot establish that every possible input and production failure mode has been covered.
