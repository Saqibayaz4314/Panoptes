Bilkul. Aap isay **`PANOPTES_BUILD_PLAN.md`** ke naam se project root mein save karke apne AI IDE ko de sakte ho. Is document ka purpose yeh hai ke AI IDE pehle existing project ko audit kare, phir features ko **step-by-step** implement kare—na ke bina check kiye naye files banata jaye.

> Important: AI IDE ko yeh file ek hi dafa dekar “sab kuch implement karo” na kehna. Har phase ke baad tests, screenshots aur review karwao.

---

# `PANOPTES_BUILD_PLAN.md`

```md
# Panoptes — Product Definition and Implementation Plan

## 1. Product Identity

Product name: Panoptes

Tagline:
"Cloud cost, security, and infrastructure visibility for growing teams."

One-line description:
Panoptes is a multi-tenant SaaS platform that connects AWS, Azure, and GCP accounts, detects cloud waste and security risks, and gives engineering teams actionable recommendations from one dashboard.

Primary target customers:
- Startups with 5–50 engineers
- SMBs spending $2,000–$100,000 per month on cloud
- DevOps agencies managing multiple clients
- Engineering teams without a dedicated FinOps or cloud security team

Primary customer problems:
1. Cloud bills are increasing without clear explanations.
2. Idle and over-provisioned resources are wasting money.
3. Security misconfigurations are difficult to track.
4. Teams switch between multiple cloud consoles.
5. Founders and CTOs do not have a simple executive-level cloud report.
6. DevOps teams need safe actions with audit trails.

Core product promise:
"Connect your cloud accounts in minutes, discover waste and security risks, and receive a clear action plan with measurable savings."

---

## 2. Important Rules for the AI Coding Agent

You are working inside an existing codebase. Do not assume that the existing README is accurate.

Before changing code:

1. Inspect the complete repository.
2. Identify the actual framework, package manager, database, authentication system, and folder structure.
3. Run the existing project locally.
4. Run lint, type-check, and tests if available.
5. Create a feature inventory showing:
   - Already implemented
   - Partially implemented
   - Backend only
   - UI only
   - Mock/demo data
   - Broken or incomplete
6. Do not duplicate existing models, routes, components, or utilities.
7. Reuse existing architecture where it is safe and maintainable.
8. Do not replace working features without a clear reason.
9. Never claim a feature is complete unless:
   - Code exists
   - It is connected to the UI
   - It works with realistic data
   - It has validation and error handling
   - It has tests or a manual verification procedure
10. After each phase, update:
   - CHANGELOG.md
   - docs/IMPLEMENTATION_STATUS.md
   - docs/DECISIONS.md
11. Work on one phase at a time.
12. After implementation, report:
   - Files changed
   - APIs added
   - Database changes
   - Environment variables added
   - Tests performed
   - Known limitations
   - Manual testing steps

Never silently use fake success responses in production code.

If a real cloud SDK is not configured, clearly label the feature as:
- Demo mode
- Mock mode
- Not configured

Do not present mock data as real cloud data.

---

## 3. Product Strategy

Panoptes is not initially trying to compete with Datadog, CloudHealth, Wiz, or a full enterprise cloud management suite.

Initial market position:

"Affordable cloud FinOps and security visibility for startups and growing engineering teams."

Primary product wedge:

1. Cloud cost visibility
2. Cloud waste detection
3. Security posture findings
4. Actionable recommendations
5. Approval-based remediation
6. Executive reports

Kubernetes is a secondary module. It should not delay the initial FinOps and security value proposition.

---

## 4. Product Modules

### Module A — Organization and Multi-Tenancy

Every business object must be scoped to an organization.

Required:
- User
- Organization
- OrganizationMember
- Invitation
- Role
- CloudAccount
- Resource
- CostRecord
- SecurityFinding
- Recommendation
- AuditLog
- Notification
- Subscription

Roles:
- Owner
- Admin
- Viewer
- BillingViewer
- SecurityViewer

Rules:
- Every organization-owned database record must include organizationId.
- Every API route must verify authentication.
- Every API route must verify organization membership.
- Never trust organizationId received from the client.
- Resolve organizationId from the authenticated session and selected organization.
- A user must not be able to access another organization by changing an ID in a URL.
- Add automated tenant-isolation tests.

---

### Module B — Cloud Account Connections

Supported providers:
- AWS
- Azure
- GCP

The initial connection flow should prioritize read-only access.

#### AWS connection

Preferred method:
- Cross-account IAM role
- External ID
- Read-only permissions
- Connection validation
- Region selection
- Permission verification

#### Azure connection

Required:
- Tenant ID
- Client ID
- Client secret or certificate
- Subscription ID
- Permission verification

#### GCP connection

Required:
- Project ID
- Service account or workload identity
- Read-only permission verification

Security requirements:
- Never store secrets in plaintext.
- Encrypt provider credentials before database storage.
- Prefer a secrets manager or KMS abstraction.
- Never expose credentials in API responses.
- Mask credentials in logs.
- Add credential rotation support where practical.
- Store only the minimum required permissions.
- Default to read-only access.
- Remediation permissions must be separately configured.

Cloud account connection status values:
- pending
- validating
- connected
- degraded
- disconnected
- error

The UI must clearly display:
- Provider
- Account/project/subscription name
- Connection status
- Last successful sync
- Last error
- Permission scope
- Disconnect action

---

### Module C — Unified Cloud Inventory

Initial supported resource types:
- Virtual machines
- Storage buckets
- Managed databases
- Disks/volumes
- Public IPs
- Load balancers
- Kubernetes clusters

Normalized resource shape:

```ts
type CloudResource = {
  organizationId: string;
  cloudAccountId: string;
  provider: "aws" | "azure" | "gcp";
  resourceType: string;
  resourceId: string;
  name?: string;
  region?: string;
  accountName?: string;
  environment?: "production" | "staging" | "development" | "unknown";
  owner?: string;
  tags: Record<string, string>;
  status?: string;
  metadata: Record<string, unknown>;
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};
```

Provider architecture:

```ts
interface CloudProviderAdapter {
  validateConnection(): Promise<ConnectionValidationResult>;
  listResources(input: ListResourcesInput): Promise<CloudResource[]>;
  getResource(input: GetResourceInput): Promise<CloudResource | null>;
  getCosts(input: CostQuery): Promise<CostRecord[]>;
  listSecurityChecks(): Promise<SecurityCheckDefinition[]>;
  executeAction?(input: CloudActionInput): Promise<CloudActionResult>;
}
```

Do not put AWS-specific, Azure-specific, or GCP-specific logic directly inside React components.

Required inventory UX:
- Search
- Provider filter
- Account filter
- Resource type filter
- Region filter
- Environment filter
- Owner filter
- Tag filter
- Sort by cost, name, region, last sync
- Resource detail drawer/page
- Last synced timestamp
- Empty state
- Loading state
- Error state

---

### Module D — Cost Intelligence

The main commercial value of Panoptes is not just showing bills. It must identify where money is going and what action can reduce the cost.

Required cost features:
- Current month spend
- Spend by provider
- Spend by account
- Spend by service
- Spend by region
- Spend by environment
- Spend by team/project
- Daily spend trend
- Six-month historical trend
- Month-over-month comparison
- Forecasted end-of-month spend
- Budget tracking
- Cost anomaly detection
- Export to CSV and XLSX

Normalized cost record:

```ts
type CostRecord = {
  organizationId: string;
  cloudAccountId: string;
  provider: "aws" | "azure" | "gcp";
  date: Date;
  service: string;
  resourceId?: string;
  region?: string;
  environment?: string;
  amount: number;
  currency: string;
  tags: Record<string, string>;
  source: "provider-api" | "import" | "demo";
};
```

Cost anomaly:
- baseline period
- current amount
- difference amount
- difference percentage
- severity
- status
- explanation
- affected resources

Anomaly rules for the first version:
- Compare current daily spend against the previous 30-day baseline.
- Detect increases above configurable thresholds.
- Ignore insufficient-data cases.
- Avoid alerting repeatedly for the same anomaly.
- Group related anomalies.

Required dashboard cards:
1. Current month spend
2. Projected month-end spend
3. Month-over-month change
4. Estimated savings opportunity
5. Open critical security findings
6. Unallocated spend
7. Last successful sync

---

### Module E — Cloud Waste Detection and Savings Recommendations

This is a high-priority module.

The system should detect possible savings opportunities and explain them clearly.

Initial recommendation types:
- Idle virtual machine
- Underutilized virtual machine
- Unattached disk
- Unused public IP
- Old snapshot
- Idle load balancer
- Non-production resource running outside schedule
- Over-provisioned resource
- Untagged resource
- Kubernetes node over-capacity or underutilization

Recommendation shape:

```ts
type Recommendation = {
  organizationId: string;
  cloudAccountId: string;
  provider: "aws" | "azure" | "gcp";
  resourceId: string;
  resourceType: string;
  category: "cost" | "security" | "governance";
  title: string;
  explanation: string;
  currentMonthlyCost?: number;
  estimatedMonthlySaving?: number;
  confidence: "low" | "medium" | "high";
  risk: "low" | "medium" | "high";
  actionType:
    | "review"
    | "schedule-stop"
    | "resize"
    | "delete"
    | "apply-policy"
    | "generate-terraform";
  status: "open" | "dismissed" | "approved" | "applied" | "failed";
  evidence: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};
