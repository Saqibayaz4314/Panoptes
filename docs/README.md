# Panoptes Documentation Index

All project documentation, architecture specs, operational runbooks, planning trackers, security audits, and verification evidence are organized below.

---

## Folder Structure

| Folder | Purpose |
|---|---|
| [`overview/`](overview/) | High-level product overview, business plan, competitive analysis, and strategic execution blueprint |
| [`architecture/`](architecture/) | System architecture, feature matrix, implementation status, and UI/UX design specifications |
| [`operations/`](operations/) | Local setup, deployment runbook, GCP BigQuery billing setup, Stripe billing, notifications, incident response, and CLI guides |
| [`planning/`](planning/) | Build plan, roadmap, progress logs, completion status, and gap/fix trackers |
| [`security-and-audits/`](security-and-audits/) | Security upgrade specs, security fix logs, repository audits, remediation plans, and verification reviews |
| [`evidence/`](evidence/) | Timestamped verification logs, CLI/build outputs, and desktop/mobile UI screenshots |

---

## Detailed Directory Guide

### 1. Product & Strategy (`docs/overview/`)
- [`PANOPTES_PRODUCT_OVERVIEW.md`](overview/PANOPTES_PRODUCT_OVERVIEW.md) — Product positioning and capabilities overview
- [`PANOPTES_COMPLETE_PROJECT_GUIDE.md`](overview/PANOPTES_COMPLETE_PROJECT_GUIDE.md) — End-to-end technical & functional project walkthrough
- [`PROJECT_DOCUMENTATION.md`](overview/PROJECT_DOCUMENTATION.md) — Core project documentation reference
- [`PRODUCT_EXECUTION_BLUEPRINT.md`](overview/PRODUCT_EXECUTION_BLUEPRINT.md) — Phased product-market & engineering roadmap
- [`PANOPTES_COMPETITIVE_ANALYSIS.md`](overview/PANOPTES_COMPETITIVE_ANALYSIS.md) — Competitive market comparison
- [`Panoptes-Business-Plan.docx`](overview/Panoptes-Business-Plan.docx) — Business plan document

### 2. Architecture & Design (`docs/architecture/`)
- [`ARCHITECTURE.md`](architecture/ARCHITECTURE.md) — System design, data models, auth, tenancy, and provider architecture
- [`FEATURE_MATRIX.md`](architecture/FEATURE_MATRIX.md) — Feature-by-feature capability & tier matrix
- [`IMPLEMENTATION_STATUS.md`](architecture/IMPLEMENTATION_STATUS.md) — Ground-truth implementation status tracker
- [`UI-UX-DESIGN.md`](architecture/UI-UX-DESIGN.md) — Design system, typography, tokens, and layout guidelines
- [`UI-REDESIGN-PROGRESS.md`](architecture/UI-REDESIGN-PROGRESS.md) — UI redesign log

### 3. Operations & Setup (`docs/operations/`)
- [`LOCAL_SETUP.md`](operations/LOCAL_SETUP.md) — Local environment configuration and dev workflow
- [`DEPLOYMENT_RUNBOOK.md`](operations/DEPLOYMENT_RUNBOOK.md) — Production deployment & operator checklist
- [`GCP_BILLING_SETUP.md`](operations/GCP_BILLING_SETUP.md) — Google Cloud BigQuery billing export setup
- [`BILLING.md`](operations/BILLING.md) — Stripe plans, trials, webhooks, and entitlement configuration
- [`NOTIFICATIONS.md`](operations/NOTIFICATIONS.md) — Slack, outbound HMAC webhooks, and email delivery setup
- [`INCIDENT_RESPONSE.md`](operations/INCIDENT_RESPONSE.md) — Incident handling and operational recovery guide
- [`CLI_MAINTAINERS.md`](operations/CLI_MAINTAINERS.md) — Maintainer guide for `packages/cli`
- [`panoptes-cli.md`](operations/panoptes-cli.md) — CLI reference notes

### 4. Planning & Trackers (`docs/planning/`)
- [`PANOPTES_BUILD_PLAN.MD`](planning/PANOPTES_BUILD_PLAN.MD) — Original phased build plan
- [`ROADMAP.md`](planning/ROADMAP.md) — Feature roadmap
- [`PROGRESS.md`](planning/PROGRESS.md) — Chronological engineering progress log
- [`PROJECT_COMPLETION_STATUS.md`](planning/PROJECT_COMPLETION_STATUS.md) — Module completion summary
- [`FIX_TRACKER.md`](planning/FIX_TRACKER.md) — Bug & remediation tracker
- [`Project_Gaps.md`](planning/Project_Gaps.md) — Known gaps analysis
- [`MISSING_AND_INCOMPLETE_FEATURES.md`](planning/MISSING_AND_INCOMPLETE_FEATURES.md) — Incomplete feature audit

### 5. Security & Audits (`docs/security-and-audits/`)
- [`SECURITY_UPGRADE_SPEC.md`](security-and-audits/SECURITY_UPGRADE_SPEC.md) — Security hardening slices (CSPM/CIS, security events, secret scan, API keys, IP allowlist, passkeys)
- [`SECURITY_FIXES_2026-10-27.md`](security-and-audits/SECURITY_FIXES_2026-10-27.md) — Security remediation report
- [`REPOSITORY_AUDIT.md`](security-and-audits/REPOSITORY_AUDIT.md) — Full repository audit
- [`REMEDIATION_PLAN.md`](security-and-audits/REMEDIATION_PLAN.md) — Remediation execution plan
- [`Redemtion_plan.md`](security-and-audits/Redemtion_plan.md) — Recovery / remediation notes
- [`Report.md`](security-and-audits/Report.md) — Audit summary report
- [`CLAIMS_REVIEW_2026-10-26.md`](security-and-audits/CLAIMS_REVIEW_2026-10-26.md) — Product claims verification review
- [`CLOUD_VERIFICATION_2026-10-27.md`](security-and-audits/CLOUD_VERIFICATION_2026-10-27.md) — Cloud provider verification notes

### 6. Verification Evidence (`docs/evidence/`)
- [`audit-2026-10-04/`](evidence/audit-2026-10-04/) — HTTP probes, build/lint/test/typecheck logs, and observations
- [`review-evidence-2026-10-26/`](evidence/review-evidence-2026-10-26/) — Docs review logs and desktop/mobile screenshots
- [`cloud-evidence-2026-10-27/`](evidence/cloud-evidence-2026-10-27/) — Cloud connection settings verification & screenshots
- [`gcp-billing-evidence-2026-10-27/`](evidence/gcp-billing-evidence-2026-10-27/) — GCP BigQuery billing verification & screenshots
- [`security-evidence-2026-10-27/`](evidence/security-evidence-2026-10-27/) — Approval & security runtime verification logs
- [`walkthrough-screenshots/`](evidence/walkthrough-screenshots/) — Console walkthrough screenshots (`step1`–`step8`)
