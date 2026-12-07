# Panoptes beta remediation plan

Baseline: commit `9a39cedabebc90e817b24e031e4ab8ffc340e20b`; [audit and evidence](audit-2026-10-04/REPORT.md).

Purpose: make the beta status visible first, then close the audit gaps in dependency order. A beta label is release disclosure, not a substitute for fixing security defects. Do not mark a work item complete merely because an endpoint, component or mocked test exists.

Status legend: `[ ]` pending, `[x]` locally implemented and verified. Production/provider validation is tracked separately. Update this file in each implementation commit with evidence and remaining limits. Preserve the original audit as the baseline.

## 0. Beta release checkpoint

- [x] Add visible Beta branding on the landing page and a persistent console/public-page badge; include Beta in default browser titles.
- [x] Explain that capabilities and workflows are still under validation.
- [ ] Verify typecheck and targeted lint; commit this release checkpoint before functional changes.
- [ ] Deploy the beta checkpoint through the actual production release pipeline and verify public URLs. A local commit is not a deployment. Repository CI currently verifies code; no deployment workflow was found there.

## 1. Tenant boundaries and unsafe inputs (F01, F02, F05, F15)

Do this before accepting additional untrusted tenants.

- [ ] Scope drift exports through the authenticated organization's cloud accounts; exclude orphan/foreign findings. Test two tenants, no accounts, anonymous access and exported content.
- [ ] Block executable kubeconfig auth, auth-provider plugins, local-file credential references, proxy overrides and disabled TLS verification. Validate every entry and the selected context; revalidate saved configurations before any SDK load. Test malicious alternate contexts and valid embedded-token/certificate configurations.
- [ ] Define Kubernetes network access policy for SaaS versus self-hosted private clusters, with explicit destination restrictions and DNS/redirect protections. Keep this separate from YAML/command rejection.
- [ ] Enforce integration mutation roles and same-origin/body-size validation across Slack and generic webhooks, including test/ping endpoints; never return webhook secrets in list/create responses.
- [ ] Constrain Slack destinations to supported Slack HTTPS webhook endpoints. For generic webhooks, implement a safe outbound HTTP client with public-address checks, connection-time address pinning, timeouts/response limits and no unchecked redirects. Test IPv4/IPv6, mapped addresses, DNS rebinding and redirect bypasses without contacting internal services.
- [ ] Replace shared-cache headers on tenant responses with private/no-store; review all authenticated exports and aggregates.

Exit evidence: route-level negative authorization tests, safe-input regression suite, isolated two-organization API replay, and explicit unresolved deployment network assumptions.

## 2. Data integrity and FinOps correctness (F03, F07)

- [ ] Propagate completeness per account/region/resource type from provider adapters. Never delete unseen inventory or resolve findings when that scope was not successfully scanned.
- [ ] Preserve last successful snapshots; show unavailable/stale/partial coverage and error timestamps separately from connection health.
- [ ] Implement GCP billing export ingestion with configured BigQuery dataset permissions and sandbox acceptance fixtures; verify supported Azure billing scopes.
- [ ] Preserve currencies in ingestion, aggregation, AI and exports; either show separate currency totals or explicitly configured conversion with provenance.
- [ ] Compare equivalent elapsed cost windows, handle credits/missing periods and test budget/anomaly boundaries.
- [ ] Replace fabricated idle duration/static resize evidence with actual utilization history and documented windows. When unavailable, say insufficient evidence.
- [ ] Deduplicate mutually exclusive savings recommendations; distinguish estimated, approved and realized savings.
- [ ] Implement disks/snapshots/IP inventory and waste rules before advertising them. Do not treat zero bucket size as measured usage.

Exit evidence: partial-region failure regression, stale-data UI, currency fixtures, actual provider billing validation and recommendation evidence visible to users.

## 3. Approval and remediation flow (F04)

- [ ] Use shared API/UI status, risk and serialized relation contracts. Add a working request-creation entry point from actionable recommendations.
- [ ] Approval/rejection use the correct endpoint and method. Include owners; define separation of duties and prohibit self-approval where required.
- [ ] Validate payload target against the owned resource/account. Atomically claim execution; prevent duplicate concurrent actions.
- [ ] Integrate TOTP challenge and clear failure/retry state; make destructive approval policy apply to direct-action routes as well.
- [ ] Implement resize/storage/network remediation with provider-specific permissions, dry run and rollback guidance, or expose them as unavailable until implemented.

Exit evidence: browser create/approve/reject/execute journey with two users, cross-tenant payload rejection, concurrency test, provider sandbox mutation and audit evidence.

## 4. Account lifecycle and authentication (F06, F14)

- [ ] Add deletion lifecycle fields and indexes, persisted scheduling/cancellation, durable purge jobs and explicit ownership rules. Test scheduled date, cancellation, dependencies and failed purges.
- [ ] Implement complete paginated account/organization export with clearly documented exclusions and encrypted-secret handling.
- [ ] Revoke sessions after password reset/change; make TOTP replay consumption atomic and fail closed on persistence failure.
- [ ] Complete member removal/ownership transfer before org deletion; never orphan the only owner.

Exit evidence: disposable database lifecycle tests, session invalidation tests and failure/retry evidence; production deletion requires a separately reviewed retention policy.