```

Each recommendation must show:
- What was detected
- Why it matters
- Estimated monthly cost
- Estimated monthly saving
- Confidence level
- Risk level
- Suggested action
- Evidence
- Last observed time

Do not use fake savings estimates in production.
If provider pricing data is incomplete, label the amount as estimated.

Required actions:
- Dismiss with a reason
- Snooze
- Mark as accepted risk
- Generate Terraform suggestion
- Create approval request
- Apply action only when safe and explicitly approved

---

### Module F — Security Posture Management

Initial security checks:

#### Storage
- Public bucket
- Missing encryption
- Missing versioning where applicable
- Missing lifecycle policy
- Logging disabled

#### Network
- SSH open to the public internet
- RDP open to the public internet
- Database port open to the public internet
- Overly permissive security group
- Public load balancer without documented exposure

#### Identity
- Root account usage
- MFA not enabled
- Excessive permissions
- Unused access keys
- Long-lived credentials
- Publicly exposed service account

#### Monitoring
- Audit logging disabled
- Missing flow logs
- Missing alerting configuration

Security finding shape:

```ts
type SecurityFinding = {
  organizationId: string;
  cloudAccountId: string;
  provider: "aws" | "azure" | "gcp";
  checkId: string;
  title: string;
  description: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  resourceId: string;
  resourceType: string;
  region?: string;
  evidence: Record<string, unknown>;
  remediationGuidance: string;
  terraformFix?: string;
  cliFix?: string;
  status: "open" | "acknowledged" | "resolved" | "ignored";
  ignoredReason?: string;
  firstDetectedAt: Date;
  lastDetectedAt: Date;
  resolvedAt?: Date;
};
```

Required UI:
- Security score
- Findings by severity
- Findings by provider
- Findings by category
- Open/resolved/ignored tabs
- Finding detail page
- Evidence
- Remediation guidance
- Terraform fix
- CLI fix
- Mark resolved
- Ignore with reason
- Export CSV/XLSX
- Audit trail

Security principles:
- Do not automatically fix high-risk findings.
- Show a dry-run or preview before changing infrastructure.
- Require admin approval for remediation.
- Require 2FA for destructive actions.
- Log actor, timestamp, resource, action, and result.

---

### Module G — Governance and Policy Engine

Add built-in policies first. Do not build a complex custom policy language in the first version.

Initial built-in policies:
- No public storage bucket
- No public SSH access
- No public database port
- Production resources must have an owner tag
- Production resources must have an environment tag
- Production resources must be encrypted
- Non-production resources must have a schedule
- Audit logging must be enabled

Policy result:
- compliant
- non-compliant
- not-applicable
- error

Policy screen:
- Policy list
- Enabled/disabled state
- Severity
- Number of affected resources
- Last evaluated time
- Policy detail
- Exceptions
- Owner
- Remediation instructions

---

### Module H — Approval-Based Remediation

All infrastructure changes must follow this flow:

1. User selects an action.
2. System displays the exact target resource.
3. System displays expected effect.
4. System displays risk and estimated impact.
5. User submits an approval request.
6. Authorized Admin reviews request.
7. Admin approves or rejects.
8. If approved, system executes the action.
9. System records the result.
10. System refreshes the affected resource.
11. System provides rollback guidance where possible.

Approval model:

```ts
type ActionRequest = {
  organizationId: string;
  requestedBy: string;
  approvedBy?: string;
  actionType: string;
  provider: string;
  cloudAccountId: string;
  resourceId: string;
  payload: Record<string, unknown>;
  risk: "low" | "medium" | "high";
  status: "pending" | "approved" | "rejected" | "executing" | "completed" | "failed";
  reason: string;
  result?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};
