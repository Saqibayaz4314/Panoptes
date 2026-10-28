# Panoptes — security fixes and remaining implementation plan

> Later on 27 October: the GCP Standard/Detailed BigQuery billing-export importer was implemented. Its configuration, limits and acceptance status are in [GCP billing setup](GCP_BILLING_SETUP.md). Earlier references below to missing GCP ingestion describe the pre-implementation checkpoint; real GCP account verification remains pending.

Date: **27 October 2026**. Correct project: **D:/client/Panoptes**, branch **master**, base `f6fe87b` plus existing uncommitted feature work. The current Operations Atlas UI and advanced cloud/Kubernetes work were preserved. This checkpoint does not represent a deployment or a claim that every product gap is closed.

## Completed in this batch

- [x] Owners and admins can approve another user's request; neither can self-approve. Owners can execute approved requests. Member withdrawal is limited to their own pending requests.
- [x] Review updates compare the current status/timestamp before writing, so a competing reviewer cannot overwrite an execution claim.
- [x] Execution atomically claims an approved request once. The completion write must own the claim. Existing self-approved requests cannot execute.
- [x] VM/storage creation binds the selected resource, account, provider, external ID and region. Execution and previews re-check the organization-owned target. Payloads reject extra fields, invalid types/ports and Kubernetes path traversal.
- [x] Kubernetes previews check feature access and cluster ownership. Existing cloud and Kubernetes execution branches remain available.
- [x] An uncertain provider result remains held in `executing` with reconciliation information; it cannot be replayed. Provider acknowledgement is distinguished from observed workload health. Automatic reconciliation is still pending.
- [x] Repaired Approvals page uses actual server IDs/status/risk, server-side filters/pagination and per-record permissions. Approve/reject use PATCH; Execute is a separate confirmed operation. Preview, evidence and enabled 2FA are available in the page.
- [x] All approved writes, including VM start, challenge an enabled authenticator.
- [x] TOTP consumes the actual matching time counter atomically across action, enrollment confirmation and disable. A lost write or unavailable persistence cannot authorize an action. Enrollment cannot overwrite a concurrently enabled secret.
- [x] Password changes and resets increment the user's session version in the same write as the password update. Tracked and legacy version-zero tokens are invalidated. Reset tokens cannot win twice under concurrent requests.
- [x] Session lookup binds the session ID to its user; database failure denies access instead of trusting a stale token role.
- [x] Removed fabricated `idleDays: 7` and continuous-running claims. New savings candidates disclose unknown duration, unmeasured utilization, low confidence, the observation time and static pricing assumptions. Invalid/future timestamps are ignored.
- [x] Public `/docs`, the feature matrix, implementation status and CLI session notes describe the new behavior and remaining limits.
- [x] Reworked public documentation as a hosted SaaS customer guide: removed repository/local-server/seed/worker/environment setup, moved CLI build guidance to internal maintainer notes, and aligned public CLI examples with the inspected npm 0.1.1 release. Newer unpublished command groups are no longer presented as customer-installable.

## How to use the repaired approval flow

1. Sync the cloud account and select the correct resource. Create a request from a recommendation or the CLI/API with a clear reason.
2. Open **Approvals**, inspect target parameters and select **Preview**. A network change can remove a whole matching rule; inspect its complete effect.
3. Another owner/admin selects **Approve** and optionally leaves a review note. A solo owner needs an authorized teammate; there is no self-approval exception.
4. An owner/admin/member selects **Execute approved action**, confirms the target, and supplies a fresh code if 2FA is enabled. Approval itself sends no provider write.
5. Read execution evidence and sync inventory to verify the resulting state. `completed` means the provider call was acknowledged, not that a Kubernetes rollout is healthy or finished.
6. If the request remains `executing` or says the outcome is unconfirmed, inspect the provider and contact the operator before taking another action. Do not create duplicates as a blind retry. Operator reconciliation/settlement tooling remains a separate task.

Older unbound or self-approved requests must be rejected and recreated. Direct VM controls and saved schedules retain their separate authorization paths; this batch does not make the approval queue mandatory for every write.

After using an authenticator code, wait for the next code before another protected action. After changing/resetting a password, sign in again on every device. For older sessions absent from the session list, use sign-out-everywhere.

Run a new optimization scan to refresh previously stored recommendation text/metadata. The fixed detector still produces review candidates, not measured CPU/traffic evidence or realized savings.

## Verification and evidence

