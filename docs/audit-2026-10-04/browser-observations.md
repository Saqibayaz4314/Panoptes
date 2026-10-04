# Local browser observations

Audit date: 4 October 2026. Local production build at `http://127.0.0.1:3104`, tested through Codex's in-app browser. This is not a review of a deployed public site.

The landing page loaded and rendered its inventory/FinOps/drift/security/Kubernetes/AI sections, API snippets, pricing, and footer. The rendered copy included 355 tests passing, 30% average cost reduction, zero security blind spots, under-50ms inventory, auto-reconciliation demo text, orphaned-volume detection, unencrypted-volume scanning, bearer-token authentication, Free 2 accounts/50 resources, and a Pro 14-day trial. The implementation comparison for these claims is in REPORT.md.

Each of the four FAQ buttons was clicked. The displayed answers were:

1. Write permissions: "Never. Read-only IAM roles only. Panoptes cannot modify or delete your resources."
2. AI privacy: "Credentials never leave your environment. The AI analyzes sanitized metadata only."
3. IaC: "Terraform .tfstate from local uploads or S3/GCS/Azure Blob. OpenTofu fully supported."
4. Hosting: "Yes. Enterprise plans include self-hosted deployment for AWS VPC, GCP, or on-prem Kubernetes."

Clicking the footer's System Status link navigated to `/status`. The rendered page showed the application error boundary:

> HTTP 500 · Internal Server Error
>
> Something went wrong
>
> Panoptes encountered an unexpected error while processing this request. Our systems have logged the incident.

The browser console recorded:

```text
TypeError: Cannot read properties of undefined (reading 'toFixed')
  at p (.../_next/static/chunks/app/status/page-669574026d5ddd00.js:1:3804)
Panoptes caught unhandled error: TypeError: Cannot read properties of undefined (reading 'toFixed')
```

This matches the source-level status/health response mismatch and the HTTP probe's observation that processing time exists under `metrics`, not at the top level.

No browser authentication, customer cloud connection, payment, external message, or real infrastructure mutation was performed.