```

Never allow:
- Client-side-only authorization
- Unauthenticated cloud actions
- Destructive action without confirmation
- Destructive action without audit log
- Hidden background changes
- Credentials sent to the browser

---

### Module I — Executive Dashboard and Reports

Create a simple dashboard for founders, CTOs, and managers.

Executive dashboard must answer:

1. How much are we spending?
2. Is spending increasing?
3. Where is the money going?
4. How much can we save?
5. What are our highest security risks?
6. What should we do next?

Required:
- Monthly spend
- Projected spend
- Savings opportunities
- Savings already achieved
- Security score
- Critical findings
- Resource growth
- Top cost drivers
- Recommended next actions
- Downloadable PDF/CSV/XLSX report
- Scheduled email report
- Shareable read-only report link

Do not overload the executive dashboard with low-level Kubernetes or API details.

---

### Module J — AI Copilot

The AI Copilot is an explanation and query layer, not an autonomous infrastructure operator.

Supported questions:
- Which resources cost the most this month?
- Why did our cloud cost increase?
- Show idle resources.
- Show security findings affecting production.
- What can we save this month?
- Which resources have no owner tag?
- Summarize our cloud health.
- Generate a Terraform fix for this finding.

AI requirements:
- Use only organization-scoped data.
- Do not send secrets or credentials to the AI provider.
- Use structured tool calls where possible.
- Show data source and timestamp.
- Return "insufficient data" when appropriate.
- Never invent costs or findings.
- Never execute destructive actions directly.
- Require explicit approval for any action.
- Log AI query and response metadata.
- Apply rate limits.
- Add prompt injection protection for imported content.

AI response format:

```ts
type CopilotResponse = {
  answer: string;
  confidence?: "low" | "medium" | "high";
  dataSources: {
    type: string;
    count: number;
    lastUpdated?: string;
  }[];
  suggestedActions?: {
    label: string;
    actionType: string;
    requiresApproval: boolean;
  }[];
  limitations?: string[];
};
```

---

### Module K — Kubernetes V2

Kubernetes is a secondary product module.

Implement in this order:

#### K1 — Deployments
- List deployments
- Namespace filter
- Desired replicas
- Available replicas
- Ready replicas
- Rollout status
- Scale deployment
- Rollout history
- Rollback with confirmation

#### K2 — Events and activity
- Normal and warning events
- Namespace filter
- Event type filter
- Time filter
- Pod crash detection
- OOMKilled detection
- ImagePullBackOff detection
- CrashLoopBackOff detection
- Scheduling failure detection

#### K3 — Metrics
- Node CPU
- Node memory
- Pod CPU
- Pod memory
- Requests vs limits
- Capacity warning thresholds
- Last metrics timestamp
- Graceful state when Metrics Server is unavailable

#### K4 — Pod management
- Restart pod
- Delete pod
- Admin-only destructive actions
- Confirmation
- 2FA
- Audit log
- Reason required
- Bulk actions with safe limits

#### K5 — Pod terminal
Implement last because of security risk.

Required:
- Admin-only
- Short-lived session
- WebSocket authentication
- Namespace and cluster authorization
- Idle timeout
- Session audit log
- Container selection
- No credential exposure
- Maximum session duration
- Clear warning before opening terminal

---

## 5. Billing and Subscription

Plans must be enforced technically, not just shown on a pricing page.

Suggested plans:

### Free
- 1 organization
- 1 cloud account
- 100 resources
- Basic inventory
- Limited security checks
- Limited history
- Community support

### Starter
- 3 cloud accounts
- 2,000 resources
- Cost analytics
- Security scanning
- Slack alerts
- Scheduled reports

### Growth
- More accounts and resources
- AI Copilot
- Savings recommendations
- Approval workflows
- Kubernetes features
- Advanced exports
- Priority support

### Enterprise
- SSO/SAML
- SCIM
- Custom roles
- Dedicated support
- Custom retention
- Private deployment
- SLA

Implement:
- Plan model
- Feature entitlements
- Usage limits
- Trial period
- Upgrade flow
- Graceful limit messages
- Billing webhook handling
- Subscription status
- Failed payment handling

Do not expose premium features based only on frontend checks.

---

## 6. Alerts and Integrations

Initial integrations:
- Email
- Slack
- Generic outbound webhook
- Jira or Linear

Alert types:
- Budget threshold reached
- Cost anomaly
- Critical security finding
- Sync failure
- Cloud account disconnected
- Kubernetes warning event
- Approval request pending

Required alert controls:
- Severity filter
- Deduplication
- Cooldown period
- Maintenance window
- Acknowledge
- Resolve
- Retry failed webhook
- HMAC signing
- Delivery history

---

## 7. Required Security Controls

Implement and verify:

- Authentication on every private route
- Organization membership checks
- Role-based authorization
- Tenant isolation
- CSRF protection where applicable
- Origin validation where applicable
- Rate limiting
- Input validation with Zod or equivalent
- Output sanitization
- SSRF protection
- Secure cookies
- Password hashing
- TOTP 2FA
- Secret encryption
- Audit logging
- Dependency scanning
- Error messages without secrets
- No credentials in frontend bundles
- No sensitive values in logs
- Secure headers
- Webhook signature validation
- Idempotency for background jobs
- Retry limits
- Timeout handling
- Database indexes
- Backup and restore process

All destructive actions must:
- Require appropriate role
- Require confirmation
- Require 2FA where configured
- Create an audit record
- Return a clear result
- Handle provider failure safely

---

## 8. Background Jobs and Sync

Separate background sync from request/response APIs.

Required job types:
- Cloud inventory sync
- Cost sync
- Security scan
- Recommendation generation
- Budget evaluation
- Alert dispatch
- Report generation
- Kubernetes metrics collection

Every job must have:
- Job ID
- Organization ID
- Cloud account ID if applicable
- Start time
- End time
- Status
- Error message
- Retry count
- Duration
- Last successful execution

Do not run long cloud scans inside normal HTTP requests.

Use:
- Queue or durable job abstraction
- Idempotency
- Backoff
- Timeouts
- Concurrency limits
- Per-organization isolation
- Provider API rate-limit handling

The UI must show:
- Last successful sync
- Current sync status
- Sync duration
- Last error
- Retry action where appropriate

---

## 9. Database Requirements

Every organization-scoped model must have:
- organizationId
- createdAt
- updatedAt

Add indexes for:
- organizationId
- organizationId + provider
- organizationId + status
- organizationId + createdAt
- organizationId + resourceId
- organizationId + cloudAccountId

Avoid unbounded data growth:
- Add retention policies for raw metrics
- Aggregate historical metrics
- Archive old job logs
- Limit audit log payload size
- Do not store full provider responses unnecessarily

---

## 10. UX Requirements

Every page must have:
- Loading state
- Empty state
- Error state
- Permission-denied state
- Mobile-responsive layout
- Accessible buttons and labels
- Keyboard navigation where practical
- Clear confirmation dialogs
- Toast feedback
- Pagination for large lists
- Search and filters
- Last updated timestamp

Design language:
- Professional B2B SaaS
- Dark/light mode if existing architecture supports it
- Clean cards
- Clear severity colors
- Avoid excessive gradients and decorative UI
- Prioritize data clarity and actionability

Critical UI principle:
Every major dashboard page should answer:
"What should the user do next?"

---

## 11. Implementation Phases

### Phase 0 — Repository Audit

Tasks:
1. Inspect all source files.
2. Identify actual routes, models, APIs, components, and providers.
3. Run the application.
4. Run lint, type-check, and tests.
5. Create:
   - docs/REPOSITORY_AUDIT.md
   - docs/FEATURE_MATRIX.md
   - docs/IMPLEMENTATION_STATUS.md
6. Mark every claimed feature as:
   - Complete
   - Partial
   - Backend only
   - UI only
   - Mock
   - Broken
   - Missing

Acceptance criteria:
- No implementation changes except documentation.
- Actual project status is clearly documented.
- All existing environment variables are listed.
- All routes and models are catalogued.

---

### Phase 1 — Product Foundation

Tasks:
- Verify authentication
- Verify organizations
- Verify memberships and roles
- Verify organization switching
- Add tenant-isolation tests
- Add audit log utilities
- Add common error handling
- Add request validation
- Add feature flag/entitlement foundation
- Add documentation for local setup

Acceptance criteria:
- Viewer cannot perform admin actions.
- User cannot access another organization.
- Unauthorized API requests return correct status.
- Organization data is never mixed.
- Existing features continue to work.

---

### Phase 2 — Cloud Connection Reliability

Tasks:
- Audit AWS/Azure/GCP adapters
- Implement connection validation
- Improve credential encryption
- Add read-only permission checks
- Add connection status UI
- Add last sync and error information
- Add disconnect flow
- Add connection audit logs

Acceptance criteria:
- A valid connection can be tested.
- An invalid connection gives a useful error.
- Credentials are never returned to the frontend.
- Disconnect removes or invalidates credentials safely.
- Connection status persists correctly.

---

### Phase 3 — Inventory and Sync

Tasks:
- Normalize resource data
- Implement provider adapters
- Implement inventory sync job
- Add sync status
- Add inventory filters
- Add resource detail pages
- Add pagination and indexes

Acceptance criteria:
- Real provider data appears when credentials are configured.
- Demo mode is clearly labelled when used.
- Duplicate resources are not created on repeated syncs.
- Sync failures are visible.
- Inventory is organization-scoped.

---

### Phase 4 — Cost Intelligence

Tasks:
- Normalize cost records
- Implement current month spend
- Implement service/provider/account breakdown
- Implement historical trend
- Implement forecast
- Implement anomaly detection
- Implement budget thresholds
- Implement CSV/XLSX exports

Acceptance criteria:
- Cost data has source and timestamp.
- Charts reflect real stored data.
- Anomalies can be explained.
- Budget alerts are deduplicated.
- Exported data matches dashboard filters.

---

### Phase 5 — Savings Recommendations

Tasks:
- Add recommendation model
- Implement idle resource detection
- Implement underutilized resource detection
- Implement unattached disk detection
- Implement unused public IP detection
- Implement non-production schedule detection
- Add savings dashboard
- Add dismiss/snooze/accept-risk flow
- Add Terraform suggestion generation

Acceptance criteria:
- Every recommendation includes evidence.
- Savings are labelled estimated when necessary.
- Recommendation status persists.
- Dismissal requires a reason.
- No fake recommendations are shown as real.

---

### Phase 6 — Security Posture

Tasks:
- Implement security check framework
- Add storage checks
- Add network checks
- Add identity checks
- Add logging checks
- Add security score
- Add finding detail page
- Add remediation guidance
- Add CSV/XLSX export
- Add Slack/email alerts for critical findings

Acceptance criteria:
- Findings are reproducible from provider data.
- Findings have severity and evidence.
- Resolved findings are not incorrectly shown as open.
- Critical alerts are deduplicated.
- All status changes are audited.

---

### Phase 7 — Approval-Based Remediation

Tasks:
- Add action request model
- Add approval UI
- Add admin authorization
- Add 2FA confirmation
- Add dry-run preview
- Add safe low-risk actions
- Add execution logs
- Add failure handling
- Add rollback guidance

Start with safe actions only:
- Stop non-production VM
- Apply schedule tag
- Remove unused public IP
- Generate Terraform patch

Do not initially implement automatic destructive deletion.

Acceptance criteria:
- No action can execute without authorization.
- Every action is auditable.
- Provider failure does not appear as success.
- UI clearly shows pending, approved, executing, completed, and failed states.

---

### Phase 8 — Executive Reports

Tasks:
- Build executive dashboard
- Add top cost drivers
- Add savings opportunity summary
- Add security summary
- Add recommended next actions
- Add PDF/CSV/XLSX reports
- Add scheduled email reports
- Add read-only report links

Acceptance criteria:
- A founder or CTO can understand the dashboard without cloud expertise.
- Report numbers match the main dashboard.
- Shareable links do not expose private administrative actions.
- Report access can be revoked.

---

### Phase 9 — AI Copilot

Tasks:
- Audit existing AI implementation
- Add structured query tools
- Add organization-scoped context
- Add data source references
- Add rate limits
- Add prompt injection protections
- Add safe action suggestions
- Add AI audit metadata
- Add “insufficient data” handling

Acceptance criteria:
- AI never invents values.
- AI cannot directly execute destructive actions.
- AI responses show data freshness.
- Users cannot query another organization.
- Secrets are never sent to the AI provider.

---

### Phase 10 — Kubernetes V2

Implement in this order:
1. Deployment management
2. Kubernetes events
3. Metrics
4. Pod restart/delete
5. Pod terminal

Each feature must have:
- Cluster authorization
- Namespace controls
- Audit logging
- Loading/error states
- Provider failure handling
- Admin restrictions where required

Do not implement the terminal before the other Kubernetes features are stable and security-reviewed.

---

### Phase 11 — Billing and Commercial Readiness

Tasks:
- Implement plan entitlements
- Enforce usage limits
- Add trial flow
- Add upgrade flow
- Add subscription status
- Add payment webhook handling
- Add failed payment handling
- Add usage dashboard
- Add pricing page connected to real entitlements

Acceptance criteria:
- Free plan limits are enforced server-side.
- Premium features cannot be unlocked by changing frontend state.
- Subscription changes are audited.
- Existing users do not unexpectedly lose access.

---

### Phase 12 — Production Readiness

Tasks:
- Add observability
- Add structured logs
- Add error tracking
- Add uptime checks
- Add database backup documentation
- Add restore test
- Add security headers
- Add rate-limit monitoring
- Add dependency and vulnerability scanning
- Add load tests for important APIs
- Add deployment runbook
- Add incident response document
- Add customer data deletion/export flow

Acceptance criteria:
- Health endpoint works.
- Failure states are visible.
- Backups and restore are documented and tested.
- Security-sensitive operations are logged.
- Deployment can be repeated from a clean environment.

---

## 12. Definition of Done

A feature is done only when all of the following are true:

### Backend
- Database model exists if needed.
- API endpoint exists.
- Authentication is enforced.
- Organization authorization is enforced.
- Role authorization is enforced.
- Input validation exists.
- Error handling exists.
- Audit logging exists for sensitive actions.
- Rate limiting exists where required.
- Tests or a documented manual test exist.

### Frontend
- Real API integration exists.
- Loading state exists.
- Empty state exists.
- Error state exists.
- Permission state exists.
- Responsive layout exists.
- Success and failure feedback exists.
- No hardcoded production data exists.
- No fake success message exists.

### Operations
- Environment variables are documented.
- Migration or index changes are documented.
- Background jobs are documented.
- Monitoring impact is documented.
- Known limitations are documented.

---

## 13. Required Documentation Files

Create and maintain:

- README.md
- docs/REPOSITORY_AUDIT.md
- docs/FEATURE_MATRIX.md
- docs/IMPLEMENTATION_STATUS.md
- docs/ARCHITECTURE.md
- docs/SECURITY.md
- docs/CLOUD_CONNECTIONS.md
- docs/BACKGROUND_JOBS.md
- docs/BILLING.md
- docs/DEPLOYMENT.md
- docs/INCIDENT_RESPONSE.md
- docs/DECISIONS.md
- CHANGELOG.md

---

## 14. AI Agent Working Protocol

For each phase:

1. Restate the objective.
2. Inspect related existing code.
3. Create a short implementation plan.
4. List files likely to change.
5. Implement the smallest complete slice.
6. Run formatting.
7. Run lint.
8. Run type-check.
9. Run tests.
10. Fix errors.
11. Update documentation.
12. Provide manual test instructions.
13. Stop and wait for approval before starting the next phase.

Do not continue automatically through all phases.

At the end of each phase, return this format:

```text
PHASE: [number and name]
STATUS: Complete / Partial / Blocked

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

