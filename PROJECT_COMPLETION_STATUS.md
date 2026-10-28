# Panoptes - Project Completion Status

**Written:** 2026-10-23
**Scope update:** 2026-10-26, `master` at `f6fe87b` plus the existing uncommitted API/CLI work in `D:/client/Panoptes`. See [the current feature/access matrix](docs/FEATURE_MATRIX.md) and [claim review](docs/CLAIMS_REVIEW_2026-10-26.md). These records describe this checkout, not a verified production release.
**GCP billing update (27 October 2026):** Project-scoped Standard/Detailed BigQuery export ingestion is implemented, including credits and exported USD conversion. Real-account acceptance remains pending. See [GCP billing setup and validation](docs/GCP_BILLING_SETUP.md).
**Question this answers:** Is the project 100% complete? If not, which features are still needed to finish it?

## Short answer

**No, the project is not 100% complete.**

The core product has substantial implementation across cloud visibility, costs, selected security and billing. New PDF/report-delivery, rollout, organization and session features now have API/CLI implementations. Several lack complete browser controls, and critical approval/coverage/lifecycle gaps plus real-integration acceptance remain. It is not feature-complete or production-certified.

This file is the single place that says what is done and what is left. It is more current than
`ROADMAP.md` (whose "100%" table is optimistic) and than the 2026-09-28 audit in
`MISSING_AND_INCOMPLETE_FEATURES.md` (billing, plan enforcement and alert reliability have been
finished since then).

---

## Part 1 - What is done

| Area | State |
| --- | --- |
| Authentication: sign-up, login, password reset, lockout, rate limiting, optional Google OAuth, TOTP 2FA | Done |
| Organizations and roles (owner, admin, member, viewer), invitations, tenant isolation | Done (see Part 2, feature 8 for what is missing) |
| Cloud inventory for AWS, Azure, GCP (VMs and storage), filters, CSV export, freshness labels | Done |
| Cost analysis: provider/service spend, 6-month trend, forecast (linear run-rate), anomaly detection | Done |
| Savings recommendations: idle VMs, right-size, tag compliance (estimates), snooze, accept-risk | Done |
| Security scan: public buckets, SSH/RDP/MySQL/SQL Server open to the internet; acknowledge, resolve, export | Done, narrow by design |
| Terraform drift: state upload, unmanaged / missing / attribute mismatch | Done |
| Kubernetes: connect cluster, nodes, pods, namespaces, deployments, events, metrics, pod logs, pod restart, pod delete, **scale deployment (0-20)** | Done, rollout/rollback missing (feature 7) |
| AI Copilot (Groq, org-scoped context, rate limited) | Done |
| Alerts: budget alerts, Slack, signed webhooks, retries with backoff, dead-letter, delivery history | Done |
| Approvals: request, risk level, approve/reject, audit log, 2FA, VM start/stop/restart execution, vm_resize / bucket_block_public / sg_revoke_rule with dry-run preview + evidence + rollback guidance | Done |
| Executive report | Spreadsheet UI; PDF, scheduled delivery and share links implemented in API/CLI. Shared links currently return JSON, not a branded webpage. Real delivery and complete browser controls remain to validate |
| Audit log with search, filter, CSV export, plan-based retention | Done |
| Billing: Stripe checkout and portal, 14-day Pro trial, webhooks, invoices, Free/Pro/Enterprise | Done in code, needs Stripe test-mode run (Part 4) |
| Plan enforcement: every paid route returns 402, limits for accounts/members/resources/retention | Done, covered by a test that fails if a route loses its check |
| Notification reliability (retries, SSRF protection, secret rotation, auto-disable) | Done |
| Full UI refactor to the "Operations Atlas" design: light/dark/system, landing, auth, dashboard, docs, mobile | Done (typecheck, lint, 334 tests and production build pass) |
| Production basics: Docker files, health endpoint, status page, structured logging, key-rotation script | Done |

---

## Part 2 - Historical feature checklist, superseded by the scope update above

Features 4–8 now have source implementations recorded in `PROGRESS.md`. The original checklist below is retained as planning history; its old “missing” labels are not current status. Use `docs/FEATURE_MATRIX.md` for the distinction between web UI, API/CLI and remaining acceptance work.

These are the features that were being completed one by one. Features 1-3, 5 and 6 are finished; 4, 7 and 8 are
what remains of that list. Live sub-task status is tracked in `PROGRESS.md` (the resume-after-interruption file).

### Feature 4 - Reports: PDF, scheduled email, share links
- PDF version of the executive report.
- Scheduled report email (weekly/monthly) with delivery history. The `scheduled_reports` feature
  flag exists but has no route yet.
- Shareable read-only report link with an expiry date.
- Optional report branding.

### Feature 5 - Recommendation snooze and risk acceptance ✅ Done (2026-10-24)
- Snooze a recommendation until a date (`snoozed` status; the optimization scan re-opens it automatically on expiry).
- "Accept risk" with a reason (recorded as `acceptedRiskAt` + `riskAcceptanceReason`, moves the recommendation to dismissed).
- Dismissal reason shown in the UI.
- Create an approval request straight from a recommendation (idle → `vm_stop`, right-size → `vm_resize`) via
  `POST /api/optimization/recommendations/[id]/action-request`.
