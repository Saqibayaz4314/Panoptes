# OpsPilot AI — Technical Specification

Version: 1.0
Status: Initial Product Architecture
Product Type: Multi-tenant B2B SaaS
Primary Domain: Incident Response and Engineering Operations
Primary Users: SREs, DevOps engineers, backend engineers, engineering managers, platform teams

---

## How to Use This Document

Save this file and `OPSPILOT_PRODUCT_SPEC.md` in the project root and hand both to your AI IDE. Audit first, then implement one phase at a time — never tell it to build everything in one go.

**First prompt (audit only):**

```text
You are the lead engineer for OpsPilot AI.

Read these files completely:
1. OPSPILOT_TECHNICAL_SPEC.md
2. OPSPILOT_PRODUCT_SPEC.md

Do not implement any product feature yet.

Perform a complete repository audit: existing framework, package manager, folder
structure, database, authentication, models, API routes, UI pages, background jobs,
integrations, AI code, deployment setup, security weaknesses, mock/demo data, and
broken or incomplete functionality.

Run the project and available checks (install dependencies if required, lint,
type-check, tests, build if safe).

Create:
- docs/REPOSITORY_AUDIT.md
- docs/FEATURE_MATRIX.md
- docs/IMPLEMENTATION_STATUS.md
- docs/SECURITY_GAPS.md
- docs/ARCHITECTURE_DECISIONS.md

Do not modify product code in this phase. Do not assume the documentation matches
the actual codebase. Do not claim any feature is complete unless it is verified.
Mark every feature as: Complete / Partial / Backend only / Frontend only /
Mock/demo / Broken / Missing.

At the end, report: commands executed, current architecture, existing features,
missing features, critical security issues, recommended implementation order,
and files created. Then stop and wait for approval.
```

**Prompt for every phase after that:**

```text
Use OPSPILOT_TECHNICAL_SPEC.md and OPSPILOT_PRODUCT_SPEC.md as the source of truth.

Implement only the requested phase.

Before coding: review the repository audit, inspect existing related code, avoid
duplicate models/routes/components/utilities, explain the implementation plan,
list files that will change, and identify database/API/security/migration risks.

Requirements: use real data where integrations are configured and clearly label
demo mode otherwise; enforce authentication on private routes; enforce
organization-level tenant isolation and role permissions server-side; validate
all input; add loading/empty/error/permission-denied states; add audit logs for
sensitive operations; never return fake success responses; never execute
destructive production actions automatically; never expose credentials to the
browser; use background jobs for long-running work; make webhook and queue
processing idempotent.

After implementation: run formatter, lint, type-check, tests, and build if
possible; update CHANGELOG.md and docs/IMPLEMENTATION_STATUS.md; add manual
testing instructions.

Do not begin the next phase. Return this report:

PHASE:
STATUS:

Implemented:
- ...

Files changed:
- ...

Database changes:
- ...

API changes:
- ...

Environment variables:
- ...

Security changes:
- ...

Tests run:
- ...

Manual verification:
1. ...
2. ...

Known limitations:
- ...

Recommended next phase:
- ...
```

The guiding principle for build order: get **Observe → Correlate → Explain → Coordinate → Document** solid first (Phases 0–7 below), then add the **Approve → Execute → Verify** workflow (Phases 8+). Don't build autonomous action first.

---

## 1. Product Summary

OpsPilot AI is a multi-tenant incident response and engineering operations platform.

It receives alerts and operational signals from monitoring, cloud, Kubernetes, source control, error tracking, and communication tools. It groups related alerts into incidents, builds an incident timeline, summarizes the situation using AI, suggests investigation steps, recommends relevant runbooks, assists responders during incidents, and generates postmortems after resolution.

OpsPilot must not behave as an uncontrolled autonomous production operator.

The default operating model is:

1. Observe
2. Correlate
3. Explain
4. Recommend
5. Request approval
6. Execute only authorized and approved actions
7. Audit everything

