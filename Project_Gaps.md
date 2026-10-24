# Panoptes - Project Gaps Audit

Date: 2026-10-25

## Scope

This report records the gaps found during a deep review of the current working
tree. Secrets from `.env.local` were not read or included.

Validation observed during the review:

- TypeScript typecheck: passed
- ESLint: passed
- Tests: 53 files and 953 tests passed
- Production build: started but did not complete within the validation window
- Dependency audit: 1 critical, 13 high, and 10 moderate vulnerabilities

The repository already contained many uncommitted changes. This audit was
read-only; no existing changes were reverted.

## Priority Summary

| Priority | Area | Main risk |
|---|---|---|
| Critical | IaC drift export | Cross-tenant data disclosure |
| High | Approval workflow | UI/API mismatch and duplicate execution risk |
| High | Account deletion | Successful response without real deletion lifecycle |
| High | Cloud sync | Partial provider failure can delete valid cached resources |
| High | Dependencies | Known vulnerable packages in the dependency tree |
| Medium | Billing and optimization | Incomplete or misleading cost and savings data |
| Medium | Operations | In-memory limits and in-process cron are not multi-instance safe |
| Medium | Product and docs | Claims and documentation exceed verified behavior |

## Detailed Findings

### 1. Critical - IaC drift export is not tenant-scoped

File: `src/app/api/iac-drift/export/route.ts`

The export route queries:

```ts
DriftFinding.find({})
```

There is no `organizationId` filter or restriction through the current
organization's cloud accounts. An authenticated user can therefore export
drift findings belonging to other organizations.

Impact:

- Cross-tenant infrastructure metadata disclosure
- Possible exposure of resource IDs and drift details
- Tenant isolation and privacy violation

Recommended fix:

1. Resolve cloud account IDs for `session.organizationId`.
2. Query only findings whose `cloudAccountId` is in those IDs.
3. Add a two-organization negative API test.
4. Audit other export/report routes for the same pattern.

### 2. High - Approval UI and API flow do not agree

Files:

- `src/app/(dashboard)/action-requests/page.tsx`
- `src/app/api/action-requests/[id]/route.ts`
- `src/app/api/action-requests/[id]/execute/route.ts`
- `src/lib/approval/engine.ts`

The dashboard approve button calls the execute endpoint directly, while the
execute endpoint requires the request to already be `approved`. A pending
request is therefore rejected with a conflict instead of being approved.

The reject action and state transitions are also separate from the UI's
assumptions. The API/model use `pending` and `risk`, while parts of the UI
expect `pending_approval` and `riskLevel`.

Additional issues:

- `canApprove()` accepts only `admin`, not `owner`.
- Execution reads and saves the status in separate operations, so concurrent
  requests can potentially execute the same action more than once.
- Several advertised action types still return `501`.

Recommended fix:

1. Use `PATCH /api/action-requests/[id]` with `{ status: "approved" }` for
   approval.
2. Execute only after an approved state is persisted.
3. Use an atomic `findOneAndUpdate` claim from `approved` to `executing`.
4. Align UI and API enum names and response fields.
5. Decide and document whether owners can approve.
6. Add approval, rejection, race, 2FA, and provider-failure tests.

### 3. High - Account deletion reports success without a real lifecycle

File: `src/app/api/account/data/route.ts`

The endpoint writes `deletionScheduledAt` and `deletionReason`, but these
fields are not defined in `src/models/User.ts` or
`src/models/Organization.ts`. With Mongoose strict handling, the values are
not reliably persisted.

There is also no verified purge worker, cancellation flow, or complete cascade
deletion after 30 days. The endpoint nevertheless returns a successful
scheduled-deletion response.

Impact:

- Users receive a false deletion confirmation
- Personal and organization data may remain indefinitely
- Privacy and compliance commitments are not fulfilled

Recommended fix:

1. Add explicit scheduling fields and indexes to the models.
2. Implement a durable purge worker.
3. Implement cancellation during the grace period.
4. Define owner/admin authorization for organization deletion.
5. Cascade or archive all tenant-owned collections.
6. Add persistence and end-to-end deletion tests.

### 4. High - Partial cloud sync can delete valid resources

Files:

- `src/lib/providers/aws.ts`
- `src/lib/sync/engine.ts`

