# Panoptes - Project Completion Status

**Written:** 2026-10-23
**Question this answers:** Is the project 100% complete? If not, which features are still needed to finish it?

## Short answer

**No, the project is not 100% complete.**

The core product works end to end and is a credible launch candidate as a focused
**multi-cloud visibility + cost + security + billing** product. It is **not** feature-complete
against the full plan. Five planned features are still open (Part 2), there are bigger enterprise
and compliance gaps (Part 3), and a set of things need a human to verify them with real accounts
(Part 4).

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
| Approvals: request, risk level, approve/reject, audit log, 2FA, **VM start/stop/restart execution** | Done for VM actions only (feature 6) |
| Executive report (spreadsheet export) | Done, PDF/scheduled/share missing (feature 4) |
| Audit log with search, filter, CSV export, plan-based retention | Done |
| Billing: Stripe checkout and portal, 14-day Pro trial, webhooks, invoices, Free/Pro/Enterprise | Done in code, needs Stripe test-mode run (Part 4) |
| Plan enforcement: every paid route returns 402, limits for accounts/members/resources/retention | Done, covered by a test that fails if a route loses its check |
| Notification reliability (retries, SSRF protection, secret rotation, auto-disable) | Done |
| Full UI refactor to the "Operations Atlas" design: light/dark/system, landing, auth, dashboard, docs, mobile | Done (typecheck, lint, 334 tests and production build pass) |
| Production basics: Docker files, health endpoint, status page, structured logging, key-rotation script | Done |

---

## Part 2 - The five open features (on hold, in this order)

These are the features that were being completed one by one. Features 1-3 and 5 are finished; 4, 6, 7 and 8 are
what remains of that list.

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

### Feature 6 - Approval-based remediation (more action types)
Today only `vm_start`, `vm_stop` and `vm_restart` run. These return "not yet supported":
- `vm_resize`
- `bucket_block_public`
- `sg_revoke_rule`

Also needed: dry-run preview, evidence per action, and rollback/undo guidance.

### Feature 7 - Kubernetes rollout and rollback
- Deployment rollout status and history.
- Rollback to a previous revision and "restart deployment", with approval, audit log and write-access check.
- Not planned for this feature but still missing: browser pod terminal, historical CPU/memory charts, bulk pod operations.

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