The platform must support read-only diagnostics by default. Destructive or production-changing actions require explicit authorization, optional two-factor confirmation, and complete audit logging.

---

## 2. Core Product Promise

OpsPilot turns noisy production alerts into an actionable incident response workflow.

It helps engineering teams answer: what is broken, when did it start, which services are affected, what changed recently, which alerts are related, what should we investigate next, which runbook applies, what can be safely automated, who is responsible, and how do we prevent recurrence.

---

## 3. Recommended Technology Stack

### Frontend

Next.js 14+, React, TypeScript, App Router, Tailwind CSS, shadcn/ui (or equivalent), TanStack Query for server state, Zustand or Context for local UI state, Recharts or Apache ECharts for charts, Monaco Editor for runbook/command display, WebSocket or SSE for live incident updates, React Hook Form, Zod validation.

### Backend

Node.js, Next.js API routes or a dedicated Node.js service, TypeScript, REST API, WebSocket/SSE live updates, Zod request validation, Pino structured logging, OpenTelemetry instrumentation.

### Database

Primary: PostgreSQL with Prisma ORM.

Reason: incident data is relational — organizations, memberships, incidents, services, alerts, responders, actions, and audit logs have strong relationships. PostgreSQL provides transactions, indexes, JSONB, full-text search, and reliable reporting. Use JSONB only for provider-specific payloads and flexible metadata — don't store the entire schema as unstructured JSON.

### Cache and Job Queue

Redis + BullMQ, used for: webhook processing, alert normalization, incident correlation, AI analysis jobs, notification delivery, scheduled health checks, report generation, postmortem generation, integration synchronization.

### File Storage

S3-compatible object storage (AWS S3, Cloudflare R2, MinIO for local dev), for: uploaded runbooks, incident attachments, generated reports, export files, integration evidence, postmortem documents. Never store large files directly inside PostgreSQL.

### AI Providers

Provider abstraction supporting Google Gemini, OpenAI-compatible provider, Groq, OpenRouter. AI usage must support provider fallback, timeout, retry, rate-limit handling, structured JSON output, token usage tracking, cost tracking, and prompt/version tracking.

### Authentication

Auth.js/NextAuth, email/password, magic link optional, Google/GitHub OAuth optional, secure HTTP-only cookies, TOTP 2FA for sensitive actions, organization-level RBAC.

### Deployment

Development: Docker Compose (PostgreSQL, Redis, MinIO, OpsPilot app, worker process).

Production options: Docker on VPS, AWS ECS, Kubernetes, Vercel for frontend/API where suitable, managed PostgreSQL, managed Redis, S3/R2 object storage, Nginx or cloud load balancer. Long-running workers should not depend only on serverless request execution.

---

## 4. Architecture Overview

```text
                    ┌────────────────────┐
                    │  Monitoring Tools  │
                    │ Prometheus/Sentry  │
                    │ Datadog/CloudWatch │
                    └─────────┬──────────┘
                              │ Webhooks/API
                              ▼
                    ┌────────────────────┐
                    │ Ingestion Layer    │
                    │ Verify + Normalize │
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ Event Bus / Queue  │
                    │ Redis + BullMQ     │
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ Correlation Engine │
                    │ Dedup + Grouping   │
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ Incident Engine    │
                    │ Timeline + Impact  │
                    └─────────┬──────────┘
                              │
              ┌───────────────┼────────────────┐
              ▼               ▼                ▼
       ┌────────────┐ ┌────────────┐ ┌────────────────┐
       │ AI Analyst │ │ Runbooks   │ │ Notifications  │
       │ Summary    │ │ Retrieval  │ │ Slack/Email    │
       └────────────┘ └────────────┘ └────────────────┘
              │
              ▼
       ┌───────────────────┐
       │ Approval Engine    │
       │ Safe Actions Only  │
       └─────────┬──────────┘
                 ▼
       ┌───────────────────┐
       │ Provider Adapters  │
       │ K8s/Cloud/GitHub   │
       └───────────────────┘
```

