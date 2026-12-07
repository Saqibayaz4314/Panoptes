# Panoptes beta remediation plan

Baseline: commit `9a39cedabebc90e817b24e031e4ab8ffc340e20b`; [audit and evidence](audit-2026-10-04/REPORT.md).

Purpose: make the beta status visible first, then close the audit gaps in dependency order. A beta label is release disclosure, not a substitute for fixing security defects. Do not mark a work item complete merely because an endpoint, component or mocked test exists.

Status legend: `[ ]` pending, `[x]` locally implemented and verified. Production/provider validation is tracked separately. Update this file in each implementation commit with evidence and remaining limits. Preserve the original audit as the baseline.

## 0. Beta release checkpoint

- [x] Add visible Beta branding on the landing page and a persistent console/public-page badge; include Beta in default browser titles.
- [x] Explain that capabilities and workflows are still under validation.
- [x] Verify typecheck and targeted lint; commit this release checkpoint before functional changes. Beta checkpoint: `1d34a3e`, branch `codex/beta-remediation`.
- [x] Deploy the beta checkpoint: `1d34a3e` pushed to `master`; Vercel reported successful deployment and the Beta banner/title/badge were verified at https://panoptes-rho.vercel.app on 5 October 2026. Functional remediation commits remain separate from this deployed checkpoint.

## 1. Tenant boundaries and unsafe inputs (F01, F02, F05, F15)

Do this before accepting additional untrusted tenants.

- [x] Scope drift exports through the authenticated organization's cloud accounts; exclude orphan/foreign findings. Route tests cover no accounts, anonymous access and content. Real local two-organization replay confirms foreign findings are excluded: [results](remediation/local-boundaries.log).
- [x] Block executable kubeconfig auth, auth-provider plugins, local-file credential references, proxy overrides and disabled TLS verification. Validate every entry and the selected context; revalidate saved configurations before any SDK load. Regression tests cover malicious alternate entries, selected contexts and valid embedded-token/certificate configurations. See [compatibility notes](remediation/KUBECONFIG_COMPATIBILITY.md).
- [ ] Define Kubernetes network access policy for SaaS versus self-hosted private clusters, with explicit destination restrictions and DNS/redirect protections. Keep this separate from YAML/command rejection.
- [x] Enforce write-role and cross-origin guards across Slack and generic webhook mutation/test/ping endpoints; limit create/update JSON bodies; hide Slack URLs and signing secrets in list/update responses. Generic HMAC signing secret remains available once at creation so the receiver can verify deliveries. Whitelist editable webhook fields to prevent ownership/secret mass assignment.
- [x] Constrain Slack destinations to `https://hooks.slack.com/services/...`, revalidate saved destinations on send, reject redirects, enforce timeout and cancel response bodies. Test only the selected Slack integration and surface failure.
- [x] Generic webhook delivery/ping now validates every resolved address, connects to the checked IP with original-host TLS verification, rejects private/reserved/mapped addresses, forbids redirects and bounds DNS/request time, payloads and response headers. Response bodies are discarded. Tests cover IPv4/IPv6, alternate IP notation, mixed DNS answers, rebinding and redirects without contacting internal services. Real external receiver delivery remains a release acceptance check.
- [x] Replace the seven identified shared-cache headers on tenant responses with private/no-store and make drift export private. Local HTTP replay verifies the resource response header. Broader deployed CDN configuration review remains a release gate.

Exit evidence: route-level negative authorization tests, safe-input regression suite, isolated two-organization API replay, and explicit unresolved deployment network assumptions.

## 2. Data integrity and FinOps correctness (F03, F07)

- [x] Add conservative account-wide protection for detected inventory/security scan failures: reject partial results before reconciliation. Cover regional failures, security-check failures and S3 pagination with regression tests (batch 3).
- [ ] Propagate structured completeness per account/region/resource type, persist coverage, and support retaining successful partial observations with cleanup restricted to confirmed scopes. Validate against real provider sandboxes.
- [ ] Preserve last successful snapshots; show unavailable/stale/partial coverage and error timestamps separately from connection health.
- [ ] Implement GCP billing export ingestion with configured BigQuery dataset permissions and sandbox acceptance fixtures; verify supported Azure billing scopes.
- [ ] Preserve currencies in ingestion, aggregation, AI and exports; either show separate currency totals or explicitly configured conversion with provenance.
- [ ] Compare equivalent elapsed cost windows, handle credits/missing periods and test budget/anomaly boundaries.
- [ ] Replace fabricated idle duration/static resize evidence with actual utilization history and documented windows. When unavailable, say insufficient evidence.
- [ ] Deduplicate mutually exclusive savings recommendations; distinguish estimated, approved and realized savings.
- [ ] Implement disks/snapshots/IP inventory and waste rules before advertising them. Do not treat zero bucket size as measured usage.

Exit evidence: partial-region failure regression, stale-data UI, currency fixtures, actual provider billing validation and recommendation evidence visible to users.

## 3. Approval and remediation flow (F04)