---

## 15. Final Product Positioning

Final startup pitch:

"Panoptes helps startups and growing engineering teams reduce cloud waste and fix security risks across AWS, Azure, and GCP from one secure dashboard. It connects cloud accounts in minutes, identifies expensive and risky resources, explains what needs attention, and provides approval-based actions with complete audit trails."

Short pitch:

"Panoptes is an affordable multi-cloud FinOps and security control plane for startups."

Key measurable outcomes:
- Estimated monthly savings
- Actual savings achieved
- Critical security risks resolved
- Cloud accounts connected
- Resources monitored
- Time saved per month
- Cost anomalies detected
- Compliance with internal policies

Do not market unsupported functionality.
Only claim features that are implemented, tested, and available in the deployed product.
```

---

## Is file ko AI IDE mein kaise use karna hai?

Project root mein file save karne ke baad AI IDE ko yeh first prompt do:

```text
Read PANOPTES_BUILD_PLAN.md completely.

Do not implement features yet.

Start with Phase 0 — Repository Audit only.

Inspect the actual repository, run the project, identify the real architecture, and create:

1. docs/REPOSITORY_AUDIT.md
2. docs/FEATURE_MATRIX.md
3. docs/IMPLEMENTATION_STATUS.md

Clearly separate:
- Working features
- Partial features
- Mock/demo features
- Backend-only features
- UI-only features
- Broken features
- Missing features