---

## 5. Core Architecture Principles

### 5.1 Multi-tenancy

Every organization-owned table must include `organizationId` directly or through a relation that is always checked.

Every request must: authenticate the user, resolve the current organization, verify membership, check role/permission, scope database queries by organization, and audit sensitive actions. Never trust `organizationId` from the browser.

### 5.2 Provider abstraction

Do not put provider-specific code inside React components or generic incident services. Use adapters:

```ts
interface MonitoringAdapter {
  verifyWebhook(request: Request): Promise<boolean>;
  normalizeEvent(payload: unknown): Promise<NormalizedSignal>;
}

interface CloudDiagnosticsAdapter {
  getRecentDeployments(input: DeploymentQuery): Promise<DeploymentEvent[]>;
  getResourceHealth(input: ResourceHealthQuery): Promise<ResourceHealth[]>;
  executeApprovedAction?(input: ApprovedAction): Promise<ActionResult>;
}

interface KubernetesAdapter {
  getPods(input: PodQuery): Promise<PodInfo[]>;
  getEvents(input: KubernetesEventQuery): Promise<KubernetesEvent[]>;
  getLogs(input: PodLogQuery): Promise<PodLogResult>;
  restartWorkload?(input: RestartWorkloadInput): Promise<ActionResult>;
}
```

### 5.3 Human approval

AI may recommend actions but must not silently make production changes. Actions must have: target resource, environment, risk level, expected effect, rollback guidance, requesting user, approving user, execution result, audit record.

### 5.4 Idempotency

Webhook and queue processing must be idempotent. Use provider event IDs, idempotency keys, unique database constraints, job retry limits, deduplication windows.

### 5.5 Explainability

Every AI-generated recommendation should include: evidence used, data timestamps, confidence, assumptions, limitations, suggested next step.

---

## 6. Folder Structure

```text
src/
├── app/
│   ├── (auth)/
│   ├── (dashboard)/
│   │   ├── overview/
│   │   ├── incidents/
│   │   ├── incidents/[incidentId]/
│   │   ├── alerts/
│   │   ├── services/
│   │   ├── runbooks/
│   │   ├── integrations/
│   │   ├── postmortems/
│   │   ├── analytics/
│   │   ├── team/
│   │   └── settings/
│   ├── api/
│   │   ├── auth/
│   │   ├── organizations/
│   │   ├── incidents/
│   │   ├── alerts/
│   │   ├── services/
│   │   ├── runbooks/
│   │   ├── integrations/
│   │   ├── actions/
│   │   ├── ai/
│   │   ├── notifications/
│   │   ├── reports/
│   │   └── webhooks/
│   └── status/
├── components/
│   ├── ui/
│   ├── incidents/
│   ├── alerts/
│   ├── services/
│   ├── runbooks/
│   ├── integrations/
│   ├── reports/
│   └── layout/
├── lib/
│   ├── auth/
│   ├── db/
│   ├── permissions/
│   ├── audit/
│   ├── validation/
│   ├── rate-limit/
│   ├── queue/
│   ├── ai/
│   ├── incidents/
│   ├── correlation/
│   ├── runbooks/
│   ├── notifications/
│   ├── providers/
│   │   ├── monitoring/
│   │   ├── cloud/
│   │   ├── kubernetes/
│   │   ├── source-control/
│   │   └── communication/
│   └── reports/
├── workers/
│   ├── webhook.worker.ts
│   ├── correlation.worker.ts
│   ├── ai-analysis.worker.ts
│   ├── notification.worker.ts
│   └── report.worker.ts
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
└── types/
```

---

## 7. Database Design

Database: PostgreSQL. ORM: Prisma.

