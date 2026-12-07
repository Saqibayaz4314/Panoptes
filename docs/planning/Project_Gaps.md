# Panoptes — Project Gaps Audit

**Original audit date:** 2026-10-25
**Updated:** 2026-11-11 (Post deep-audit by senior developer — applied fixes noted)

## Scope

This report records confirmed gaps from deep source code review. Some fixes have been applied since the original audit.

Validation at original audit:
- TypeScript typecheck: passed
- ESLint: passed
- Tests: 53 files, 953 tests passed
- Production build: unverified (did not complete within window)
- npm audit: 1 critical, 13 high, 10 moderate vulnerabilities

## Priority Summary

| Priority | Area | Main Risk | Fixed? |
|---|---|---|---|
| **Critical** | IaC drift export | Cross-tenant data disclosure | ✅ Fixed 2026-11-11 |
| **Critical** | Account deletion model | False success without actual data persistence | ✅ Schema fixed; purge worker still missing |
| **High** | Approval `approvedBy` on rejections | Semantically wrong, misleads audit log | ❌ Pending |
| **High** | CSP not enforced | Zero XSS protection in all deployments | ❌ Pending |
| **High** | `unsafe-eval` in production CSP | Nullifies any CSP even if enforced | ❌ Pending |
| **High** | Cloud sync | Partial provider failure — stale deletion protection now exists via `sweepableResourceTypes()` | ✅ Already handled |
| **High** | Dependencies | Known vulnerable packages in dependency tree | ❌ Pending |
| **High** | Rate limiter | In-memory, bypassed by multiple replicas | ❌ Pending |
| **High** | Cron jobs | Run on every replica — duplicate emails, syncs, VM schedules | ❌ Pending |
| **Medium** | GCP billing | Returns $0 silently instead of "unavailable" | ❌ Pending |
| **Medium** | Optimization | No utilization evidence; no observation window; overlapping recommendations | ❌ Pending |
| **Medium** | Entitlements | Invitation acceptance doesn't re-check member cap | ❌ Pending |
| **Medium** | Health endpoint | Leaks operational details publicly (unauthenticated) | ❌ Pending |
| **Medium** | Account deletion purge | No background worker executes actual deletion | ❌ Pending |
| **Medium** | Role JWT invalidation | Demoted user retains old role for up to 30 days | ❌ Pending |

---

## Detailed Findings

### 1. ✅ FIXED — IaC Drift Export: Cross-Tenant Data Disclosure

**File:** `src/app/api/iac-drift/export/route.ts`
**Fixed:** 2026-11-11

**Original bug:**
```ts
// No organizationId filter — returned ALL tenants' drift data
const findings = await DriftFinding.find({}).sort({ detectedAt: -1 }).lean();
```

**Applied fix:**
```ts
// Now correctly scoped to the requesting org's cloud accounts
const orgAccounts = await CloudAccount.find({ organizationId: session.organizationId }).select("_id").lean();
const orgAccountIds = orgAccounts.map(a => a._id);
const findings = await DriftFinding.find({ cloudAccountId: { $in: orgAccountIds } }).sort({ detectedAt: -1 }).lean();
```

**Still needed:**
- Negative two-org API test to guard against regression
- Audit other export routes for the same pattern (`/api/billing/export`, `/api/audit-logs/export`, `/api/billing/forecast`)

---

### 2. ✅ SCHEMA FIXED / ❌ PURGE WORKER STILL MISSING — Account Deletion

**Files:** `src/app/api/account/data/route.ts`, `src/models/User.ts`, `src/models/Organization.ts`
**Schema fixed:** 2026-11-11

**Original bug:** DELETE endpoint wrote `deletionScheduledAt` and `deletionReason` to User and Organization, but neither schema defined these fields. With Mongoose strict mode, writes were silently dropped. API returned `{ success: true }` with a date that was never persisted.

**Applied fix:** Added `deletionScheduledAt` (Date, indexed) and `deletionReason` (String) to both User and Organization schemas.

**Still needed:**
1. Background purge worker that queries `{ deletionScheduledAt: { $lte: new Date() } }` and cascades deletion
2. Cascade: CloudAccounts → Resources, CostRecords, Alerts, SecurityFindings, DriftFindings, ActionRequests, etc.
3. Cancellation endpoint (allow user to cancel during 30-day grace period)
4. Owner/admin authorization guard for org-scope deletion
5. End-to-end deletion + purge tests

---

### 3. ❌ PENDING — `approvedBy` Set on Rejections

**File:** `src/app/api/action-requests/[id]/route.ts` (line ~127)

**Bug:**
```ts
// approvedBy is set regardless of whether newStatus is "approved" or "rejected"
{ $set: { status: newStatus, approvedBy: session.userId, ... } }
```

