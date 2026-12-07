# Panoptes fix tracker

Updated: 2026-12-07

## Workflow

- **Pending**: abhi verify/fix nahi hua.
- **Working**: current item ki investigation ya implementation chal rahi hai.
- **Complete**: code aur relevant checks verify ho chuke hain; evidence neeche hoga.
- **Blocked**: external credentials, product decision ya environment ki zaroorat hai.
- **Not a bug / already fixed**: current evidence se close; historical docs ko current defect nahi samjha jayega.

Har item ko aik aik kar ke verify, fix, test aur update karna hai. No commits/deployment without request. Live cloud writes, billing charges aur destructive database operations nahi karne.

## Audit caveats

Previous chat audit mixed current evidence with historical documentation. Approval conflicts, partial-sync deletion, deletion persistence and plan normalization must be rechecked before calling them current bugs. A screenshot showing loading does not prove a broken page. Guessed nonexistent API URLs are not application defects. Dev-server failures occurred after multiple agent-started processes shared `.next`; concurrent tests have not been proven to cause that corruption. Dependency severity does not establish exploitability in this deployment. No guarantee that every bug has been found.

## Security and correctness queue

| ID | Priority | Item | Status | Acceptance / evidence needed |
| --- | --- | --- | --- | --- |
| F01 | P0 | IaC drift export reads other organizations' findings | Complete | Scoped by owned cloud accounts, no-store response; 6 regression tests + typecheck passed |
| F02 | P1 | Account deletion falsely reports a scheduled purge | Complete | Removed fictitious writes/success; explicit 501, owner-only org boundary, origin check; 9 tests passed. Actual lifecycle remains P18 |
| F03 | P1 | Partial provider sync can remove valid cached resources | Not a bug / already fixed | Existing sweepableResourceTypes and sync coverage retain failed resource types; 10 coverage/health tests passed |
| F04 | P1 | Approval UI/API mismatch and duplicate execution | Not a bug / already fixed | Current UI separates approval PATCH and execute POST; atomic claims present; 58 approval tests passed. Provider acceptance remains P01/P14 |
| F05 | P1 | Dependency advisories (fresh audit: 30 total) | Pending | Partial fix verified: Azure identity 4.14.1, mongoose 8.24.8, zod 4.6.7; 26 advisories remain. Vitest update hit npm edgesOut error; major framework migration still pending |
| F06 | P1 | CSP inline/eval policy and duplicated security headers | Complete | Enforced nonce CSP verified in a real production preview: every page script carries the matching header nonce, zero CSP violations, zero console errors, landing + login render and client interactions work; blocked external analytics loader removed from layout |
| F07 | P1 | Spoofable forwarded client IP behind untrusted proxy | Complete | Shared auth/API helper ignores untrusted headers, validates/canonicalizes explicit single-IP trust. Nginx example overwrites headers; 8 new tests + auth/guard suites/typecheck/lint pass. Deployment opt-in must follow documented network restriction |
| F08 | P1 | Process-local rate limits | Pending | Durable/shared limiter strategy; restart and multi-instance tests |
| F09 | P2 | Missing same-origin guards on mutation routes | Complete | 11 webhook/Slack/delivery/pod mutation handlers guarded before work; 55 route + 13 helper tests passed; typecheck passed |
| F10 | P2 | Public health endpoint exposes operational internals | Complete | Removed public version/uptime/environment/metrics/config checks; preserved status-page fields; missing DB handle fails closed; 5 tests passed |
| F11 | P2 | Google signup vs registration trial parity / stale comment | Complete | Shared startTrial for new verified OAuth identities, unchanged existing subscriptions, generic error redirects; 9 new + 11 existing auth tests passed; live Google acceptance still P14 |
| F12 | P2 | Seed organization lacks subscription / demo setup mismatch | Complete | LOCAL_SETUP.md now documents Free-after-seed behavior, explicit destructive warning, dry-run then grant steps, corrected env names and current test guidance; dry-run verified non-writing against local DB. Existing DB not reseeded |
| F13 | P2 | Plan normalization and pending invitation limits | Pending | Legacy pro→growth, tier enforcement and member-limit checks exist in current code; pending-invite counting toward seat limits and any concurrent accept gaps still need explicit verification/tests |
| F14 | P2 | Build/lint gates and production build validation | Complete | Lint gate restored; 83 test files / 1283 tests, CLI 12/12, typecheck, ESLint clean and production build (45/45 static, zero warnings) all passed in one sequential run |
| F15 | P2 | Local dev process lifecycle and cache contention | Complete | Root cause verified (dev + production sharing `.next`), separate `.next-dev` distDir added, only verified workspace processes stopped; no unrelated Node processes touched |
| F16 | P2 | Contradictory docs / stale CLI version claims | Complete | npm registry checked live: latest `panoptes-cli@0.1.1`, local package `0.1.2`. Docs corrected to match; 0.1.2 marked local-only and unpublished |