Final verification passed: **1,130 tests across 74 files**, TypeScript, full-source ESLint using the repository configuration, the CLI build plus **12 CLI tests**, and the **Next.js production build (exit code 0)**. No deployment is implied by these results. Next's configured build skips its integrated lint step; the separate full-source ESLint check passed. Authenticated-route static-probe messages appear in the build log; those routes are classified dynamic in the successful output.

Actual HTTP and browser checks used `http://127.0.0.1:3107`, an isolated database on loopback port `27029`, temporary users/organizations and a mock cloud account. Fixtures were removed after each run. No production database, live cloud action, payment or external notification was used.

Verified behaviors:

- Viewer writes, foreign-account requests/previews, mismatched targets and injected payload fields are rejected.
- Two overlapping execution calls return one success and one conflict; the internal claim token stays private.
- Owner self-approval and changed resource targets cannot execute.
- Eight concurrent real MongoDB TOTP consumers accept the same code exactly once; VM start demands enabled 2FA and rejects replay.
- Password change invalidates tracked and legacy JWTs. Two simultaneous password-reset calls consume a link once and increment the session version once.
- A session ID cannot authorize another user.
- Server-side pagination returns disjoint pages.
- Actual desktop UI saves approval without executing, prompts for 2FA, then executes separately for an authorized user. The loaded 390px mobile viewer page hides write controls and has no horizontal overflow or uncaught JavaScript errors.

Evidence: [full tests](security-evidence-2026-10-27/tests.txt), [TypeScript](security-evidence-2026-10-27/typecheck.txt), [ESLint](security-evidence-2026-10-27/lint.txt), [CLI tests](security-evidence-2026-10-27/cli.txt), [production build](security-evidence-2026-10-27/build.txt), [runtime results](security-evidence-2026-10-27/runtime-verification.txt), [desktop screenshot](security-evidence-2026-10-27/approval-desktop.png), [mobile screenshot](security-evidence-2026-10-27/approval-mobile.png).

The SaaS documentation also passed browser checks: all 20 sections, hosted CLI installation/copying, absence of internal setup and unpublished CLI commands, topic filtering, deep links and 390px mobile navigation without overflow or uncaught errors. See [docs results](security-evidence-2026-10-27/docs-verification.txt), [desktop guide](security-evidence-2026-10-27/docs-saas-desktop.png) and [mobile guide](security-evidence-2026-10-27/docs-saas-mobile.png). Internal development instructions are in [CLI maintainer notes](CLI_MAINTAINERS.md), outside the npm package allowlist.

## Ordered remaining work

| Priority | Work and primary area | Completion evidence required |
|---|---|---|
| 1 | Approval policy across direct VM/pod/deployment writes and stop schedules; execution reconciliation, worker interruption and safe settlement. `src/app/api/resources`, `src/app/api/k8s-clusters`, `src/lib/sync`, `src/lib/approval` | Direct writes cannot bypass an enabled policy; expired/interrupted claims reconcile without replaying cloud operations; two-worker and restart tests |
| 2 | Real GCP billing-export acceptance, measured utilization/state history and non-overlapping savings. `src/lib/providers/gcp.ts`, optimization/cost pipelines | Fixture-backed GCP billing imports are complete; validate a real read-only billing export. Unknown data remains unknown; no unsupported idle duration or summed duplicate savings. |
| 3 | Kubernetes metrics authentication, correct units, destination policy and cluster permission boundaries. `src/lib/k8s/provider.ts`, metrics/cluster routes | Allowed-cluster tests, blocked destinations, CPU/memory unit tests and actual test-cluster reads/writes |
| 4 | Mounted browser workflows for PDF/scheduled/shared reports, deployment rollout, organization switching/ownership and session management | Browser journeys for permitted and forbidden roles; existing APIs/CLI retained; errors/loading/empty states verified |
| 5 | Personal-data deletion response and purge worker, resilient organization cascade/export, backup/processor retention | Truthful API status, resumable/idempotent deletion, export/redaction tests and documented actual retention |
| 6 | Signup/trial consistency across email and Google, real Stripe test-mode lifecycle, configured SMTP/Slack/webhook/Groq delivery, scheduler deployment and restore checks | Consistent new-workspace entitlement tests; provider receipts/events, failure/retry results and restore evidence using explicitly configured test systems |
| 7 | Broader inventory/drift support, remote-state/scheduled comparison and enterprise identity/compliance | Implemented, tested scope before changing public claims; future features remain marked future |

The immediate follow-up is priority 1, followed by cost evidence and Kubernetes boundaries. Do not use the local acceptance results as real-provider, billing, compliance or operational-availability certification.