**Fix needed:**
```ts
{
  $set: {
    status: newStatus,
    ...(newStatus === "approved" ? { approvedBy: session.userId } : {}),
    reviewedAt: new Date(),
    updatedAt: new Date(),
    reviewNote: reviewNote ?? "",
  }
}
```

**Impact:** Audit log and UI `actionPermissions()` read `doc.approvedBy` — having it set on rejected requests misleads both.

---

### 4. ❌ PENDING — Approval `canExecute()` Too Permissive

**File:** `src/lib/approval/engine.ts`

```ts
export function canExecute(actorRole: string): boolean {
  return ["owner", "admin", "member"].includes(actorRole);
}
```

Any `member` can execute high-risk approved actions (vm_resize, bucket_block_public, sg_revoke_rule). The approval step requires owner/admin, but execution does not. Should require owner/admin for high-risk action types.

---

### 5. ✅ FIXED — CSP Enforcement

**Files:** `src/middleware.ts`, `next.config.mjs`

Previously two CSP implementations existed (`middleware.ts` report-only unless `CSP_ENFORCE=true`; `next.config.mjs` static headers with `'unsafe-inline' 'unsafe-eval'`). **Fixed 2026-11-11:** single nonce-based `'strict-dynamic'` policy in `middleware.ts`, **enforced by default** (`CSP_ENFORCE=false` switches to report-only diagnostics), static `next.config.mjs` CSP removed, `'unsafe-eval'` present in development builds only. Browser-verified in a production build with zero violations.

---

### 6. ✅ ALREADY HANDLED — Partial Cloud Sync Stale Deletion

**Files:** `src/lib/providers/collectionHealth.ts`, `src/lib/sync/engine.ts`

**Original concern:** AWS adapter returning empty list when region fails → stale sweep deletes valid resources.

**Current state:** `sweepableResourceTypes(collectionIssues, skipped)` already protects against this:
```ts
// Skips sweep when any region/scope had an issue
if (skippedByPlan > 0 || issues.some(i => i.scope === "inventory")) return [];
// Only sweeps VM type if no VM collection issues
if (!issues.some(i => i.scope === "vms")) types.push("vm");
```

This was fixed in a previous version. The original gap audit document was based on an older version.

**Still recommended:** Provider fault-injection tests to verify this protection.

---

### 7. ❌ PENDING — Dependency Vulnerabilities Non-Blocking

`npm audit` as of 2026-10-25:
- 1 critical vulnerability
- 13 high vulnerabilities
- 10 moderate vulnerabilities

Affected packages: `next`, `@azure/identity`, `@azure/msal-node`, `zod` (memory exhaustion), `nodemailer`, `postcss`, `next-auth`.

`.github/workflows/ci.yml` audit job uses `continue-on-error: true` — pipeline stays green with critical vulnerabilities.

**Fix needed:**
1. Upgrade `next` to 15+ (breaking change — test thoroughly)
2. Upgrade `@azure/identity` and Azure SDK packages
3. Upgrade `zod` (memory exhaustion advisory — currently in production)
4. Remove `continue-on-error: true` or document time-bounded exception with owner

---

### 8. ❌ PENDING — In-Memory Rate Limiter Not Multi-Replica Safe

**File:** `src/lib/rateLimit.ts`

Counters stored in `globalThis` Map. Multiple containers have independent counters, all reset after restart.

**Impact:** Login brute-force, 2FA brute-force, GDPR export rate limits all bypassed with 2+ replicas.

**Fix:** Redis or another shared store for all rate limit buckets. The existing `rateLimit(key, max, windowMs)` interface is clean — only the backing store needs to change.

---

### 9. ❌ PENDING — Cron Jobs Run on Every Replica

**Files:** `src/instrumentation.ts`, `src/lib/sync/scheduler.ts`

`globalThis` guard prevents duplicate registration in one process only. With 2+ replicas:
- `runTrialLifecycle()`: sends 2× "3 days left" emails to customers
- `syncAll()`: double cloud API calls, double cost
- `processDueSchedules()`: VM start/stop executed twice
- `scanAllAccounts()`: double security scans

Note: `processDueDeliveries()` (webhook/Slack retry) **does** have lease-based idempotency and is safe.

**Fix:** Distributed lock (Redis/MongoDB TTL-based) around each job, or move to external scheduler.

---

### 10. ❌ PENDING — GCP Billing Shows $0 Instead of "Unavailable"

**File:** `src/lib/providers/gcp.ts`

GCP billing requires BigQuery export configuration. When absent, provider returns `[]`. Sync engine treats this as "GCP = $0 spend". Dashboard shows $0 without any warning.

**Fix:** When `listCosts()` returns `[]` and no billing export is configured, emit a `CollectionIssue` with `scope: "costs"` and `code: "billing_export_not_configured"`. UI should show "GCP billing data unavailable" instead of $0.

---

### 11. ❌ PENDING — Optimization: No Evidence, No Observation Window

