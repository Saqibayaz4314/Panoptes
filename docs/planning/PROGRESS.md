# Panoptes — Feature Progress Tracker

**Purpose:** the single file to resume development after an interruption. It records which
features are done, what is in progress (down to the sub-task), and what is pending next.

**Rule:** update this file after EVERY completed sub-task. Never leave it stale.

**Last updated:** 2026-10-25 (FEATURE 4 DONE — CLI extended to 140 commands covering F4-F8)

---

## Status at a glance

| Feature | State |
| --- | --- |
| Feature 5 — Recommendation snooze / risk acceptance | ✅ Done (2026-10-24) |
| Feature 6 — Approval-based remediation (resize, bucket, SG + dry-run + evidence) | ✅ Done (2026-10-24) |
| Feature 7 — Kubernetes rollout & rollback | ✅ Done (2026-10-25) |
| Feature 8 — Team & organization management | ✅ Done (2026-10-25) |
| Feature 4 — Reports: PDF, scheduled email, share links | ✅ Done (2026-10-25) |

---

## Feature 6 — DONE ✅ (2026-10-24)

- [x] f6-01 — Provider interface: `resizeVM`, `blockBucketPublicAccess`, `revokeSecurityGroupRule` + aws/azure/gcp/mock impls
- [x] f6-02 — Read-only `previewRemediation()` → `ActionPreview` (current state, changes, rollback guidance)
- [x] f6-03 — Execute route dispatch + before/after evidence + rollbackGuidance stored on result
- [x] f6-04 — Dry-run endpoint + tests (engine, providers, route)

Files: `src/lib/providers/{types,aws,azure,gcp,mock}.ts`,
`src/app/api/action-requests/[id]/{execute,dry-run}/route.ts`,
`src/lib/__tests__/{awsProvider,mock}.test.ts`. Verified: tsc clean, lint clean, 981/981 tests.

---

## Feature 7 — DONE ✅ (2026-10-25)

- [x] f7-01 — K8s provider rollout methods in `src/lib/k8s/provider.ts`:
  `getDeploymentRolloutHistory` / `rollbackDeployment` / `restartDeployment`.
  Live = `readNamespacedDeployment` + `listNamespacedReplicaSet` (ownerReferences filter,
  revision annotation, newest-first) + `patchNamespacedDeployment` (rollback = previous
  revision's pod template with `pod-template-hash` nulled; restart = `restartedAt`
  annotation). Mock = seeded deterministic revision store on globalThis
  (`__panoptesMockK8sDeployments`), rollback appends a NEW revision (kubectl semantics).
- [x] f7-02 — `ActionRequest`: `k8s_rollback` + `k8s_restart_deployment` action types,
  `clusterId` field added (cloudAccountId now optional), `{ organizationId, clusterId }`
  index. Engine: risk map (rollback=high, restart=medium), `buildExpectedEffect`,
  `validatePayload`, `serializeActionRequest` (cloudAccountId/clusterId).
- [x] f7-03 — Routes:
  - ✅ `POST /api/action-requests/[id]/execute` — k8s dispatch branch (K8sCluster lookup,
    `kubernetes` feature gate, before/after rollout-status evidence, rollback outcome in result)
  - ✅ `GET /api/k8s-clusters/[id]/deployments/[ns]/[name]/rollout` — history (read-only)
  - ✅ `POST .../rollback` — creates pending `k8s_rollback` ActionRequest (approval flow)
  - ✅ `POST .../restart` — creates pending `k8s_restart_deployment` ActionRequest
  - ✅ dry-run route k8s branch (synthesized preview, early return so k8s requests skip the
    CloudAccount lookup) + `ActionPreview.actionType` widened to `string`
- [x] f7-04 — Tests: `src/lib/__tests__/k8sRollout.test.ts` (12 tests: mock rollout
  history/rollback/restart + engine k8s action types). Verified: tsc clean, lint clean,
  993/993 tests (55 files).

---

## Feature 8 — DONE ✅ (2026-10-25)