The AWS adapter returns an empty list when an individual region fails. The
sync engine then treats every resource not touched during that scan as stale
and deletes it.

This makes a timeout, permission issue, or temporary regional outage look like
real cloud-side deletion.

Impact:

- Valid resources disappear from the dashboard
- VM schedules can be removed as orphans
- Inventory and optimization data becomes inaccurate

Recommended fix:

1. Return completeness metadata including failed regions/scopes.
2. Skip stale deletion whenever the relevant scan is incomplete.
3. Distinguish unavailable data from confirmed empty data.
4. Store and display stale/partial sync status.
5. Add provider fault-injection tests.

### 5. High - Dependency vulnerabilities are not blocking delivery

`npm audit` reported:

- 1 critical vulnerability
- 13 high vulnerabilities
- 10 moderate vulnerabilities
- 24 total vulnerabilities

Important affected packages include `next`, `@azure/identity`,
`@azure/msal-node`, `zod`, `nodemailer`, `postcss`, `@grpc/grpc-js`,
`vite`, and `next-auth`.

The audit job in `.github/workflows/ci.yml` uses `continue-on-error: true`,
so the pipeline can remain green while high or critical issues exist.

Recommended fix:

1. Upgrade `next` and its matching ESLint packages.
2. Upgrade `@azure/identity` and related Azure packages.
3. Upgrade `zod`, especially because the advisory involves memory exhaustion.
4. Upgrade `nodemailer`, `postcss`, and other direct dependencies.
5. Re-run tests, typecheck, lint, build, and audit.
6. Make critical/high production dependency findings blocking, or document a
   time-bounded exception with an owner.

### 6. Medium/High - GCP actual billing is incomplete

File: `src/lib/providers/gcp.ts`

GCP billing returns an empty cost list when the required billing export
integration is unavailable. A reachable billing account does not mean actual
usage costs are available.

Impact:

- GCP totals can appear as zero or incomplete
- Multi-cloud totals can be misleading
- Optimization recommendations lack reliable cost input

Recommended fix:

1. Implement the required BigQuery billing export integration, or
2. Clearly mark billing data as unavailable/stale.
3. Prevent unavailable cost data from being presented as zero.
4. Add provider-specific billing freshness and completeness fields.

### 7. Medium/High - Optimization savings are estimates without utilization evidence

Files:

- `src/lib/optimization/idleDetector.ts`
- `src/lib/optimization/rightSizer.ts`
- `src/lib/optimization/engine.ts`

The current logic uses static rates and resource metadata. It does not
consistently use CPU, network, or historical utilization data. Freshly synced
resources can be treated as idle, and stop and resize recommendations can
overlap for the same VM.

Recommended fix:

1. Require a minimum observation window before idle recommendations.
2. Use provider metrics and show the evidence behind each recommendation.
3. Deduplicate mutually exclusive recommendations.
4. Label results as estimated potential savings.
5. Track approved, executed, and realized savings separately.

### 8. Medium/High - Pricing, entitlements, and enforcement are inconsistent

Files:

- `src/lib/billing/entitlements.ts`
- `src/models/Organization.ts`
- `src/app/(dashboard)/plans/PricingClient.tsx`

Runtime limits, public pricing, and documentation do not consistently agree.
Some paid features have gates, while other advertised features are not
enforced at every route or write boundary.

Additional concerns:

- Legacy plan names are not normalized consistently everywhere.
- Invitation limits may not account for pending invitations.
- Acceptance may not re-check the member cap.
- Resource and audit retention enforcement is incomplete.

Recommended fix:

Create one authoritative plan matrix containing price, feature flags, usage
limits, retention, and display text. Use it in server gates, UI, tests, and
documentation.

### 9. Medium/High - GDPR export is limited while presented as complete

File: `src/app/api/account/data/route.ts`

The export limits audit entries to 500 and includes only selected fields and
collections. It does not represent a complete organization archive and does
not clearly separate personal export from organization export.

Recommended fix:

- Rename it to a limited personal-data summary, or
- Implement a complete, paginated/export-archive flow.
- Document exactly what is included and excluded.
- Add export completeness tests.

### 10. Medium - Production build gate is weak and build completion is unresolved

File: `next.config.mjs`

`ignoreDuringBuilds: true` disables the Next build lint gate. CI runs lint
separately, but a standalone deployment build can still bypass that check.