### 7.1 User
`id, name, email, passwordHash, image, emailVerifiedAt, twoFactorEnabled, twoFactorSecretEncrypted, lastLoginAt, createdAt, updatedAt`

### 7.2 Organization
`id, name, slug, logoUrl, timezone, plan, subscriptionStatus, createdAt, updatedAt`

### 7.3 OrganizationMember
`id, organizationId, userId, role, status, joinedAt, createdAt, updatedAt`

Roles: OWNER, ADMIN, INCIDENT_MANAGER, RESPONDER, VIEWER, BILLING_ADMIN

### 7.4 Invitation
`id, organizationId, email, role, tokenHash, invitedById, expiresAt, acceptedAt, createdAt`

### 7.5 Service

Represents an application, API, database, queue, or infrastructure component.

`id, organizationId, name, slug, description, team, ownerUserId, environment, criticality, repositoryUrl, runbookId, healthStatus, metadata (Json), createdAt, updatedAt`

Environment: DEVELOPMENT, STAGING, PRODUCTION, UNKNOWN
Criticality: LOW, MEDIUM, HIGH, CRITICAL

### 7.6 Integration
`id, organizationId, type, name, status, encryptedConfig, configMetadata (Json), lastSuccessfulSyncAt, lastError, createdById, createdAt, updatedAt`

Never return `encryptedConfig` to the frontend.

Types: SENTRY, PROMETHEUS, GRAFANA, DATADOG, AWS_CLOUDWATCH, AZURE_MONITOR, GCP_OPERATIONS, GITHUB, GITLAB, KUBERNETES, SLACK, EMAIL, PAGERDUTY, GENERIC_WEBHOOK

### 7.7 Alert
`id, organizationId, integrationId, externalId, fingerprint, title, description, severity, status, source, serviceId, environment, labels (Json), rawPayload (Json), startedAt, resolvedAt, receivedAt, createdAt, updatedAt`

Status: OPEN, ACKNOWLEDGED, RESOLVED, SUPPRESSED

### 7.8 Signal

A normalized operational signal from logs, metrics, deployments, traces, events, or alerts.

`id, organizationId, source, type, externalId, fingerprint, serviceId, incidentId, severity, title, summary, payload (Json), occurredAt, receivedAt, createdAt`

Types: ALERT, LOG_SPIKE, METRIC_ANOMALY, DEPLOYMENT, ERROR_SPIKE, KUBERNETES_EVENT, CLOUD_EVENT, STATUS_CHANGE

### 7.9 Incident
`id, organizationId, incidentNumber, title, summary, severity, status, source, environment, primaryServiceId, commanderId, startedAt, detectedAt, acknowledgedAt, resolvedAt, closedAt, customerImpact, impactSummary, aiSummary (Json), createdAt, updatedAt`

Status: DETECTED, TRIAGED, INVESTIGATING, MITIGATING, MONITORING, RESOLVED, CLOSED, FALSE_POSITIVE
Severity: SEV0, SEV1, SEV2, SEV3, SEV4

### 7.10 IncidentSignal (many-to-many)
`incidentId, signalId, relationshipType, confidence, createdAt`

### 7.11 IncidentTimelineEvent
`id, organizationId, incidentId, type, actorType, actorId, message, metadata (Json), occurredAt, createdAt`

Types: INCIDENT_CREATED, ALERT_LINKED, STATUS_CHANGED, COMMENT_ADDED, RESPONDER_ASSIGNED, DEPLOYMENT_DETECTED, AI_ANALYSIS_CREATED, ACTION_REQUESTED, ACTION_APPROVED, ACTION_EXECUTED, NOTE_ADDED, INCIDENT_RESOLVED

### 7.12 IncidentResponder
`id, incidentId, userId, role, status, joinedAt, leftAt`

Roles: INCIDENT_COMMANDER, COMMUNICATION_LEAD, TECHNICAL_LEAD, OBSERVER, RESPONDER