## Incomplete feature / acceptance queue

These are larger features or external acceptance work, not automatically reproducible bugs. Scope and implementation must be checked before changes.

| ID | Area | Item | Status | Acceptance / constraints |
| --- | --- | --- | --- | --- |
| P01 | Actions | Durable execution monitoring, uncertain-action recovery | Pending | Persist execution state; reconcile without blindly repeating provider writes |
| P02 | Actions | Mandatory approvals vs direct controls and schedules | Pending | One documented authorization policy across UI/API/CLI/schedules |
| P03 | Billing | GCP BigQuery real-account acceptance | Pending | Needs authorized sandbox export; missing data must not become zero spend |
| P04 | Billing | Azure scope/currency/period acceptance and AWS permission errors | Pending | Read-only sandbox provider verification; no permission expansion without approval |
| P05 | Costs | Utilization-backed savings, idle duration and overlap accounting | Pending | Provider coverage, accurate units and deduplication; estimates labelled |
| P06 | Reports | PDF download UI and scheduled reports UI/history | Pending | Existing API contracts + browser flows and error states |
| P07 | UI | Organization/session/rollout workflow browser controls | Pending | Inventory existing controls first, then complete missing API-backed flows |
| P08 | Kubernetes | Browser terminal, historical metrics and bulk operations | Pending | Auth, destination restrictions, safe confirmations and real-cluster acceptance |
| P09 | Privacy | Complete paginated account export, backup retention and resilient org deletion | Pending | Define data boundaries; completeness and tenant-isolation tests |
| P10 | Terraform | Remote state, scheduled checks, type coverage, OpenTofu verification | Pending | Secure credentials/destinations; explicit supported matrix |
| P11 | Enterprise | SSO/SAML/SCIM, custom roles, WebAuthn, IP allowlists | Pending | Separate scoped implementations; external identity provider validation |
| P12 | API/CLI | Scoped API keys/Bearer tokens and published CLI parity | Working | CLI 0.2.0 covers api-keys/ip-allowlist/promo-links/passkeys + 6 providers; Bearer subset expansion and npm publishing still pending |
| P13 | Jobs | Durable scheduler for multi-instance/scale-to-zero deployments | Pending | Distributed claiming and idempotency; deployment/runtime decision |
| P14 | Integrations | Stripe sandbox, SMTP, Slack, Groq and restore/rollback acceptance | Pending | Authorized service configuration; no actual mail/messages/charges without permission |
| P15 | Inventory | Database/disk/load-balancer first-class UI, filters, tags, detail drawer | Pending | Verify current provider support/UI before adding features |
| P16 | Integrations | Teams/Jira/Linear and per-channel notification preferences | Pending | API contracts, credentials and product scope |
| P17 | Commercial | Annual/seat/tax billing; showback/chargeback, RI/Savings Plans, forecasts, cooldowns | Pending | Treat as separate product features; sandbox billing acceptance |
| P18 | Privacy | Durable personal-account deletion scheduling, cancellation and purge worker | Pending | Owner transfer rules, subscription/retention boundaries, resumable purge, cross-tenant tests; F02 only removes false success |

## Execution log

### F01 — Complete

- Replaced unscoped `DriftFinding.find({})` in `src/app/api/iac-drift/export/route.ts` with findings selected through the active organization's cloud-account IDs, matching drift summary ownership conventions.
- Empty-account organizations produce an empty export without querying findings. Session and feature checks still precede data reads. Added `Cache-Control: no-store`.
- Added `src/app/api/iac-drift/export/__tests__/export.route.test.ts`: foreign-tenant exclusion, workspace switch, empty accounts, unauthenticated access, plan gate and database failure.
- `npx vitest run src/app/api/iac-drift/export/__tests__/export.route.test.ts`: 6/6 passed.
- `npm run typecheck`: passed. No production deployment or live foreign-tenant data access performed.

### F02 — Complete (false-success safety fix only)

- Confirmed neither User nor Organization schema declares the old scheduled-deletion fields, and no worker consumes them.
- Removed nonexistent schedule writes and false 30-day erasure promises from the legacy DELETE endpoint. It now returns explicit `501 deletion_not_available`, not success. Organization requests retain an owner-only boundary; added same-origin rejection and preserved session/2FA/body validation.
- Did not silently enable destructive automatic deletion. Actual scheduling/cancellation/purge remains **P18 Pending**, so personal deletion is not represented as a working feature.
- 9 deletion route regression tests passed; typecheck passed.

### F03 / F04 — Historical claims corrected