**Files:** `src/lib/optimization/idleDetector.ts`, `src/lib/optimization/rightSizer.ts`

- No minimum resource age before idle recommendation (new VMs can be flagged immediately)
- No CPU/memory utilization data — estimates based on status + instance type only
- Stop + resize recommendations can overlap for the same VM (mutually exclusive actions)

**Fix:**
1. Add `minAgeHours: 72` guard before idle recommendation
2. Add utilization data collection or clearly label "no utilization data"
3. Deduplicate: if a VM already has a stop recommendation, don't also add resize

---

### 12. ❌ PENDING — Health Endpoint Exposes Operational Details

**File:** `src/app/api/health/route.ts`

Public unauthenticated endpoint returns: environment, uptime, memory heap/RSS ratios, DB latency, active incident titles, `envVarsPresent` check results.

Cached `public, max-age=10` — CDN serves to anyone globally.

**Fix:**
- Keep `GET /api/health` as minimal liveness probe: `{ status: "ok" }` with 200/503
- Move detailed metrics to `GET /api/health/detail` requiring authentication

---

### 13. ❌ PENDING — Invitation Member Cap Not Checked on Acceptance

**File:** `src/app/api/organizations/invitations/[token]/accept/route.ts` (inferred)

Plan `maxMembers` limit is checked when creating invitations, but pending invitations don't count. When accepted, the member count is verified but after the user is added. A Free plan org (1 member limit) can have 50 outstanding invitations and all be accepted simultaneously, bypassing the limit.

**Fix:** Check `currentMembers + pendingInvitations < maxMembers` on invite creation AND re-check `currentMembers < maxMembers` atomically before adding on acceptance.

---

### 14. ❌ PENDING — Role Change Doesn't Invalidate JWT

**Files:** `src/models/User.ts`, `src/lib/auth.ts`, `src/app/api/organizations/members/[userId]/route.ts`

User `role` and `organizationId` are baked into the JWT at login. `sessionVersion` exists for "sign out everywhere" but is not bumped when a user's role changes.

**Impact:** An admin demoted to `viewer` retains full write access for up to ~30 days (JWT expiry).

**Fix:** Bump `sessionVersion` whenever a user's role changes, forcing re-login.

---

## Recommended Fix Order

### Phase 1 — Protect Data & Destroy False Guarantees
1. ✅ Fix IaC drift export scoping ← **Done 2026-11-11**
2. ✅ Add deletion fields to User + Organization schemas ← **Done 2026-11-11**
3. ❌ Implement account deletion purge worker + cascade
4. ❌ Fix `approvedBy` on rejection (PATCH route)
5. ❌ Restrict `canExecute()` to owner/admin for high-risk
6. ❌ Bump sessionVersion on role change

### Phase 2 — Fix Security Headers
7. ✅ Enforce CSP by default (single nonce-based policy in middleware) ← **Done 2026-11-11**
8. ✅ Remove `'unsafe-eval'` from `next.config.mjs` (static CSP removed; eval dev-only) ← **Done 2026-11-11**
9. ✅ Consolidate to one CSP implementation ← **Done 2026-11-11**

### Phase 3 — Fix Multi-Instance Operations
10. ❌ Replace in-memory rate limiter with Redis
11. ❌ Add distributed locking to cron jobs
12. ❌ Split health endpoint (public liveness only)
13. ❌ Check member cap on invitation acceptance

### Phase 4 — Data Truth
14. ❌ GCP billing: show "unavailable" instead of $0
15. ❌ Add minimum observation window to idle detector
16. ❌ Deduplicate overlapping optimization recommendations
17. ❌ Label savings as "estimated potential" (not guaranteed)

### Phase 5 — Supply Chain
18. ❌ Upgrade vulnerable dependencies
19. ❌ Make CI audit blocking (remove `continue-on-error: true`)
20. ❌ Remove `ignoreDuringBuilds: true` from next.config.mjs
21. ❌ Wrap cron registration in try/catch (server startup resilience)

### Phase 6 — Product Trust
22. ❌ Run real AWS, Azure, GCP, DigitalOcean, Hetzner, Linode, Kubernetes, Stripe, SMTP acceptance tests
23. ❌ Audit all export routes for org scoping (billing/export, audit-logs/export)
24. ❌ Complete GDPR data export (all collections, not capped at 500)
25. ❌ Implement account deletion cancellation endpoint

---

## Final Assessment

Panoptes has a strong technical foundation with meaningful test coverage (953 tests), well-designed state machines, comprehensive audit logging, and good tenant isolation on most routes.

**It should not be presented as production-ready until:**
1. The critical security fixes above are applied and verified
2. At least one successful end-to-end test of Stripe, SMTP, and real cloud accounts
3. The multi-instance operational gaps (rate limiter, cron duplication) are addressed
4. The account deletion purge worker is implemented

The project is suitable for **demo and development use**, and the foundation is solid enough for continued feature development.
