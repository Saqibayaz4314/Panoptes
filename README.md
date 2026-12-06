# Panoptes beta

A Next.js workspace for supported AWS, Google Cloud and Azure inventory, selected security checks, stored cost views, manual Terraform comparisons and separately connected Kubernetes clusters. Optional VM and cluster operations can modify infrastructure when credentials grant write access.

Website: [panoptes.software](https://panoptes.software). User instructions: [/docs](https://www.panoptes.software/docs). Reviewed scope: **26 October 2026**, latest master working copy including existing uncommitted features.

## Start using it

1. Register and sign in. A new organization starts the configured 14-day Pro trial without a card; check the workspace subscription record for effective access.
2. Open Settings → Connected cloud accounts → Connect account. Use AWS access keys, GCP service-account JSON or Azure service-principal fields as shown in the form. A Role ARN connection is not implemented.
3. Run Sync now, inspect its result/last successful sync and compare a known resource with the provider console.
4. Follow the relevant `/docs` guide before using costs, recommendations, security, drift or infrastructure writes. GCP actual costs can be imported from a configured Standard/Detailed BigQuery billing export. See [GCP billing setup](docs/GCP_BILLING_SETUP.md); real-account acceptance is pending. Missing data is not zero spend.

## Current implementation and access

| Workflow | Access / scope |
|---|---|
| Inventory, costs, selected security, manual drift, AI | Existing themed dashboard, session APIs and CLI, subject to tier/provider/configuration limits |
| Recommendation review | Existing UI supports snooze, accept risk, dismiss/implemented tracking and action requests |
| Provider remediation and Kubernetes rollout | API/CLI implementations with previews/request/evidence paths. Main web controls and security/provider acceptance remain incomplete |
| Reports | Existing spreadsheet button; new PDF, scheduled email/history and expiring JSON share-link APIs/CLI |
| Organizations and sessions | Existing invitation/role UI plus new membership switching, ownership, cascade deletion and session APIs/CLI. Not all have web controls |
| Security hardening | Deep CSPM checks with CIS mapping, org security event log + CSP violation intake, Terraform-state secrets scan, scoped API keys (Bearer subset), org IP allowlist, and WebAuthn passkeys — all unit/route tested. Passkey enrollment needs a live-browser acceptance pass; see [implementation status](docs/IMPLEMENTATION_STATUS.md) |
| Commercial lifecycle | Canonical plans/trial plus Stripe checkout/portal/webhook code. Configuration and real Stripe test-mode acceptance remain required |

Source evidence and remaining gaps: [feature matrix](docs/FEATURE_MATRIX.md), [implementation status](docs/IMPLEMENTATION_STATUS.md), [claim review](docs/CLAIMS_REVIEW_2026-10-26.md), [detailed feature history](PROGRESS.md).

This is a beta, not a production certificate. No average savings, immutable audit, full compliance coverage, complete inventory, full OpenTofu compatibility or contracted uptime guarantee is asserted. The original audits and roadmap are historical context, not current completion evidence.

## CLI from this repository

Node 22+ is required by the CLI. After installing repository dependencies:

```sh
npm run cli:build
npm run cli -- login
npm run cli -- whoami
npm run cli -- vm list
npm run cli -- --help
```

For a local server, pass its exact URL: `npm run cli -- login --server http://127.0.0.1:3107`. A globally installed client can lag behind this checkout. See [CLI guide](packages/cli/README.md) for profiles, exports, confirmation, TOTP and current command help. The CLI uses cookie sessions; scoped API keys exist for a Bearer subset of server APIs (findings, summary, resources, billing summary) and are managed in Settings, not via the CLI.

## Local development

Install the lockfile dependencies with `npm ci`. Copy `.env.example` to `.env.local` using your platform's file tools, configure a reachable MongoDB, `NEXTAUTH_URL`, independent `NEXTAUTH_SECRET` and a 32-byte hex `CREDENTIAL_ENCRYPTION_KEY`, then run `npm run dev`.

On Windows PowerShell where `npm.ps1` is blocked, use `npm.cmd`. Never commit credentials or `.env.local`. Read `.env.example` and [billing setup](docs/BILLING.md) for optional Groq, SMTP, OAuth and Stripe configuration. Use sandbox accounts and Stripe test keys for acceptance.

```sh
npm run lint
npm run typecheck
npm test
npm run cli:test
npm run build
```

Run standalone typecheck before or after the build, not concurrently while `.next/types` is regenerated. Test counts apply to the checked version and are not proof of live-provider acceptance.

## Operation and data boundaries

Next.js/React/TypeScript serves the UI and API, MongoDB/Mongoose stores records, NextAuth manages cookie sessions, and Groq receives selected AI context plus the user's question. Cloud credentials, raw provider payloads and user-entered secrets are different categories; excluding credential fields from AI context does not sanitize every label/question.

In-process cron performs inventory/security sync, configured stop schedules, trial lifecycle, notification retries and scheduled reports. It needs a running process. Serverless deployment alone does not guarantee execution or durable recovery. Validate Docker, backups, restore and rollback for the actual deployment.

Personal-account purge is not complete: the legacy 30-day response is not a guaranteed purge schedule. New owner-only organization cascade deletion is separate and does not prove erasure from backups or external processors. Audit access windows are not physical record deletion.

Credential encryption uses AES-256-GCM. Rotation is operator-run with the primary and retired-key slots from `.env.example`; review `scripts/rotate-encryption-key.ts`, backups and restore before rotating. Do not drop a required decryption key before confirming migration.

Support: [panoptes.cloud@gmail.com](mailto:panoptes.cloud@gmail.com). Send sanitized errors, never keys, cookies, raw state or kubeconfig secrets.