### 7.13 IncidentComment
`id, organizationId, incidentId, authorId, body, isInternal, createdAt, updatedAt`

### 7.14 Runbook
`id, organizationId, serviceId, title, slug, description, content, version, status, tags, ownerId, createdAt, updatedAt`

Status: DRAFT, ACTIVE, ARCHIVED

### 7.15 RunbookStep
`id, runbookId, position, title, instructions, commandTemplate, riskLevel, requiresApproval, expectedOutput, rollbackInstructions, createdAt, updatedAt`

### 7.16 AIAnalysis
`id, organizationId, incidentId, type, provider, model, promptVersion, inputReferences (Json), output (Json), confidence, tokenUsage (Json), estimatedCost, createdAt`

Types: INCIDENT_SUMMARY, ROOT_CAUSE_HYPOTHESIS, NEXT_STEPS, RUNBOOK_RECOMMENDATION, LOG_SUMMARY, CUSTOMER_UPDATE, POSTMORTEM_DRAFT, SIMILAR_INCIDENT_MATCH

### 7.17 ActionRequest
`id, organizationId, incidentId, requestedById, approvedById, integrationId, actionType, target (Json), parameters (Json), riskLevel, reason, expectedEffect, rollbackPlan, status, approvalRequired, twoFactorVerifiedAt, executionStartedAt, executionCompletedAt, result (Json), errorMessage, createdAt, updatedAt`

Status: DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, EXECUTING, COMPLETED, FAILED, CANCELLED

### 7.18 Notification
`id, organizationId, incidentId, recipientUserId, channel, type, status, payload (Json), sentAt, errorMessage, createdAt`

### 7.19 Postmortem
`id, organizationId, incidentId, title, summary, impact, timeline (Json), rootCause, contributingFactors, whatWentWell, whatWentPoorly, actionItems (Json), status, generatedByAI, reviewedById, publishedAt, createdAt, updatedAt`

### 7.20 AuditLog
`id, organizationId, actorUserId, actorType, action, entityType, entityId, ipAddress, userAgent, metadata (Json), createdAt`

Actions include: LOGIN, LOGOUT, INTEGRATION_CREATED, INTEGRATION_DELETED, INCIDENT_CREATED, INCIDENT_UPDATED, ACTION_REQUESTED, ACTION_APPROVED, ACTION_REJECTED, ACTION_EXECUTED, RUNBOOK_UPDATED, MEMBER_INVITED, ROLE_CHANGED, EXPORT_CREATED

---

## 8. API Standards

Base URL: `/api`

Response format:
```json
{ "success": true, "data": {}, "meta": {} }
```

Error format:
```json
{
  "success": false,
  "error": { "code": "INCIDENT_NOT_FOUND", "message": "Incident was not found", "requestId": "req_123" }
}
```

All private endpoints must: verify session, resolve organization, verify membership, verify permission, validate request input, return safe errors, add audit logs for sensitive changes.

---

## 9. Authentication and Organization APIs

```text
POST   /api/auth/register
POST   /api/auth/login
POST   /api/auth/logout
POST   /api/auth/2fa/setup
POST   /api/auth/2fa/verify
GET    /api/me
GET    /api/organizations
POST   /api/organizations
GET    /api/organizations/:organizationId
PATCH  /api/organizations/:organizationId
POST   /api/organizations/:organizationId/invitations
GET    /api/organizations/:organizationId/members
PATCH  /api/organizations/:organizationId/members/:memberId
DELETE /api/organizations/:organizationId/members/:memberId
```

## 10. Incident APIs