- `src/lib/providers/collectionHealth.ts:35` and `src/lib/sync/engine.ts:441` already protect incomplete inventory. 5 sync-coverage + 5 collection-health tests passed.
- `src/app/(dashboard)/action-requests/page.tsx:73` separately calls PATCH for approval and POST for execution. Review and execution routes already use atomic state/updatedAt predicates. 51 approval unit + 7 route tests passed.
- Prior chat's blanket claims that these bugs were still open were incorrect. Durable action reconciliation and real provider acceptance are separate open features, not proof of duplicate execution.

### F05 — Partial dependency fixes; still Pending

- Updated Azure identity to 4.14.1, mongoose to 8.24.8 and zod to 4.6.7. Fresh audit count fell from 30 to 26 (1 low, 14 moderate, 10 high, 1 critical).
- Vitest 4.1.12 installation failed inside npm Arborist with `Cannot read properties of null (reading 'edgesOut')`; installed/package version remains 4.1.11. No forced install or blind audit fix applied.
- The Next.js major-version migration and remaining transitive advisories are unresolved. Dependency count is not a claim of deployment exploitability.

### F07 / F09 / F10 / F11 — Complete with stated acceptance boundaries

- F07: shared client-IP extraction now ignores proxy headers unless `TRUST_PROXY_HEADERS=true`; only one valid IP is accepted, IPv6 is canonicalized and chains/scoped addresses are rejected. The nginx example overwrites forwarded headers. Production opt-in requires preventing direct access to Node; local secrets were not changed to enable trust.
- F09: 11 webhook/Slack/delivery/Kubernetes mutations now reject foreign browser origins before authentication, body reads or side effects. Added 55 query/route-level regression tests, preserving headerless authenticated CLI behavior.
- F10: public health retains status, timestamp, subsystem states and sanitized incidents, but removes operational version/environment/config/metrics. Missing DB handles fail closed; status-page contract checked and 5 tests passed.
- F11: new verified Google identities use the shared trial service; existing subscribers are untouched, unverified/mismatched identities are rejected, errors use generic redirects and redacted logs. 9 new tests plus existing auth/registration coverage passed. No live Google login was performed.

### F06 / F14 — Complete

- Removed the conflicting static CSP; middleware owns one per-request nonce policy. Production scripts allow neither inline script bypass nor eval. Explicit report-only diagnostics remain available, but enforcement is the default.
- Always forward nonce-bearing CSP under the renderer's expected request-header name, including report-only diagnostics. JSON-LD now receives the nonce. HTTPS-only upgrade/HSTS avoids breaking local HTTP production previews.
- Restored `eslint.ignoreDuringBuilds: false`. Five middleware tests, typecheck and an initial production build passed. Added explicit dynamic rendering to three authenticated audit/drift routes after the first build's static-probe warnings.
- Real production preview (`next build` output, `CSP_ENFORCE=true`, isolated database): landing and login pages rendered and hydrated under the enforced policy; every script carried the matching header nonce, zero CSP violations and zero console errors, and tour-tab interaction worked. The only nonce-less script found earlier was the third-party analytics loader, which strict-dynamic correctly blocked — it was removed from the root layout.
- Final sequential pipeline: 83 test files / 1283 tests passed, CLI 12/12 + build, typecheck clean, ESLint clean, production build clean with no dynamic-usage warnings.

### F12 — Complete (documentation + safe verification)

- Current seed creates the org with a legacy `plan: "growth"` field but no Subscription record, so enforced access is Free; `scripts/grant-demo-pro.ts` explicitly grants permanent local Pro access without reseeding.
- `docs/LOCAL_SETUP.md` now states the Free-after-seed behavior, marks seeding destructive, requires explicit confirmation of a disposable database, documents the dry-run then grant steps, fixes outdated env names (`CREDENTIAL_ENCRYPTION_KEY`, `GROQ_API_KEY`, `NEXT_PUBLIC_APP_URL`) and replaces the stale fixed test count.
- `npm run grant-demo-pro -- --dry-run` verified against the local demo database: reports growth/active, writes nothing. The existing demo database was never reseeded or modified.

### F15 — Root cause verified and mitigated

- A second `next dev` started while the production build output existed, and both processes shared `.next`, corrupting the preview (empty 200 responses). The dev processes were stopped only after verifying their workspace command lines.
- Added a `distDir` split: development uses `.next-dev`, production keeps `.next`, both ignored. This prevents any local preview tool from overwriting production manifests again; verified no unrelated Node process was touched.

### F16 — Complete (verified against the npm registry)

- Live registry check: `npm view panoptes-cli` latest = `0.1.1`; local `packages/cli/package.json` = `0.1.2`. Docs previously claimed 0.1.2 was published.
- CHANGELOG now marks 0.1.2 local-only/unpublished; `panoptes-cli.md` states registry latest 0.1.1 with explicit publish needed.
- Deployment docs updated to current implementation: `CREDENTIAL_ENCRYPTION_KEY` (was `ENCRYPTION_KEY`), `GROQ_API_KEY` (was `OPENROUTER_API_KEY`), health endpoint no longer exposes `APP_VERSION`, CSP enforced by default (was report-only), proxy IP trust conditions.

