# Changelog

All notable changes to Panoptes are documented in this file.

Format: [Semantic Versioning](https://semver.org/)
Each phase corresponds to a planned milestone in `PANOPTES_BUILD_PLAN.md`.

---

| Phase | Milestone | Status |
| --- | --- | --- |
| 4 | Cost Intelligence | ✅ Complete |
| 5 | Savings Recommendations | ✅ Complete |
| 6 | Security Posture | ✅ Complete |
| 7 | Approval-Based Remediation | ✅ Complete |
| 8 | Executive Reports | ✅ Complete |
| 9 | AI Copilot | ✅ Complete |
| 10 | Kubernetes V2 | ✅ Complete |
| 11 | Billing & Commercial Readiness | ✅ Complete |
| 12 | Production Readiness | ✅ Complete |

## [Unreleased] — Phase 12: Production Readiness

### Added
- **`lib/logger.ts`** — structured JSON logger (NDJSON in prod, pretty-print in dev). Sensitive fields auto-redacted (password/token/credentials/kubeconfig/apiKey/secretKey etc.). `createRequestLogger()` for per-request `requestId` threading + `timer()` helper.
- **`api/billing/webhook/route.ts`** — Stripe webhook handler with HMAC-SHA256 (Web Crypto, no SDK). Handles subscription lifecycle + invoice events. 5-minute replay protection. Idempotent via `lastStripeEventId`.
- **`api/account/data/route.ts`** — GDPR: `GET` exports all personal data (user/org/cloud accounts/audit log — no secrets), `DELETE` initiates soft-deletion with 30-day grace period. Rate-limited + 2FA-gated. Audit-logged.
- **`docs/DEPLOYMENT_RUNBOOK.md`** — complete production deployment guide (bare metal, Docker, DB backup, rollback, env vars, post-deploy verification checklist).
- **`docs/INCIDENT_RESPONSE.md`** — on-call guide: severity levels, response workflow, common scenarios (breach, Stripe failures, slow DB, K8s), comms templates, post-mortem template.
- **`docs/ARCHITECTURE.md`** — full system architecture: stack, directory structure, security model, plan entitlement matrix, K8s provider layer, observability.
- **`__tests__/logger.test.ts`** — 11 logger pure-function tests (JSON output, field redaction, requestId threading, timer).

### Changed
- **`api/health/route.ts`** — upgraded to full production readiness check: DB latency thresholds, memory heap ratio, env var presence, active incident list, per-subsystem status, 200/206/503 response codes, `Cache-Control: max-age=10` header.

---

## [Unreleased] — Phase 11: Billing & Commercial Readiness

### Added
- **`lib/billing/entitlements.ts`** — server-side plan matrix (free/starter/growth/enterprise): feature sets, usage limits, `planHasFeature()`, `checkUsageLimit()`, `checkFeatureAccess()`, `getEffectiveTier()`, `getFeatureMap()`.
- **`api/billing/webhook/route.ts`** — Stripe webhook handler: HMAC-SHA256 verification (Web Crypto, no SDK), handles subscription created/updated/deleted + invoice payment succeeded/failed + trial_will_end. Idempotent via `lastStripeEventId`. 5-minute replay protection.
- **`__tests__/entitlements.test.ts`** — 50+ pure-function assertions across all entitlement helpers.

### Changed
- **`models/Subscription.ts`** — Upgraded to 4-tier schema (free/starter/growth/enterprise), added `trialEndsAt`, `lastStripeEventId` (webhook idempotency), `note`. Backwards-compat: old "pro" records still accepted.
- **`api/subscription/route.ts`** — Now returns full entitlement data: feature map, usage limits, current usage counts (accounts/resources/members), trial days remaining, effective tier.
- **`api/cloud-accounts/route.ts`** — POST now enforces `maxCloudAccounts` plan limit before creating. Returns 402 + upgrade message when at limit.

---

## [Unreleased] — Phase 10: Kubernetes V2

### Added
- **K2 — Events** (`lib/k8s/normalize.ts`): `K8sEventObject`, `NormalizedK8sEvent`, `detectCrashPattern()` (OOMKilled / CrashLoopBackOff / ImagePullBackOff / SchedulingFailure), `normalizeK8sEvent()`.
- **K3 — Metrics** (`lib/k8s/normalize.ts`): `parseQuantity()` (CPU millicores + memory Ki/Mi/Gi/M/G), `normalizeNodeMetrics()` (capacity warning ≥80%), `normalizePodMetrics()` (multi-container CPU+mem sum), `CAPACITY_WARNING_THRESHOLD`.
- **`GET /api/k8s-clusters/[id]/events`** — live events with ?namespace / ?type / ?since filters, Warning-first sort, 200-event cap, crash pattern tagging, rate-limited.
- **`GET /api/k8s-clusters/[id]/metrics`** — node + pod Metrics Server data; `metricsUnavailable: true` graceful state when Metrics Server absent; capacity warning summary.
- **`DELETE /api/k8s-clusters/[id]/pods/[ns]/[name]`** — K4 pod delete: admin-only, 2FA gate, reason required, rate-limited (5/min/cluster), audit-logged.
- **Provider** — `listEvents()`, `getMetrics()`, `deletePod()` added to both `LiveK8sProvider` and `MockK8sProvider`.
- **Tests** (`k8sNormalizeK2K3.test.ts`): 44 pure-function assertions (crash detection, event normalize, quantity parsing, node+pod metrics).

---

## [Unreleased] — Phase 9: AI Copilot

### Changed
- **`lib/ai/context.ts`** — enriched `AiContextData` + `renderContextText` + `buildContext` with 2 new data sources: open security findings (up to 10, severity-sorted) and cost savings opportunities (up to 8, savings-sorted). The LLM can now answer "What are our security risks?" and "What can we save?" from actual data.
- **`api/ai/query/route.ts`** — upgraded response from `{ answer }` to full **CopilotResponse**: `answer`, `confidence` (hedging-phrase heuristic), `dataSources` (per source type + count), `suggestedActions` (intent-matched, approval-required), `limitations` (sparse context warnings). Backwards-compatible.
- **`lib/api.ts`** — expanded `AiQueryResponse` to match full CopilotResponse shape (`AiDataSource`, `AiSuggestedAction`, `confidence`, `limitations`).

### Added
- **`api/ai/history/route.ts`** — `GET /api/ai/history`: paginated query log (last 20 by default, cursor via `?before=ISO`, max 50). Used by chat panel history view.
- **Sidebar**: "AI Copilot" nav item added (Sparkles icon).

### Fixed
- `aiContext.test.ts` — updated fixtures to include Phase 9 `securityFindings` + `savingsOpportunities` fields.

---

## [Unreleased] — Phase 8: Executive Reports

### Added
- **`lib/reports/executiveReport.ts`** — pure report builder: `computeSecurityScore` (penalty-based 0–100), `computeSecurityGrade` (A–F), `buildNextActions` (prioritized, capped at 6), `buildExecutiveReport` (full assembly), `buildExecutiveXmlSpreadsheet` (VIP XML Spreadsheet, multi-sheet with 5 sections).
- **`GET /api/reports/executive`** — aggregated executive summary from 7 parallel Mongo queries; org-scoped via orgCache; 60s cache.
- **`GET /api/reports/executive/export`** — streams VIP XML Spreadsheet; audit-logged.
- **`app/(dashboard)/executive/page.tsx`** — Executive Dashboard: 4 KPI cards, spend-by-provider bar, top cost drivers, security score donut, savings opportunities, prioritized next-actions grid.
- **Sidebar**: Added "Executive Report" (BarChart3) and "Action Requests" (ClipboardList) nav items.
- **Tests** (`executiveReport.test.ts`): 45 assertions covering score, grade, next-actions (sorting, cap, thresholds), and full report integration.

---

## [Unreleased] — Phase 7: Approval-Based Remediation

### Added
- **`ActionRequest` model** (`src/models/ActionRequest.ts`) — full approval lifecycle: `pending → approved/rejected → executing → completed/failed`. Org-scoped, audit-ready, no raw credentials in payload.
- **`lib/approval/engine.ts`** — pure business-logic library: state-machine validator (`isValidTransition`), role gates (`canApprove`, `canReject`, `canExecute`), risk classifier (`classifyRisk`), expected-effect builder (`buildExpectedEffect`), payload validator per action type, wire serializer.
- **`POST /api/action-requests`** — create an approval request; ownership-scoped, rate-limited (10/min), payload validated per action type, audit-logged.
- **`GET /api/action-requests`** — paginated list with status filter.
- **`PATCH /api/action-requests/[id]`** — approve/reject with role gate (admin-only approve; admin or requester can reject); state-machine enforced.
- **`POST /api/action-requests/[id]/execute`** — executes approved requests through provider SDK; 2FA gate for medium/high risk; optimistic Resource cache update; fully audit-logged.
- **Tests** (`approval.test.ts`): 65 assertions covering state machine, role gates, risk classification, expected-effect descriptions, payload validation, and wire serializer.

### Known Limitations (Phase 8 scope)
- `vm_resize`, `bucket_block_public`, `sg_revoke_rule` execute returns 501 — provider-SDK wiring planned in Phase 8.

---

## [Unreleased] — Phase 6: Security Posture

### Fixed (Critical)
- **`GET /api/security/export`**: Data leak patched — original `SecurityFinding.find({})` returned ALL organizations' findings to any authenticated user. Now scoped via `orgCache` + ownership filter. Added `format=csv|xml`, `status`, and `severity` query params. Capped at 10k rows.

### Added
- **`GET /api/security/summary`** — new lightweight endpoint for the dashboard security card: returns `totalOpen`, `bySeverity`, `byType`, `lastDetectedAt` in three parallel aggregations. 30s cache.
- **Tests** (`security.test.ts`): 52 new assertions covering all pure functions in `security/rules.ts` — port detection, CIDR/Azure world-source, spec matching, protocol gates, finding builders, convergence sweep.

### Improved
- **`GET /api/security/findings`**: Replaced raw `CloudAccount.find` with `getOrgAccountIds` from `orgCache`.
- **`PATCH /api/security/findings/[id]`**: Replaced live `CloudAccount.exists()` ownership check with `orgCache` lookup — faster and consistent.

---

## [Unreleased] — Phase 5: Savings Recommendations

### Added
- **`GET /api/optimization/recommendations/export`** — server-side CSV export of recommendations with same filters as list API; capped at 5k rows, never exposes `metadata`/`rawMeta`
- **`PATCH /api/optimization/recommendations/[id]`**: Extended to accept `status: "open"` — allows re-opening a dismissed or implemented recommendation; clears `dismissedAt`/`implementedAt` via `$unset`
- **Optimization page**: "Export CSV" anchor button in page header (applies current type + status filters to the export URL)
- **`updateStatus` handler**: Updated to accept `"open"` status with a "Recommendation re-opened" toast

### Fixed
- **`GET /api/optimization/summary`**: Replaced raw `CloudAccount.find + tenantScope` with `getOrgAccountIds` from `orgCache` — removes a redundant round-trip

---

## [Unreleased] — Phase 4: Cost Intelligence

### Added
- **`GET /api/billing/forecast`** — current-month spend projection using linear run-rate extrapolation; returns `projectedSpend`, `projectedDelta` vs previous month, and `confidence` tier (`low` < 7 days / `medium` 7–20 / `high` > 20)
- **`GET /api/billing/export`** — server-side CSV export of raw `CostRecord` data across last N months (1–24, default 6); capped at 50k rows
- **Billing page**: Forecast stat card showing projected month-end spend with confidence hint; server-side "Export CSV" anchor alongside the existing client-side summary report button
- **Tests** (`billing.test.ts`): 26 new assertions covering `round2`, `deltaPercent`, `monthKey`, `monthLabel`, `startOfCurrentMonth`, `monthStartAgo`, linear projection math, and CSV cell escaping

### Fixed
- **`GET /api/anomalies`**: Replaced raw `CloudAccount.find` with `getOrgAccountIds` from `orgCache` — eliminates a redundant MongoDB round-trip on every anomalies page visit

---

## [Unreleased] — Phase 3: Inventory and Sync

### Added
- **`Resource` model**: `publicIpAddress` field — stores the public/elastic IP for VM instances (was already returned by providers but dropped at sync layer)
- **Sync engine**: persists `publicIpAddress` from `NormalizedVM`; clears it via `$unset` when the provider no longer reports one; storage `$unset` includes `publicIpAddress`
- **`GET /api/resources`**: `publicIpAddress` field added to serialized response
- **`GET /api/resources/stats`** — new lightweight endpoint: aggregate VM/storage counts (total, running, stopped, error, stale) with optional provider filter
- **`GET /api/resources/export`** — new CSV export endpoint: applies same ownership+filter as the list API, capped at 10,000 rows, includes `publicIpAddress` and pipe-separated tags
- **ResourceTable**: "Export CSV" button in the filter bar for VM and storage views — passes current filters to the export endpoint
- **Tests**: 3 new `buildResourceUpserts` tests covering `publicIpAddress` store, `$unset`, and storage cleanup

---

## [Unreleased] — Phase 2: Cloud Connection Reliability

### Added
- **`CloudAccount` model**: `lastError` (sanitized failure message) and `lastErrorAt` (timestamp) fields — persisted on sync/test failure, cleared on success
- **`POST /api/cloud-accounts/[id]/test`** endpoint — on-demand connection test for existing accounts without running a full sync; updates status + lastError in DB; rate-limited (3/60s shared with sync)
- **Settings UI**: inline error detail under each account name when status is `error` or `reauth_required` — shows the last sanitized failure message in red
- **Settings UI**: "Test" button in the actions column for non-mock accounts — tests credentials with spinner feedback

### Changed
- **Sync engine** (`lib/sync/engine.ts`): on success now `$unset`s `lastError`/`lastErrorAt`; on failure now writes `lastError` (redacted) + `lastErrorAt` to the account document
- **`serializeAccount`** now includes `lastError` and `lastErrorAt` in the API response (safe to expose — already sanitized at write time)

---

## [Unreleased] — Phase 1: Product Foundation

### Fixed
- **TypeScript**: Replaced `apiPost` with `apiPostJSON` in `DeploymentTable.tsx` — the scale action was passing an object body where a string was expected (`TS2345`)
- **TypeScript**: Removed unsupported `headers` field from `patchNamespacedDeploymentScale` call in `k8s/provider.ts` — the K8s client-node SDK handles content-type internally for scale patches (`TS2353`)

### Added
- **Security headers** in `next.config.mjs`:
  - `Content-Security-Policy` — restricts script/style/font/image/connect sources
  - `X-Frame-Options: SAMEORIGIN` — clickjacking protection
  - `X-Content-Type-Options: nosniff` — MIME sniffing prevention
  - `Referrer-Policy: strict-origin-when-cross-origin` — privacy protection
  - `Permissions-Policy` — disables camera, microphone, geolocation, payment
- **Tenant isolation tests** (`src/lib/__tests__/tenantIsolation.test.ts`):
  - `tenantScope()` scoping correctness (16 assertions)
  - Cross-tenant data access prevention
  - Viewer RBAC gate enforcement across all HTTP methods
  - Member management authorization (owner/admin only)
  - Cross-org invariant: two sessions produce different scopes
- **Theme toggle** in Topbar — light/dark/system mode now visible in dashboard header
- **Documentation**:
  - `docs/REPOSITORY_AUDIT.md` — Phase 0 codebase audit
  - `docs/FEATURE_MATRIX.md` — feature status across all build plan modules
  - `docs/IMPLEMENTATION_STATUS.md` — phase progress tracker
  - `docs/LOCAL_SETUP.md` — developer setup guide
  - `CHANGELOG.md` — this file

### Changed
- `ThemeToggle.tsx` — button height normalized from `h-11` to `h-9` to match Topbar height

---

## Phase 0 — Repository Audit (2026-09-18)

### Added
- Complete audit of existing codebase
- Identified 20 database models, 24 API route groups, 4 cloud provider adapters
- Confirmed 355 tests passing across 24 test files
- Documented all pre-existing TypeScript errors

---

*Older changes pre-date this CHANGELOG. See git history for prior work.*