- Covered by unit tests (`recommendationActions.test.ts`, 18 tests).

### Feature 6 - Approval-based remediation (more action types) ✅ Done (2026-10-24)
- `vm_resize`, `bucket_block_public`, `sg_revoke_rule` now execute through the approval workflow
  (provider-backed, with dry-run preview, before/after evidence and rollback guidance).
- New `POST /api/action-requests/[id]/dry-run` endpoint.
- Covered by provider + engine + route tests.

### Feature 7 - Kubernetes rollout and rollback ✅ Done (2026-10-25)
- Deployment rollout status and history.
- Rollback to a previous revision and "restart deployment", with approval, audit log and write-access check.
- Not planned for this feature but still missing: browser pod terminal, historical CPU/memory charts, bulk pod operations.
- Status: provider methods + model/engine wiring + routes + tests complete. See `PROGRESS.md`.

### Feature 8 - Team and organization management
- Switch between multiple organizations.
- Delete an organization.
- Transfer ownership.
- Active session list and "sign out everywhere".
- Clear invitation recovery when email is not configured.
- Later: custom roles, BillingViewer / SecurityViewer, IP allowlist.

---

## Part 3 - Larger gaps beyond those five

### Enterprise identity (Enterprise plan is marked "In development")
- SAML SSO, SCIM provisioning, identity-provider setup wizard.
- API keys and bearer-token API access.
- Custom RBAC and a per-feature permission editor.
- WebAuthn / security keys.

### Security and compliance
- Security checks are intentionally narrow. Missing: IAM/MFA checks, disk and database encryption, logging and monitoring posture, root access keys.
- No policy engine, policy exceptions, or CIS / SOC 2 / ISO 27001 mapping, and no compliance evidence collection.
- Terraform or CLI fix generation from a finding.
- Panoptes must **not** be described as a compliance product or a full CSPM.

### Cost intelligence
- Allocation by team, project, environment or tag (showback/chargeback).
- Reserved Instance / Savings Plan coverage and commitment utilization.
- ML-based 30/90-day forecast (current forecast is linear).
- Budget cooldowns, snooze and maintenance windows.
- No CPU or memory utilization is collected, so idle and right-size findings are estimates from status and instance type.

### Inventory
- First-class managed databases, disks/volumes and load balancers.
- Owner, team and environment filters; tag editing; a full resource detail drawer.

### Integrations
- Microsoft Teams, Jira, Linear.
- Per-channel notification preferences and acknowledgement.

### Commercial
- Annual billing, seat-based pricing, tax/VAT handling.
- Self-serve Enterprise purchase (sales-led by design).

---

## Part 4 - Needs a human to verify (code exists, not proven live)

- One full Stripe checkout in **test mode** (card 4242 4242 4242 4242), plus renewal, cancel and failed-card paths. Customer Portal must be activated once in the Stripe dashboard. See `docs/BILLING.md`.
- Email delivery with real SMTP (trial reminders, invites, password reset).
- Real AWS, Azure and GCP connections with real read-only credentials.
- A real Kubernetes cluster connection.
- Background jobs in the chosen host. Node cron does not run on hosts that sleep or scale to zero, so use an external scheduler there.
- Backup and restore drill, CSP header check in production, load and concurrency testing, multi-tenant isolation against a real database.

---

## Part 5 - Documentation cleanup

- `ROADMAP.md` shows many areas as "100%"; align it with this file.
- Align `README.md`, `PROJECT_DOCUMENTATION.md`, `docs/FEATURE_MATRIX.md` and `PANOPTES_PRODUCT_OVERVIEW.md` with what the product actually does.
- Make sure no page claims SOC 2, customer logos, testimonials or customer counts that cannot be verified.
- Keep seeded accounts and clusters labelled as demo data.
- Add a release checklist: typecheck, lint, tests, production build, manual smoke test.

---

## Suggested order to finish

1. **Verify what exists** (Part 4): Stripe test mode, SMTP, one real cloud account. Cheap, and it removes the biggest launch risk.
2. **Feature 8** - team and organization management (sessions, ownership transfer, org deletion), because it affects trust and customer support.
3. **Feature 6** - the remaining remediation actions, because approvals are only useful if more than VM power actions can run.
4. **Feature 4** - PDF, scheduled and shared reports (what managers and finance ask for first).
5. **Feature 5** - snooze and accept-risk (small and quick).
6. **Feature 7** - Kubernetes rollout and rollback.
7. Enterprise identity (SSO/SCIM/API keys) only when there is an Enterprise customer asking for it.
8. Compliance mapping only if the target market needs it.

## Definition of "100% complete"

The project can be called complete when: features 4-8 are built and covered by tests; every item in Part 4 has been run once against real services; the typecheck, lint, test suite and production build pass on the release branch; and the docs in Part 5 no longer claim anything the product does not do.