- [x] f8-01 — `OrgMembership` model (unique `{userId, organizationId}` index) +
  `src/lib/memberships.ts` (`ensureMembership` upsert). Wired into register (both
  paths, with rollback on failure), Google auto-register in `auth.ts`, invitations
  (member count + already-member check), users GET (list via memberships) and users
  PATCH (org-relative role via membership; User doc synced only when org is active).
  Migration: `npm run migrate-add-memberships` backfills rows for existing users.
  Tests: `register.route.test.ts` + `users.routes.test.ts` (12 tests).
  Verified: tsc clean, lint clean, 1005/1005 tests (57 files).
- [x] f8-02 — `GET /api/organizations` (member orgs + isActive flag) +
  `POST /api/organizations/switch` (membership check, User doc sync, audit) +
  `POST /api/invitations/accept` (authenticated invite acceptance for EXISTING
  users: email match, maxMembers plan limit, consumes invite). Tests:
  `organizations.routes.test.ts` (10 tests). Verified: tsc/lint clean, 1015/1015 tests.
- [x] f8-03 — Ownership transfer + org deletion:
  - ✅ `src/lib/organizations.ts` — `transferOrganizationOwnership` (membership-row
    role swap, then active-User-doc sync, then `ownerId`) +
    `deleteOrganizationWithCascade` (transitive deletes ordered by foreign ids,
    then org-scoped deleteMany across 18 collections, then member re-homing to the
    oldest remaining org or a minted personal org with a FREE subscription) +
    `reassignOrphanedMembers`.
  - ✅ `POST /api/organizations/transfer-ownership` (owner-only, 2FA via
    `x-2fa-code` header, rate-limited, target-membership 404) and
    `DELETE /api/organizations` (owner-only, 2FA, rate-limited, cascade summary).
  - Tests: `orgLifecycle.test.ts` (6) + `transferAndDelete.routes.test.ts` (6).
    Fixed a real lib bug the tests caught (`return { previousOwnerId, newOwnerId }`
    with no `newOwnerId` in scope → `newOwnerId: newOwnerUserId`).
  - Verified: tsc/lint clean, 1027/1027 tests (60 files).
- [x] f8-04 — Session tracking:
  - ✅ `src/models/UserSession.ts` — one row per sign-in (userId, unique
    sessionId, sessionVersion snapshot, userAgent, ip, lastSeenAt, revokedAt).
  - ✅ `src/lib/sessionStore.ts` — `isSessionRowValid`, debounced `touchSessionRow`,
    `revokeAllUserSessions`, `revokeSessionBySid`.
  - ✅ `auth.ts` — jwt callback mints `sid`/`sv` + the row; session callback
    validates EVERY request against the row (revoked/missing/stale version →
    invalid) and exposes `session.user.sessionId`; signOut event revokes the row;
    legacy pre-tracking JWTs grandfathered until expiry. `User.sessionVersion`
    field added; credentials + Google flows snapshot it.
  - ✅ Routes: `GET /api/sessions` (list + current flag), `DELETE /api/sessions/[id]`
    (own-only revoke), `POST /api/sessions/sign-out-everywhere` (bump version + revoke
    all rows). `SessionUser.sessionId` exposed via requireSession.
  - Tests: `sessionStore.test.ts` (9) + `sessions.routes.test.ts` (8); patched
    tenantIsolation/session tests for the new SessionUser field.
  - Verified: tsc/lint clean, 1044/1044 tests (62 files).
- [x] f8-05 — Invitation resend/recovery:
  - ✅ `Invitation.lastEmailedAt` field; POST create now returns
    `{ invitation, emailSent, emailConfigured }` so the UI can offer the
    copy-link recovery path when SMTP is unset.
  - ✅ `POST /api/invitations/[id]/resend` — owner/admin, org-scoped,
    rate-limited; renews EXPIRED invites (fresh expiresAt, same token) and
    returns the invite link when email is not configured.
  - Tests: `invitationsResend.routes.test.ts` (7 tests).
  - Verified: tsc/lint clean, 1051/1051 tests (63 files).

---

## Feature 4 — DONE ✅ (2026-10-25)