The production build started during this audit but did not complete within the
validation window, so build health is not confirmed.

Recommended fix:

1. Investigate build duration/hanging behavior.
2. Keep lint and typecheck as explicit blocking build steps.
3. Avoid hiding build quality failures with `ignoreDuringBuilds`.
4. Record a successful production build artifact in CI.

### 11. Medium - Security headers are defined in two inconsistent places

Files:

- `src/middleware.ts`
- `next.config.mjs`

The two policies differ in CSP mode, nonce behavior, frame policy, and
allowed script/style sources. This creates uncertainty about the effective
policy for different routes.

Recommended fix:

1. Choose one authoritative header implementation.
2. Consolidate CSP, frame policy, and HSTS behavior.
3. Verify actual response headers in production.
4. Enable enforcing CSP after browser violations are resolved.

### 12. Medium - In-memory rate limiting is not safe across replicas

File: `src/lib/rateLimit.ts`

Counters are stored in a process-local `Map`. Multiple containers have
independent counters, and all counters reset after a process restart.

Recommended fix:

Use Redis or another shared store for login, registration, AI, 2FA, sync, and
notification limits. Keep the existing helper interface where possible.

### 13. Medium - Cron jobs run inside the web process

Files:

- `src/instrumentation.ts`
- `src/lib/sync/scheduler.ts`

The `globalThis` guard prevents duplicate registration in one process only.
With multiple replicas, every instance can run cloud syncs, notification
workers, trial lifecycle work, and VM schedules.

Recommended fix:

1. Move recurring work to a dedicated worker or external scheduler.
2. Add distributed locks/idempotency around every job.
3. Record job runs, failures, duration, and ownership.
4. Test behavior with multiple worker instances.

### 14. Medium - Public health endpoint exposes operational details

File: `src/app/api/health/route.ts`

The public response includes environment, version, uptime, memory values,
database latency, and active incident titles.

Recommended fix:

Keep a minimal public liveness endpoint and move detailed readiness/metrics to
an authenticated or network-restricted endpoint.

## Product, UX, and Documentation Gaps

### 15. Product claims exceed verified implementation

The current marketing and documentation language suggests complete multi-cloud
cost intelligence, universal security coverage, full Kubernetes operations,
guaranteed savings, enterprise identity, and production-ready completeness.

The implementation is broader than a prototype but still partial in several
of these areas. Unsupported or incomplete features should be labelled as
limited, beta, or planned.

### 16. Documentation is stale and contradictory

Relevant files include:

- `README.md`
- `PROJECT_DOCUMENTATION.md`
- `docs/REPOSITORY_AUDIT.md`
- `docs/FEATURE_MATRIX.md`
- `docs/IMPLEMENTATION_STATUS.md`

Some documents mark features complete while the current code still contains
scaffolds or partial behavior. The feature matrix should be regenerated from
current routes, gates, tests, and provider support.

## Recommended Fix Order

### Phase 1 - Protect tenant data and destructive actions

1. Fix IaC drift export scoping.
2. Fix approval state transitions and atomic execution.
3. Fix partial-sync stale deletion.
4. Implement real account deletion lifecycle.
5. Add two-tenant negative tests.

### Phase 2 - Restore data truth

1. Make GCP billing availability explicit.
2. Add currency-aware aggregation.
3. Require evidence for optimization recommendations.
4. Remove duplicate or mutually exclusive savings estimates.
5. Align plan limits and feature gates.

### Phase 3 - Production operations

1. Upgrade vulnerable dependencies.
2. Resolve production build completion.
3. Consolidate security headers.
4. Add distributed rate limiting.
5. Move cron processing to a worker or add distributed locks.
6. Separate public and internal health endpoints.

### Phase 4 - Product trust

1. Correct marketing claims.
2. Update documentation and feature matrix.
3. Run real AWS, Azure, GCP, Kubernetes, Stripe, SMTP, and Slack acceptance
   tests with scoped test credentials.
4. Complete authenticated browser journeys.
5. Publish only capabilities supported by current evidence.

## Final Assessment

Panoptes has a strong technical foundation and meaningful test coverage, but
it should not currently be described as a fully production-ready SaaS without
addressing the critical tenant-isolation issue, approval workflow mismatch,
false deletion success, partial-sync deletion risk, dependency vulnerabilities,
and operational multi-instance gaps.