```text
GET    /api/incidents
POST   /api/incidents
GET    /api/incidents/:incidentId
PATCH  /api/incidents/:incidentId
DELETE /api/incidents/:incidentId

POST   /api/incidents/:incidentId/acknowledge
POST   /api/incidents/:incidentId/triage
POST   /api/incidents/:incidentId/resolve
POST   /api/incidents/:incidentId/close
POST   /api/incidents/:incidentId/reopen

GET    /api/incidents/:incidentId/timeline
POST   /api/incidents/:incidentId/comments
GET    /api/incidents/:incidentId/comments

POST   /api/incidents/:incidentId/responders
DELETE /api/incidents/:incidentId/responders/:userId

POST   /api/incidents/:incidentId/analyze
GET    /api/incidents/:incidentId/analysis
POST   /api/incidents/:incidentId/customer-update
POST   /api/incidents/:incidentId/postmortem
```

Supported filters: status, severity, service, environment, assignee, date range, search text.

## 11. Alert and Signal APIs

```text
GET    /api/alerts
GET    /api/alerts/:alertId
POST   /api/alerts/:alertId/acknowledge
POST   /api/alerts/:alertId/resolve
POST   /api/alerts/:alertId/suppress

GET    /api/signals
GET    /api/signals/:signalId
POST   /api/signals/:signalId/link-to-incident
```

## 12. Webhook APIs

```text
POST /api/webhooks/generic/:integrationId
POST /api/webhooks/sentry/:integrationId
POST /api/webhooks/prometheus/:integrationId
POST /api/webhooks/grafana/:integrationId
POST /api/webhooks/datadog/:integrationId
POST /api/webhooks/github/:integrationId
POST /api/webhooks/pagerduty/:integrationId
```

Requirements: verify signature where supported, validate timestamp to prevent replay, store provider event ID, return quickly after enqueueing, process asynchronously, use idempotency, don't expose internal errors to the provider, add a delivery log.

## 13. Service APIs

```text
GET    /api/services
POST   /api/services
GET    /api/services/:serviceId
PATCH  /api/services/:serviceId
DELETE /api/services/:serviceId

GET    /api/services/:serviceId/health
GET    /api/services/:serviceId/deployments
GET    /api/services/:serviceId/incidents
GET    /api/services/:serviceId/runbooks
```

## 14. Runbook APIs

```text
GET    /api/runbooks
POST   /api/runbooks
GET    /api/runbooks/:runbookId
PATCH  /api/runbooks/:runbookId
DELETE /api/runbooks/:runbookId

POST   /api/runbooks/:runbookId/versions
GET    /api/runbooks/:runbookId/versions
POST   /api/runbooks/:runbookId/validate
POST   /api/runbooks/:runbookId/suggest
```

Runbook AI suggestions must be reviewable before saving.

## 15. Action and Approval APIs

```text
GET    /api/actions
POST   /api/actions
GET    /api/actions/:actionId
POST   /api/actions/:actionId/approve
POST   /api/actions/:actionId/reject
POST   /api/actions/:actionId/cancel
POST   /api/actions/:actionId/execute
GET    /api/actions/:actionId/result
```

Permission rules: Viewer cannot request or approve actions; Responder may request low-risk actions; Incident Manager may approve configured medium-risk actions; Admin/Owner may approve production actions; high-risk actions require Admin/Owner; 2FA required for destructive actions.

Initial safe action types: fetch service health, fetch recent deployment, fetch Kubernetes events, fetch pod logs, restart non-production pod with approval, create status update draft, silence duplicate alert for limited duration.

Do not initially support automatic database deletion, infrastructure deletion, or arbitrary shell commands.

## 16. Integration APIs

```text
GET    /api/integrations
POST   /api/integrations
GET    /api/integrations/:integrationId
PATCH  /api/integrations/:integrationId
DELETE /api/integrations/:integrationId
POST   /api/integrations/:integrationId/test
POST   /api/integrations/:integrationId/rotate-secret
GET    /api/integrations/:integrationId/deliveries
```

## 17. AI API

```text
POST /api/ai/incidents/:incidentId/summary
POST /api/ai/incidents/:incidentId/root-cause
POST /api/ai/incidents/:incidentId/next-steps
POST /api/ai/incidents/:incidentId/runbook-recommendation
POST /api/ai/incidents/:incidentId/customer-update
POST /api/ai/incidents/:incidentId/postmortem
POST /api/ai/search
```