## 5. Plans, subscriptions and demo onboarding (F08, F09, F10)

- [ ] Choose one canonical plan matrix used by landing, settings, entitlements and migration. Document prices, seats, resources, AI limits and retention.
- [ ] Build Stripe checkout/customer portal and actual trial lifecycle. Map Stripe customer/subscription to an existing organization; verify signed webhook events with durable idempotency and ordering protection.
- [ ] Enforce all sold entitlements at server boundaries, including invite acceptance/pending invites, resources and retention; derive usage from actual records.
- [ ] Migrate legacy `pro` consistently; test upgrade/downgrade/cancel/payment failure/replay.
- [ ] Make demo onboarding work within plan limits and enforce `ALLOW_MOCK_ACCOUNTS` on the server for cloud and K8s APIs. Recover cleanly from partial setup.

Exit evidence: Stripe test-mode end-to-end journey, entitlement matrix tests, free-user demo journey. Live prices/keys and production billing activation are deployment dependencies, not code completion.

## 6. Kubernetes coverage (F11)

- [ ] Mount supported deployments/namespaces/events/metrics workflows with loading/empty/error states and role checks.
- [ ] Fetch metrics through the saved cluster's authenticated/TLS-configured client; correct nanocore/microcore units and unavailable metrics handling.
- [ ] Correct owner permissions, validate scale/delete targets and surface write-permission requirements.
- [ ] Label logs as periodically refreshed unless a real bounded streaming connection is implemented.
- [ ] Track history, rollout/rollback, terminal and bulk operations as later scope until secure implementations and acceptance tests exist.

Exit evidence: real test-cluster read/write paths, no-metrics-server case, unit conversions and browser role journeys.

## 7. Terraform and drift (F13)

- [ ] Exclude data sources; declare supported managed resource types. Unsupported inventory must produce unsupported coverage, not false missing-in-cloud findings.
- [ ] Implement provider-specific identifiers/attributes and compare fresh successful observations only.
- [ ] Add secure remote-state backends with least-privilege access and durable scheduled checks.
- [ ] Validate supported Terraform/OpenTofu versions with fixtures; clearly show snapshot age and checked scope.
- [ ] Keep auto-reconciliation, patch generation, GitHub integration and a published Terraform provider as explicit future products until implemented and released.

Exit evidence: real Terraform/OpenTofu fixtures across providers, unsupported-resource tests, scheduled/remote-state failure cases and safe encrypted state handling.

## 8. Status, public claims and documentation (F12, F16, audit section 5)

- [ ] Repair health/status response contract and unavailable/error rendering; distinguish active and past incidents.
- [ ] Remove hardcoded uptime/operational status or connect them to measured history.
- [ ] Rewrite each row in the audit's claims table: read/write permissions, AI data handling, cloud coverage, FinOps, state backends, log refresh, API examples, pricing and enterprise features.
- [ ] Label all illustrative metrics as demo; remove unsupported savings/performance/customer implications. Replace fictional SDK/provider/Bearer login examples with supported authentication and actual response contracts.
- [ ] Regenerate README, FEATURE_MATRIX, IMPLEMENTATION_STATUS and public docs from the same verified feature list; eliminate contradictions about security rules, score formula, anomaly thresholds and tests.
- [ ] Fix existing lint errors and enforce lint in production build/CI instead of skipping failures.

Exit evidence: browser review of landing/FAQ/docs/status on mobile and desktop, working copied API examples, clean lint/typecheck/build and no unsupported present-tense claims.

## 9. Operations, reporting and enterprise roadmap (F14 and audit section 6)

- [ ] Durable queue/scheduler, shared rate limits/locks, atomic scheduled-stop claims, retries and missed-window handling.
- [ ] Organization-wide audit with explicit retention and tamper guarantees; do not promise immutability without an implemented/verifiable mechanism.
- [ ] Notification delivery history, retries/backoff, failure reporting and organization-wide dispatch; alert cooldown/escalation/maintenance rules.
- [ ] Validate Docker deployment/configuration, backup/restore and rollback; document single-instance limitations until distributed operation is verified.
- [ ] Scope future enterprise identity (SAML/SCIM/custom roles/enforced MFA), multi-org membership, AWS AssumeRole, expanded cloud/security coverage, compliance mapping, PDF/scheduled/shared reports and Jira/Linear integrations as separate deliverables.
- [ ] Establish actual support/SLA agreements and measured load/availability before advertising guarantees.

## 10. Release acceptance gate

- [ ] No unresolved critical tenant/execution/network boundary defects.
- [ ] Full lint, typecheck, regression suite, production build and container checks pass on the release commit.
- [ ] Real-provider sandbox acceptance for the advertised release scope; read-only and scoped-write credentials tested separately.
- [ ] Two-tenant browser/API journeys; no cross-tenant exports/caches or viewer mutations.
- [ ] Stripe, SMTP, Slack and Groq configuration/delivery verified in their respective test environments.
- [ ] Backup restore, migrations, deployment rollback and operational alerting rehearsed.
- [ ] Public claims match verified release scope; remaining beta limitations are visible.
- [ ] Production deployment and public Beta label verified separately from local commits.

## Implementation journal

- Initial checkpoint: beta label and this complete remediation backlog prepared. Audit remains unchanged as historical evidence. Functional work starts with phase 1; later phases are not represented as complete.
