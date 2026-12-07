# Panoptes — latest-checkout claim and documentation review

Reviewed: **26 October 2026**. Correct source: **D:/client/Panoptes**, `master` at `f6fe87b` **plus its pre-existing uncommitted changes**. New UI commits include `dc651e1` and `515ef14`. The older `codex/beta-remediation` branch is not this product version; its missing-feature list must not be copied onto this checkout.

## Implemented features credited

Code exists for Stripe checkout/portal/trial lifecycle, notification retries/history, `pnpt` CLI, recommendation snooze/risk acceptance/action requests, resize/bucket/network remediation, Kubernetes rollout, membership/org/session APIs, PDF generation, scheduled reports and expiring JSON report links. See the current [feature/access matrix](FEATURE_MATRIX.md). Some new workflows are API/CLI only and are not completed controls in the current main web pages.

## Claims corrected in this batch

| Claim / omission | Evidence and correction |
|---|---|
| Only explicit button clicks can change infrastructure | Saved stop schedules and new execution paths exist. Explain scoped writes and scheduler execution |
| One named read policy is sufficient for every provider function | Separate connection, inventory, policy-read and billing checks; use actual credential fields |
| GCP Billing Viewer/account ID enables actual costs | GCP adapter returns empty actuals; disclose absent BigQuery billing export ingestion |
| Inventory covers every resource | Limit to supported types; mention missing first-class DB/disk/LB inventory and possible placeholder storage size |
| Running seven days proves idleness | `idleDetector.ts` does not have utilization/state history. Document heuristic and unknown duration; source algorithm/metadata still needs remediation |
| Recommendation review lacks snooze/risk/action request | These controls are mounted. Add steps for their actual UI |
| Terraform comparison is live/provider complete | It compares selected fields with stored inventory. Document manual checks, unsupported/data-source limits and absent remote backends |
| Kubernetes has mounted deployment/namespace/metrics workflows | Main page mounts only Clusters/Nodes/Pods. Explain existing APIs/CLI and missing web controls |
| Rollout/rollback unavailable | New routes/provider methods/CLI exist. Document request/history flow while retaining real-cluster acceptance limits |
| AI metadata is guaranteed secret-free | Explain Groq, questions, labels and selected IDs, without general scrubbing promise |
| Owner/admin independent review already guaranteed | Current engine allows admin review and admin/member execute, while self-approval/owner consistency need fixes. Document actual restriction and production-write gate |
| Only spreadsheet reports exist | New PDF API/CLI exists; document download syntax |
| Report scheduling/sharing missing | New APIs/CLI exist. Document SMTP/running scheduler, UTC cadence, expiry and revocation |
| Report link is a finished branded report page | Shared endpoint returns JSON + branding data. URL possession grants access; do not imply authenticated recipient-only access |
| Every user belongs to one organization | Membership/switch APIs exist; document active-org context and CLI |
| New session revocation does not exist | Session APIs/tracking exist. Explain legacy-token exception, update CLI README |
| 30-day soft-delete permanently purges all data | Personal purge worker absent; new organization cascade is separate. Correct privacy/terms; legacy endpoint message remains a tracked implementation defect |
| README production-ready, ML anomalies, IAM checks, immutable audit, completed SAML | Replace with current beta scope, actual rule-based/narrow checks and explicit future work |
| Docs metadata advertises a supported Terraform provider | No provider/SDK implementation; describe actual UI/CLI guides |
| Old matrix says multi-org/org deletion/report features absent | Supersede Phase 0 matrix/status using current source and access surfaces |

## Remaining work and risks

This batch is a documentation/claim correction, not an implementation of every advertised feature. Main remaining items:

1. Direct-action/schedule approval policy and durable execution reconciliation/recovery. The 27 October follow-up fixed self-approval, owner-role consistency, bound targets, conditional review/execution and the broken Approvals web contract. The queue now allows one claim per request and holds uncertain outcomes; this does not force every direct control through approvals.
2. GCP billing, broader cost/currency/period validity, measured utilization and recommendation evidence.
3. Complete mounted web flows for newer reports, rollout, organization and session features.
4. Kubernetes metrics authentication/units, destination policy and real-cluster acceptance.
5. Personal purge worker and truthful legacy deletion API, backup retention, resilient cascade/export lifecycle.
6. Broader account-recovery, tenant journeys and deployment acceptance. Atomic TOTP consumption, password/reset-token concurrency, tracked/legacy session invalidation and fail-closed session checks were implemented and tested locally on 27 October.
7. Real Stripe test-mode, cloud, SMTP/Slack/webhook/Groq, worker, restore/rollback checks.
8. Enterprise identity/compliance, broader inventory and operational agreements.

No old remediation commit was merged; no production deployment or external notification was sent. New UI theme/layout is preserved. Existing uncommitted feature work is preserved; documentation is applied only if the reviewed originals have not changed.

## Verification

Completed on **27 October 2026 (Asia/Karachi)** against the correct latest working copy:

- Full-source ESLint passes using the repository's `.eslintrc.json` (`ESLINT_USE_FLAT_CONFIG=false`). Initial commands inherited flat-config mode and were corrected; no lint rule was disabled.
- TypeScript passes, including a final check after the guide-navigation fix.
- **1,104 tests / 70 files pass.** An existing PDF route test expected 25 October but used the actual clock. Its clock is now explicitly fixed to its report fixture and restored after each test; production report behavior was not changed.
- CLI build and **12 CLI tests pass**.
- Actual browser checks pass for the new themed `/docs`, 20 sections, filtering/no-results, Ctrl+K, copied CLI example, same-page/deep-link scroll and active sidebar, landing FAQ, privacy/terms, 390px mobile navigation and no horizontal overflow. No uncaught browser JavaScript errors.
- Screenshots and logs are in [review-evidence-2026-10-26](review-evidence-2026-10-26/).
- Correct app running at `http://127.0.0.1:3107/docs` with an isolated local database. The old `localhost:3106` server was stopped. No production database or cloud resources were changed.

The production build was not rerun for this latest-checkout documentation batch. Development routes compile and the checks above pass; this is not a deployed release or a real-provider/Stripe/email acceptance certificate. Earlier 770-test evidence belongs to the old worktree and is not used for this result.

## Implementation follow-up — 27 October 2026

The table above records the original review, not the current unresolved list. [Security fixes and remaining plan](SECURITY_FIXES_2026-10-27.md) supersedes its approval/TOTP/password findings and the fabricated idle-duration implementation. Public `/docs` and the current status/matrix now describe the repaired flow. Existing advanced cloud/Kubernetes/remediation work and the new UI were preserved.