AI must receive only: organization-scoped data, relevant incident signals, redacted logs, approved runbook content, deployment metadata, service metadata.

AI must not receive: cloud credentials, API keys, session tokens, passwords, unredacted secrets, unnecessary personal information.

---

## 18. Frontend Screens

**Public:** landing page, features, pricing, documentation, security page, status page, login, register.

**Dashboard:** overview, active incidents, incident detail, alert center, services, service detail, runbooks, integrations, team, postmortems, analytics, audit logs, settings, billing.

**Incident detail layout:**

```text
Header: incident number, title, severity, status, start time, environment, primary service, commander, actions

Main: AI incident summary, impact summary, suggested next steps, related alerts,
timeline, recent deployments, service health, runbook recommendations, comments

Right sidebar: responders, incident metadata, action requests, notification
history, customer communication
```

Every page must include: loading state, empty state, error state, permission state, pagination where needed, search and filters, last updated time, mobile-responsive layout.

---

## 19. Background Jobs

```text
webhook.process
signal.normalize
alert.deduplicate
incident.correlate
incident.ai-summary
incident.ai-root-cause
incident.ai-next-steps
notification.send
integration.health-check
action.execute
postmortem.generate
report.generate
data.retention
```

Every job must include: job ID, organization ID, retry count, status, start time, end time, error message, correlation ID.

Retry strategy: exponential backoff, maximum 3–5 retries, dead-letter queue, no retry for invalid payloads, no duplicate action execution.

---

## 20. Incident Correlation Logic

Initial correlation signals: same service, same environment, same alert fingerprint, similar title or labels, time window, shared deployment, shared infrastructure dependency, same Kubernetes namespace, same region.

Initial correlation window: 10 minutes before and after the first signal.

Confidence score:
```text
0.90–1.00: Very strong relationship
0.70–0.89: Strong relationship
0.50–0.69: Possible relationship
Below 0.50: Do not auto-link
```

Do not automatically merge incidents with low confidence.

---

## 21. AI Safety and Prompt Design

AI output must use structured JSON schemas. Example incident summary:

```json
{
  "summary": "string",
  "impact": "string",
  "likelyCauses": [
    { "cause": "string", "evidence": ["string"], "confidence": 0.0 }
  ],
  "nextSteps": [
    { "step": "string", "reason": "string", "risk": "low|medium|high", "requiresApproval": true }
  ],
  "limitations": ["string"]
}
```

AI rules: never state an uncertain root cause as fact; include evidence for every hypothesis; mention missing data; do not invent metrics or deployment IDs; do not generate unapproved production commands; redact secrets from logs before AI processing; add prompt and model version to AIAnalysis; allow users to report incorrect AI output.

---

## 22. Security Requirements

Implement: HTTP-only secure cookies; password hashing with Argon2 or bcrypt; TOTP 2FA; RBAC; organization isolation; Zod validation; CSRF protection where applicable; rate limiting; webhook signature validation; replay prevention; secure headers; SSRF protection; secret encryption; secret redaction in logs; audit logs; database backups; dependency scanning; error tracking without sensitive payloads; action idempotency; request timeouts; provider API rate-limit handling.

Never: store plaintext integration secrets; execute arbitrary user-provided shell commands; allow the browser to execute cloud actions directly; trust client-side roles; place provider tokens in URLs; send complete raw logs to an AI model without redaction; mark an action successful before provider confirmation.

---

## 23. Environment Variables