Do not make product-code changes in this phase.
Do not claim that README features are implemented until verified.

At the end, provide the required phase report from PANOPTES_BUILD_PLAN.md and stop.
```

Phase 0 ke baad next prompt:

```text
Use PANOPTES_BUILD_PLAN.md as the source of truth.

Review the Phase 0 audit and implement Phase 1 only:
Product Foundation.

Before coding:
1. Explain the implementation plan.
2. List files you will change.
3. Identify possible risks.

Then implement:
- Authentication verification
- Organization authorization
- Role-based access
- Tenant isolation
- Audit log utilities
- Input validation
- Common API error handling

Do not start Phase 2.
Run lint, type-check, and tests.
Update the required documentation.
Return the required phase report and stop.
```

Us ke baad har phase ke liye simple prompt:

```text
Implement only Phase [NUMBER] from PANOPTES_BUILD_PLAN.md.

First inspect the existing implementation and avoid duplication.
Use real data where configured.
Do not use fake production success responses.
Follow all security, tenancy, authorization, validation, audit, and testing requirements.

After implementation:
- Run formatting
- Run lint
- Run type-check
- Run tests
- Update documentation
- Report changed files, APIs, database changes, environment variables, tests, manual verification steps, and limitations

Do not start the next phase.
```

---

## Sab se important implementation order

Aap ke project ke liye main yeh exact order recommend karunga:

1. **Repository audit**
2. **Multi-tenancy and authorization verification**
3. **Cloud account connection reliability**
4. **Inventory and sync**
5. **Cost dashboard**
6. **Cloud waste detection**
7. **Security findings**
8. **Approval-based remediation**
9. **Executive reports**
10. **AI Copilot improvement**
11. **Kubernetes V2**
12. **Billing and paid plans**
13. **Production security and deployment readiness**

Is order se product ka core pitch clear rahega:

> **Connect cloud → discover cost/security issues → show measurable savings → safely fix issues → generate report.**

Aur haan, is document se project ka exact purpose clear ho jayega. Lekin AI IDE ko existing code verify karna hoga, kyunki aapka current README “planned”, “backend ready”, aur “production-ready” features ko ek hi level par show kar raha hai. Is plan ka pehla phase isi confusion ko remove karega