### P12 — CLI parity update (2026-12-07)

- `packages/cli` 0.1.2 → 0.2.0 (local-only, unpublished). Provider field choices and `normalizeWords` prefixes now include `digitalocean`/`hetzner`/`linode` (`commands.ts`); help text lists all six.
- New command groups, each verified against the real route via the contracts walk: `api-keys list|create|revoke` (`/settings/api-keys`, scopes choices), `ip-allowlist show|add|remove` (`action` in fixedBody, `--confirm-lockout` for the 409 lockout-risk guard), `promo-links list|create|delete`, `passkeys list|delete` (WebAuthn enrollment stays browser-only).
- `convert()` now validates each item of list-typed flags against `choices`, and `trial-days`/`max-uses`/`expires-in` get whole-number checks (`main.ts`).
- Evidence: CLI build + `node --test` 13/13 (contracts + workflow against a fixture server, incl. `digitalocean vm list` provider query and api-key secret round-trip); repo `vitest run` 1597/1597; `npm run typecheck` and `npm run lint` clean. No production or npm publish performed.

### M01 — Cross-team merge integration (teammate commit f595aa4)

- Merged `origin/master` (teammate's "port Codex security remediations" commit) into local master. Resolved all 10 conflicts by deduplicating identical same-purpose changes rather than picking a side: one `crossOriginGuard` per route + one import (Slack/webhook/delivery mutations), union tenant scoping with `private, no-store` cache headers on the drift export, and the teammate's ARCHITECTURE.md rewrite with my verified env/CSP corrections re-applied.
- Teammate's code changes reviewed and kept: kubeconfig hardening (512 KB cap, no YAML aliases, no file paths/proxies/exec/insecure TLS, all entries validated), `approvedBy` only set on approval and cleared on rejection, `private, no-store` on sensitive authenticated routes, deletion model fields (`deletionScheduledAt`/`deletionReason`, `select: false`), plus their new kubeconfigSecurity and driftExport test suites.
- Stale docs from the teammate's commit corrected against verified reality: CSP rows marked Fixed in IMPLEMENTATION_STATUS/FEATURE_MATRIX/Project_Gaps/ROADMAP/COMPLETE_PROJECT_GUIDE (they claimed report-only), PROJECT_COMPLETION_STATUS "production ready" list now honest (purge worker ⚠️ still missing, Stripe/SMTP/real-cloud checks ❌ not yet done).
- Drift export: kept the always-query form (empty `$in: []` is safe and keeps the teammate's test suite deterministic); my export test updated to the union header `private, no-store`.

## Checks

- Final merged-tree pipeline (2026-11-11, after M01 integration): `npm test` → 85 files / 1307 tests passed (incl. teammate's kubeconfigSecurity + driftExport suites); `npm run cli:test` → 12/12; `npm run cli:build` → clean; `npm run typecheck` → passed; `npm run lint` → no warnings/errors; `npm run build` → compiled successfully. Pushed as merge commit b6267a6 to origin/master.
- CLI parity pipeline (2026-12-07, after P12 CLI update): `npm run cli:test` → build clean + 13/13; `npm test` → 107 files / 1597 tests passed; `npm run typecheck` → passed; `npm run lint` → no warnings/errors. Nothing published to npm; changes uncommitted pending user approval.
- F01 targeted suite: 6 tests passed.
- F02/F03/F04 command: `npx vitest run src/app/api/account/data/__tests__/deletion.route.test.ts src/lib/__tests__/syncCoverage.test.ts src/lib/__tests__/collectionHealth.test.ts src/lib/__tests__/approval.test.ts src/lib/__tests__/approvalRoutes.test.ts` — 77 passed.
- Final sequential production pipeline (2026-11-11): `npm test` → 83 files / 1283 tests passed; `npm run cli:test` → 12/12; `npm run cli:build` → clean; `npm run typecheck` → passed; `npm run lint` → no warnings/errors; `npm run build` → compiled, 45/45 static pages, no dynamic-usage warnings, exit 0.
- Enforced-CSP browser verification against the production build output: landing and login pages render; all scripts carry the matching nonce; zero CSP violations; zero console errors; tour tab switch confirms client interactivity. Verified with an isolated preview database; no external services were called.
- `npm run grant-demo-pro -- --dry-run`: read-only, no database write.
- npm registry check: `panoptes-cli` latest = 0.1.1; local package = 0.1.2 (unpublished) — docs aligned.
- Still not verified here: live Google OAuth, Stripe webhooks, real cloud-provider calls, SMTP/Slack delivery, registry publish. F05 dependency advisories (26 remain incl. Next major), F08, F13 and the P01–P18 feature queue remain open.