```env
NODE_ENV=development
APP_URL=http://localhost:3000

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/opspilot
REDIS_URL=redis://localhost:6379

AUTH_SECRET=
NEXTAUTH_URL=http://localhost:3000

ENCRYPTION_KEY=

STORAGE_ENDPOINT=
STORAGE_REGION=
STORAGE_BUCKET=
STORAGE_ACCESS_KEY=
STORAGE_SECRET_KEY=

AI_PROVIDER=gemini
GEMINI_API_KEY=
OPENAI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=

SLACK_CLIENT_ID=
SLACK_CLIENT_SECRET=
SLACK_SIGNING_SECRET=

GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GITHUB_WEBHOOK_SECRET=

SENTRY_DSN=
DATADOG_API_KEY=
PROMETHEUS_URL=
GRAFANA_URL=

EMAIL_HOST=
EMAIL_PORT=
EMAIL_USER=
EMAIL_PASSWORD=
EMAIL_FROM=

SENTRY_AUTH_TOKEN=
OTEL_EXPORTER_OTLP_ENDPOINT=
```

Never commit `.env` files.

---

## 24. Testing Strategy

**Unit tests:** correlation logic, severity mapping, permission checks, webhook signature verification, secret redaction, AI output validation, action risk classification, idempotency logic.

**Integration tests:** user cannot access another organization; webhook creates normalized signal; duplicate webhook does not create duplicate alert; alert creates incident correctly; incident timeline is updated; approval flow works; unauthorized action is blocked; failed provider action is marked failed.

**End-to-end tests:** register, create organization, configure integration, receive webhook, view incident, generate AI summary, request action, approve action, resolve incident, generate postmortem.

**Security tests:** tenant isolation, RBAC bypass attempts, SSRF, rate limiting, replay attacks, invalid webhook signature, secret leakage, IDOR vulnerabilities.

---

## 25. Implementation Phases

Recommended order: repository audit → authentication/organizations/RBAC → database foundation → service catalog → generic webhook ingestion → alert normalization/dedup → incident creation/timeline → incident dashboard → Slack notifications → AI incident summary → AI next-step recommendations → runbooks → GitHub deployment correlation → Kubernetes read-only integration → postmortem generation → approval workflow → safe operational actions → analytics → billing/plans → production security and deployment.

### Phase 0 — Repository and architecture audit
Do not implement new features. Create `docs/REPOSITORY_AUDIT.md`, `docs/FEATURE_MATRIX.md`, `docs/SECURITY_GAPS.md`.

### Phase 1 — Foundation
Auth, organizations, memberships, RBAC, audit logs, database setup, common API response format.

### Phase 2 — Services and incidents
Service model, incident model, incident CRUD, status transitions, timeline, comments, responders.

### Phase 3 — Webhook ingestion
Generic webhook, Sentry webhook, Prometheus/Grafana webhook, signature verification, queue processing, alert normalization.

### Phase 4 — Correlation engine
Deduplication, signal grouping, incident creation, related alert linking, timeline updates.

### Phase 5 — Dashboard
Overview, alert center, active incidents, incident detail, services, live updates.

### Phase 6 — AI analyst
Summary, root-cause hypotheses, next steps, runbook recommendations, provider fallback, usage tracking.

### Phase 7 — Runbooks
Runbook CRUD, versioning, step management, search, AI suggestions, incident recommendations.

### Phase 8 — Approval engine
Action requests, RBAC, admin approval, 2FA, safe provider actions, execution logs.

### Phase 9 — Communication
Slack, email, status update drafts, notification preferences, delivery history.

### Phase 10 — Postmortems
AI-generated draft, human editing, action items, PDF/Markdown export, publication workflow.

### Phase 11 — Billing
Plans, usage limits, Stripe integration, server-side entitlements.

### Phase 12 — Production readiness
Monitoring, backups, security testing, load testing, deployment documentation, incident response for OpsPilot itself.

---

## 26. Definition of Done

A feature is complete only when: database schema exists; API exists; authentication exists; organization authorization exists; role permissions exist; input validation exists; error handling exists; loading/empty/error UI exists; audit logging exists where required; tests exist; documentation is updated; no fake success response exists; real integration or clearly labelled demo mode exists.