- [x] f4-01 — `src/lib/reports/assembleExecutiveReport.ts` — the 7 parallel
  org-scoped queries + all aggregation (spend totals, MoM delta, run-rate
  projection, top drivers, savings grouping, security score) extracted from
  the executive + export routes into ONE shared service (`now` injectable for
  tests). Both routes now delegate; export keeps audit + XML + shared `now`.
  Tests: `assembleExecutiveReport.test.ts` (4 tests).
  Verified: tsc/lint clean, 1055/1055 tests (64 files).
- [x] f4-02 — Zero-dependency PDF writer + `/api/reports/executive/pdf` route:
  - ✅ `src/lib/reports/pdfWriter.ts` — PDF 1.4 writer (A4, base-14 Helvetica
    fonts, Flate-compressed streams via node:zlib, multi-page, dynamic object
    numbering + xref offsets, `escapePdfText` for literal strings). Fixed a real
    xref bug the tests caught: `defs.push(a, b, c)` adds each argument as a
    separate entry → phantom offsets + wrong `/Size`; now one concatenated
    buffer per object.
  - ✅ `src/lib/reports/executivePdf.ts` — `buildExecutivePdf(report)` layout:
    header band, section banners, key/value rows, column tables,
    auto-pagination via `ensure()`.
  - ✅ `GET /api/reports/executive/pdf` — `executive_reports` gate, shared
    `assembleExecutiveReport`, audit `executive_report_exported` format pdf,
    `application/pdf` attachment. Body via `new Uint8Array(pdf)` (Buffer is not
    a valid BodyInit under the project's TS lib).
  - Tests: `pdfWriter.test.ts` (5), `executivePdf.test.ts` (2),
    `pdf.route.test.ts` (2).
  - Verified: tsc/lint clean, 1064/1064 tests (67 files).
- [x] f4-03 — ScheduledReport model + CRUD routes + delivery history + send-now:
  - ✅ `src/models/ScheduledReport.ts` (weekly/monthly, dayOfWeek/dayOfMonth,
    recipients ≤ 5, includePdf, enabled, nextRunAt, lastRunAt) +
    `src/models/ScheduledReportDelivery.ts` (sent/failed/skipped, 90-day TTL).
  - ✅ `src/lib/reports/schedule.ts` — pure `computeNextRunAt` (08:00 UTC,
    weekly day-of-week / monthly day 1–28) + `formatScheduleCadence`.
  - ✅ `src/lib/reports/scheduledDelivery.ts` — `sendScheduledReportNow`
    (assemble → PDF → email w/ attachment → delivery row → advance nextRunAt;
    skipped when SMTP unset, failed without throwing) + text/HTML email builders.
  - ✅ `src/lib/notify/email.ts` — `NotifyEmail.attachments` (nodemailer shape).
  - ✅ Routes: `GET/POST /api/reports/scheduled`, `PATCH/DELETE .../[id]`
    (re-baselines nextRunAt on cadence change or re-enable), `GET .../[id]/deliveries`,
    `POST .../[id]/send-now` (rate-limited). All gated `scheduled_reports`, member+ write.
  - Tests: `scheduledReport.test.ts` (11) + `scheduledReports.routes.test.ts` (13).
  - Verified: tsc/lint clean, 1088/1088 tests (69 files).
- [x] f4-04 — Cron job for due scheduled reports:
  - ✅ `processDueScheduledReports` in `src/lib/reports/scheduledDelivery.ts` —
    picks due schedules (enabled + nextRunAt ≤ now, batch 25), CLAIMS each with
    a conditional findOneAndUpdate (advance nextRunAt only while still due →
    overlapping cron instances can't double-send), then sends through the same
    `sendScheduledReportNow` path. Per-schedule errors logged + counted, never
    wedge the queue.
  - ✅ Registered in `src/lib/sync/scheduler.ts` (every minute).
  - Tests: `processDueScheduledReports` block in `scheduledReport.test.ts` (4).
  - Verified: tsc/lint clean, 1092/1092 tests (69 files).
- [x] f4-05 — Shareable read-only links with expiry + branding:
  - ✅ `src/models/ReportShareLink.ts` — opaque token (unique), name, createdBy,
    expiresAt, revokedAt (soft revoke), org-level `accentColor` branding
    snapshot (#RRGGBB). TTL constants: default 7 days, max 30.
  - ✅ `GET/POST /api/reports/share-links` — list (newest-first, public URLs)
    + create (zod: name 1-80, expiresInDays 1-30, accentColor hex; token =
    `randomBytes(32).toString("base64url")`; audit `report_share_link_created`).
  - ✅ `DELETE /api/reports/share-links/[id]` — soft revoke, idempotent
    (`wasRevoked` captured BEFORE setting revokedAt), audit
    `report_share_link_revoked`.
  - ✅ `GET /api/reports/shared/[token]` — PUBLIC (no session): the URL is the
    credential. Lookup `{token, revokedAt: null, expiresAt: {$gt: now}}`;
    one 404 for missing/revoked/expired (no existence oracle); responds
    `{report, branding: {orgName, accentColor}}` — never leaks organizationId;
    per-IP rate limit (30/min) + `no-store`/`X-Robots-Tag: noindex` headers.
  - Tests: `shareLinks.routes.test.ts` (12 tests, all four endpoints).
  - Verified: tsc/lint clean, 1104/1104 tests (70 files).
- [x] f4-06 — Tests — pdf writer (`pdfWriter.test.ts` 5, `executivePdf.test.ts` 2),
  scheduled logic (`scheduledReport.test.ts` 15 incl. cron claims,
  `scheduledReports.routes.test.ts` 13) and share links (12) all green. ✅

---

## CLI — F4-F8 command coverage ✅ (2026-10-25)

Backend features F4-F8 now exposed through `pnpt` (packages/cli):

- [x] Reports (10): `reports pdf` (download), `reports scheduled list/create/update/
  delete/deliveries/send-now`, `reports share-links list/create/revoke`
- [x] Approvals (1): `approvals dry-run` (preview without mutation, confirm: false)
- [x] K8s (3): `k8s deployments rollout/rollback/restart` (approval-flow based,
  no CLI 2FA — the execute step carries the 2FA gate)
- [x] Org + sessions (8): `orgs list/switch/transfer/delete`, `sessions
  list/revoke/sign-out-everywhere`, `invitations resend`
- [x] Contracts: new `buildRequest` assertions in contracts.test.mjs (rollback
  path, orgs switch body, scheduled recipients list-split, share-links TTL
  number, dry-run confirm:false, sessions revoke path)
- [x] Docs: packages/cli/README.md (groups table + 118→140 count, multi-org
  claim removed) + panoptes-cli.md count updated.
- Verified: CLI `tsc` build + all 12 node --test files green; root suite
  1104/1104 unchanged. Total COMMANDS = 140.

---

## How to verify / resume

```powershell
npx tsc --noEmit -p tsconfig.json   # typecheck
npm run lint                        # next lint (NOT eslint on single files — path-ignore warnings)
npm test                            # vitest (1104/1104 after f4-06)
```

Conventions to remember:
- `@kubernetes/client-node` 1.4.0: use OBJECT-STYLE named-param calls
  (`apps.readNamespacedDeployment({ name, namespace })`) — the public API is
  `ObjectParamAPI` (see `node_modules/@kubernetes/client-node/dist/gen/types/ObjectParamAPI.d.ts`).
- vitest does NOT use globals — `import { describe, expect, it, vi } from "vitest"`.
- Mock state must live on `globalThis` (survives Next.js dev hot-reload):
  `__panoptesMockK8sPods`, `__panoptesMockK8sDeployments`, `panoptesMockStore`.
- Tenancy: every query scoped by `session.organizationId`; k8s clusters in `k8sClusters`
  collection (NOT cloudAccounts — `provider: "k8s"` is only a resource tag).
- Approval flow: create → pending → admin approve → execute route (2FA on high/medium risk).
- Production URLs only in public docs; keep the demo account; user pushes to Vercel themselves.
