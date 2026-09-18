# Changelog

All notable changes to Panoptes are documented in this file.

Format: [Semantic Versioning](https://semver.org/)
Each phase corresponds to a planned milestone in `PANOPTES_BUILD_PLAN.md`.

---

| Phase | Milestone | Status |
| --- | --- | --- |
| 4 | Cost Intelligence | ✅ Complete |
| 5 | Savings Recommendations | ✅ Complete |
| 6 | Security Posture | 🔜 Next |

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