- [x] Share API/UI status, risk and serialized fields; add an inventory-to-request form for supported VM actions and paginated review history (batch 4). Recommendation-specific creation remains separate scope.
- [x] Use PATCH for review and a separate POST for execution. Allow owner/admin review, prohibit self-approval, and limit member withdrawal to pending requests.
- [x] Derive the provider target from an owned VM, reject mismatched/arbitrary payloads, revalidate before execution, and conditionally claim approved requests to prevent concurrent duplicate execution.
- [x] Integrate the existing TOTP prompt for all supported VM power actions before claiming execution. Display unavailable actions instead of attempting them.
- [ ] Make destructive approval policy apply to direct-action routes; fix shared TOTP replay consumption and define recovery for executing requests interrupted by process/network failures. No automatic execution retry is safe without provider reconciliation.
- [ ] Implement resize/storage/network remediation with provider-specific permissions, dry run and rollback guidance. They currently return unavailable (422); no execution is claimed.
- [ ] Connect verified optimization recommendations to approval requests; validate two-user browser journeys and real-provider sandbox mutations.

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

- [x] Share the API/UI health schema, validate responses, render nullable DB latency safely, and distinguish failed/unavailable checks. Display active incidents with the actual response fields; show incident data unavailable when DB access fails.
- [x] Replace hardcoded 99.99% availability with actual process uptime and replace the static landing operational claim with a status link. Historical uptime/SLA measurement is still not implemented.
- [ ] Rewrite each row in the audit's claims table: read/write permissions, AI data handling, cloud coverage, FinOps, state backends, log refresh, API examples, pricing and enterprise features.
- [ ] Label all illustrative metrics as demo; remove unsupported savings/performance/customer implications. Replace fictional SDK/provider/Bearer login examples with supported authentication and actual response contracts.
- [ ] Regenerate README, FEATURE_MATRIX, IMPLEMENTATION_STATUS and public docs from the same verified feature list; eliminate contradictions about security rules, score formula, anomaly thresholds and tests.
- [x] Fix all 12 baseline lint errors, remove the build lint bypass, and make CI trigger on the actual default branch `master` as well as `main`. Full-source ESLint and typecheck pass; CI itself still requires a pushed remediation commit/PR to execute.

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
- 5 October 2026: remote GitHub HEAD verified as `master` at baseline commit. Vercel hosting confirmed by the user; its production-branch setting remains unverified because the dashboard requires login. Local commit must not be described as a live deployment.
- First implementation batch: kubeconfig restrictions, scoped drift export, integration guards/secret handling, webhook update whitelist, Slack destination checks and private tenant cache headers. Full suite: 667 tests / 35 files passed; 22 integration tests rerun successfully after final input-validation refinement. Typecheck and lint for changed source files passed. Broader SSRF/network policy, original lint backlog and phases 2–10 remain open unless individually checked above.
- Production build completed successfully. Browser inspection of the compiled local landing page confirms the Beta header, limitation banner, persistent badge and browser title. Local server/database replay passes the previously failing export-isolation and viewer-write cases. It also intentionally records still-broken deletion/approval/pricing behavior, which has not been fixed in this batch. Evidence: [batch notes](remediation/BATCH_01.md).
- Batch 1 committed as `66d2a7d`. A previous automatic approval-review usage-limit error prevented the first commit attempt; retry through the normal approval path succeeded.
- Beta checkpoint `1d34a3e` was subsequently pushed to remote `master`. GitHub's Vercel check completed successfully and the repository homepage rendered the Beta disclosure. Vercel-dashboard login was not needed for this verification.
- Batch 2: public-only pinned webhook transport, validated health/status contract, truthful status/uptime labels, clean lint and default-branch CI coverage. Full suite: 714 tests / 37 files pass. Final database-unavailable rendering refinement separately rechecked with all 5 status tests. See the batch-2 record for final build/browser/API results.
- Batch 2 final build passes with lint enabled. Actual local API fixtures confirm unsafe saved destinations and private-IP creation are rejected, secret redaction/update protection work, and viewers cannot delete integrations. The healthy status page renders in the browser without JavaScript errors. Evidence: [batch 2](remediation/BATCH_02.md).
- Batch 3: fail-closed AWS regional inventory and AWS/GCP/Azure security checks; fresh AWS region discovery, complete S3 pagination and GCP zone-warning handling. Existing reconciliation now runs only after the supported scan succeeds. Partial observations are intentionally discarded, preserving the previous snapshot. Structured coverage/staleness UI, billing completeness and distributed reconciliation locking remain open. Evidence: [batch 3](remediation/BATCH_03.md).
- 6 October 2026, batch 4: approval contract, independent review, VM inventory request form, target validation, conditional review/execution updates and TOTP prompt implemented. Full suite: 752 tests / 39 files pass. The user will handle commit/deployment in VS Code; no Git mutation or production deployment is part of this batch. Evidence: [batch 4](remediation/BATCH_04.md).
- Batch 4 final build and disposable MongoDB/compiled-server replay pass. Concurrent execution returns one 200 and one 409; tenant/role/target guards and 2FA-before-claim are verified with synthetic fixtures. Full browser and real-provider acceptance remain open.
