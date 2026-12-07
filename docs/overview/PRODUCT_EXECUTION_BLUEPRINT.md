# Panoptes — Real-World Product & Engineering Execution Blueprint

> **Purpose of this document:** Transform Panoptes from a broad "6-modules-in-1" engineering prototype into a **focused, defensible, revenue-ready B2B SaaS product** grounded in 2026 infrastructure reality.
>
> **Audience:** Engineering leads & AI coding agents working in `d:\client\Panoptes`. Implement **one phase at a time**, never skipping verification or breaking existing security invariants.

---

## 0. Agent Operating Protocol (Mandatory Rules)

Any coding agent reading this file **MUST** follow these execution rules:

1. **Read before writing:** Before editing any phase, inspect all referenced files in `src/` to verify current symbol names, Mongoose indexes, and Zod schemas. Never assume documentation matches code.
2. **One Phase at a Time:** Complete a single Phase end-to-end (schema -> lib -> API route -> UI -> tests -> verification), then stop and report before starting the next phase.
3. **Preserve Non-Negotiable Security Invariants:**
   - **Tenant isolation:** Every MongoDB query on org-owned data MUST scope via `organizationId` (or org-owned `cloudAccountId` / `k8sClusterId`). Return `404` on foreign/invalid ObjectIds (never leak existence).
   - **Credential vaulting:** `encryptedCredentials` (`select: false` on `CloudAccount`) and `encryptedKubeconfig` MUST stay AES-256-GCM encrypted in MongoDB, decrypted only inside provider/K8s factories, and redacted (`src/lib/redact.ts`) from logs, errors, and AI prompts.
   - **Mutation guards:** Every `POST`/`PATCH`/`DELETE` API route MUST call `crossOriginGuard(req)`, `requireSession()`, `requireWriteAccess()` (or stricter owner/admin check), `readJsonBody(req, JSON_BODY_LIMIT)`, Zod validation, and `logAudit()`. Destructive actions require `requireTwoFactorForDestructive()`.
   - **No fake metrics / fake success:** Never return fabricated utilization, fake savings, or fake "ok" states when provider permissions or metrics are unavailable. Always record coverage gaps via `CollectionHealth`.
4. **Verification Gate After Every Phase:**
   - `npm run typecheck` (exit `0`)
   - `npm run lint` (exit `0`, zero warnings/errors)
   - `npm test` (all suites passing, plus new tests covering the phase)
   - `npm run build` (clean Next.js production build)

---

## 1. Strategic Diagnosis: Why Panoptes Must Sharpen Its Wedge

### 1.1 Current State (Verified Codebase Audit)
Panoptes already has strong infrastructure fundamentals:
- Multi-tenant `Organization` + `OrgMembership` + RBAC + Passkeys + TOTP 2FA + Scoped `ApiKey` + IP allowlists + AES-256-GCM vault + Stripe billing.
- Real SDKs for AWS (`ec2`, `s3`, `iam`, `cost-explorer`), GCP (`compute`, `storage`, `bigquery`), Azure (`arm-compute`, `arm-storage`, `arm-network`, `arm-consumption`), DigitalOcean, Hetzner, Linode, and Kubernetes (`@kubernetes/client-node`).
- Approval workflows (`ActionRequest`) with dry-run previews and real remediation execution (`vm_start/stop/restart/resize`, `bucket_block_public`, `sg_revoke_rule`, `k8s_rollback`, `k8s_restart_deployment`).

### 1.2 Critical Gaps Blocking Real Customers Today (Verified in Code)
1. **Blind Optimization (`src/lib/optimization/idleDetector.ts`, `rightSizer.ts`):**
   - `idleDetector.ts` emits `utilizationMeasured: false`, `confidence: "low"`, guessing idleness solely from missing `"prod"` tags and a static `HOURLY_COST_ESTIMATES` map.
   - `rightSizer.ts` (`DOWNSIZE_MAP`) suggests smaller instance types **without CPU, Memory, or Network metrics**. No production engineer will downsize a server on blind guesswork.
2. **Monthly-Only Billing Granularity (`src/models/CostRecord.ts`, `src/lib/ai/anomaly.ts`, `src/lib/optimization/forecaster.ts`):**
   - Costs are aggregated into **monthly** buckets (`periodStart` = 1st of month). A misconfigured NAT gateway, runaway autoscaler, or infinite AI loop burning $3,000 in a day is caught way too late by monthly averages (`MIN_BASELINE_AMOUNT = 10`, `DEFAULT_ANOMALY_THRESHOLD_PERCENT = 40`).
   - Forecasting is basic OLS linear regression over 6 monthly points — no daily run-rate burn calculation or runway alerting.
3. **2026 Spending Blind Spot (AI / LLM & SaaS Unit Costs):**
   - Modern startups and agencies spend heavily on **OpenAI, Anthropic, AWS Bedrock, Groq, MongoDB Atlas, Vercel**, alongside EC2/Droplets/Hetzner VMs. Tracking only VMs + S3 misses where budgets actually blow up in 2026.
4. **Serverless Deployment vs `node-cron` Conflict (`src/instrumentation.ts`, `src/lib/sync/scheduler.ts`, `src/lib/rateLimit.ts`):**
   - `scheduler.ts` uses in-process `node-cron`, and `rateLimit.ts` uses an in-memory `globalThis` `Map`.
   - On **Vercel serverless**, background `node-cron` jobs do NOT stay alive across idle periods, causing scheduled syncs, auto-stop VM schedules (`VmSchedule`), trial transitions, and delivery retries to silently stall. There are no authenticated HTTP cron endpoints (`CRON_SECRET`) or standalone worker entrypoints.
5. **Shallow Differentiation Across Too Many Modules:**
   - **CSPM (`src/lib/security/rules.ts`):** Only 7 finding types vs 400+ in open-source Prowler. Keep it clean & honest, do NOT try to out-Wiz Wiz.
   - **IaC Drift (`src/lib/drift/comparator.ts`):** Manual JSON upload comparing 3 fields (`instanceType`, `region`, `status`) on `vm`/`storage`. Keep working, do NOT sink months into competing with Spacelift.
   - **Enterprise Gates (`src/lib/billing/entitlements.ts`):** `sso_saml`, `scim`, `custom_roles` exist as entitlement flags without implementation (`LandingPage.tsx` notes "In development").
6. **Minor Security / Hygiene Gaps to Close:**
   - `src/app/api/audit-logs/export/route.ts` lacks CSV formula-injection escaping (`=`, `+`, `-`, `@`, tab, CR prefixes) and lacks `Cache-Control: private, no-store`.

---

## 2. Target Product Positioning (The Winning Wedge)

**Stop pitching Panoptes as "Everything for Cloud + Security + K8s + AI for $29/mo."**
Re-position and engineer Panoptes into a **high-urgency painkiller** for two underserved segments:

### Primary ICP: Multi-Client Dev Agencies, Fractional CTOs & Lean Multi-Cloud Teams (5–100 engineers)
Why this wedge wins immediately:
- Incumbents (Vantage, CloudHealth, Wiz) either ignore **Hetzner / DigitalOcean / Linode** or price for mid-market/enterprise ($500–$2,000+/mo).
- Agencies & lean SaaS teams run **client/staging environments across AWS, DO, Hetzner, Linode, GCP/Azure + AI APIs** and constantly suffer from:
  1. Staging VMs left running 24/7 after hours/weekends.
  2. Unexpected daily cloud + LLM API spend spikes discovered only on end-of-month invoices.
  3. Zero governance when junior devs restart/resize prod servers or modify security groups (no audit trail or client/lead approval).
  4. Trust resistance to hosted SaaS holding cloud write keys -> solved by **Self-Hosted VPC Docker Deployment + Read-Only-First Onboarding**.

### Core Product Promise:
> **"Evidence-backed cloud + AI cost guardrails, off-hours auto-stop savings, and two-person change approvals across AWS, GCP, Azure, DigitalOcean, Hetzner, Linode, and Kubernetes — self-hostable in your own VPC in 5 minutes."**

---

## 3. Execution Roadmap (Phased Engineering Plan)

Implement strictly in order **Phase 1 -> Phase 8**.

---

### Phase 1: Immediate Security & Production Runtime Fixes (Serverless/Worker Reliability + Audit Export)
**Goal:** Eliminate silent production bugs before building new capabilities.

#### 1.1 Fix Audit Log CSV Formula Injection & Cache Headers
- **File:** `src/app/api/audit-logs/export/route.ts`
- **Changes:**
  - Prefix any exported CSV cell whose string begins with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'` (or extract/reuse shared CSV sanitization helper across `resources/export`, `security/export`, `optimization/recommendations/export`, `billing/export`, `audit-logs/export`).
  - Quote all CSV cells consistently (`date`, `action`, `context`).
  - Add `"Cache-Control": "private, no-store"` to response headers.
- **Test:** Add unit test `src/app/api/audit-logs/__tests__/export.route.test.ts` testing formula injection payloads (`=cmd|'/C calc'!A0`, `+1+1`, `@SUM(...)`), auth check, retention clamping, and `Cache-Control` header.

#### 1.2 Decouple Cron Jobs from Process Memory (Vercel + Docker Worker Dual Support)
- **Problem:** `node-cron` in `src/instrumentation.ts` fails on serverless platforms (Vercel).
- **Files to add/update:**
  - `src/lib/authCron.ts` (new): Constant-time HMAC/bearer comparison verifying `Authorization: Bearer ${process.env.CRON_SECRET}`. Fail closed (`503`) if `CRON_SECRET` is unset in serverless mode.
  - `src/app/api/cron/sync/route.ts` (new, `POST`/`GET`): Executes `syncAll()`, `syncAllK8s()`, and `scanAllAccounts()` sequentially/bounded with `maxDuration` awareness and lock guard.
  - `src/app/api/cron/schedules/route.ts` (new, `POST`/`GET`): Executes `processDueSchedules()` and `processDueDeliveries()`.
  - `src/app/api/cron/lifecycle/route.ts` (new, `POST`/`GET`): Executes `runTrialLifecycle()`, `processDueScheduledReports()`, and GDPR `deletionScheduledAt` purge sweep (see Phase 7).
  - `src/instrumentation.ts` + `src/lib/sync/scheduler.ts`: Only start in-process `node-cron` when `process.env.ENABLE_IN_PROCESS_CRON === "true"` (default `"true"` in Docker, `"false"` on Vercel where `VERCEL === "1"`).
  - `vercel.json` (new): Configure Vercel Cron schedules hitting `/api/cron/schedules` (every 1–5 min per plan), `/api/cron/sync` (every 15 min), `/api/cron/lifecycle` (hourly), OR document external cron (GitHub Actions / Upstash QStash / Coolify) for Vercel Hobby.
  - `src/lib/sync/distributedLock.ts` (new): Lightweight Mongo-backed lease collection (`CronLock` with `{ key, lockedUntil }` atomic `findOneAndUpdate`) so overlapping serverless or multi-replica Docker containers never run duplicate VM auto-stops or duplicate alert emails!

#### 1.3 Persistent Mongo-Backed Rate Limiting (Optional Redis, Zero-Infra Mongo Fallback)
- **File:** `src/lib/rateLimit.ts` + new model `src/models/RateLimitBucket.ts`
- **Problem:** In-memory `globalThis` `Map` resets on every serverless cold start.
- **Changes:** Keep fast in-memory path for tests (`NODE_ENV === "test"` or mock mode), and add Mongo atomic `$inc` fixed-window counter with TTL index (`expiresAt`) for auth, 2FA, AI query, and sync routes when `MONGODB_URI` is active (with non-blocking fallback if DB hiccups on public routes).

---

### Phase 2: Real Utilization Metrics -> Evidence-Backed Right-Sizing & Idle Detection
**Goal:** Replace blind guesswork (`utilizationMeasured: false`) with **actual CPU, Memory, and Network utilization metrics** so engineers trust Panoptes recommendations.

#### 2.1 Extend `CloudProvider` Contract & `Resource` Model
- **File:** `src/lib/providers/types.ts`
  - Add `NormalizedResourceMetrics`:
    ```ts
    export interface NormalizedResourceMetrics {
      externalId: string;
      windowDays: number; // e.g. 14
      cpuAvgPercent: number | null;
      cpuMaxPercent: number | null;
      memoryAvgPercent: number | null; // null if agent/metrics unavailable
      networkInBytesAvgPerDay: number | null;
      networkOutBytesAvgPerDay: number | null;
      diskReadOpsAvgPerDay?: number | null;
      observedPoints: number;
      collectedAt: Date;
    }
    ```
  - Add optional `getVmMetrics?(externalIds: string[], windowDays?: number): Promise<NormalizedResourceMetrics[]>` to `CloudProvider` (optional so existing adapters compile while rolling out incrementally).
- **File:** `src/models/Resource.ts`
  - Add `metrics` subdocument (`cpuAvgPercent`, `cpuMaxPercent`, `memoryAvgPercent`, `networkInBytesAvgPerDay`, `networkOutBytesAvgPerDay`, `windowDays`, `observedPoints`, `metricsUpdatedAt`) so `/api/resources` and optimization scans read cached telemetry without hitting live cloud APIs.

#### 2.2 Implement Real Metrics Collection in Cloud Adapters
- **AWS (`src/lib/providers/aws.ts`):**
  - Add `@aws-sdk/client-cloudwatch` (`GetMetricDataCommand` — batch up to 500 metrics per API call to avoid N+1 throttling!).
  - Fetch 14-day `CPUUtilization` (Average & Maximum), `NetworkIn`, `NetworkOut` per running EC2 instance.
  - Record `CollectionHealth` issue (`scope: "metrics"` or `"inventory"`) if `cloudwatch:GetMetricData` permission is denied — never fail the sync.
- **GCP (`src/lib/providers/gcp.ts`):**
  - Add `@google-cloud/monitoring` (`MetricServiceClient.listTimeSeries`) for `compute.googleapis.com/instance/cpu/utilization` and network bytes over 14 days.
- **Azure (`src/lib/providers/azure.ts`):**
  - Add `@azure/arm-monitor` (`MonitorClient.metrics.list`) for `Percentage CPU`, `Network In Total`, `Network Out Total`.
- **DigitalOcean & Hetzner & Linode (`digitalocean.ts`, `hetzner.ts`, `linode.ts`):**
  - DigitalOcean `/v2/monitoring/metrics/droplet/cpu` & bandwidth; Hetzner `/v1/servers/{id}/metrics`; Linode `/v4/linode/instances/{id}/stats`.
- **Kubernetes (`src/lib/k8s/provider.ts`):**
  - You already parse Metrics Server (`normalizeNodeMetrics`, `normalizePodMetrics`). Persist pod/node CPU & memory request vs actual usage ratio so over-provisioned K8s deployments (`requested >> used`) surface real savings recommendations!
- **Mock Provider (`src/lib/providers/mock.ts`):**
  - Deterministically generate realistic 14-day CPU/network profiles (e.g. ~3% CPU idle dev boxes, ~12% over-provisioned boxes, ~75% healthy prod boxes) so demos accurately showcase metric-backed savings.

#### 2.3 Upgrade `idleDetector.ts` and `rightSizer.ts`
- **Files:** `src/lib/optimization/idleDetector.ts`, `src/lib/optimization/rightSizer.ts`
- **Logic Upgrade:**
  - **When `metrics` exist (`observedPoints >= 24`):**
    - Flag `idle_resource` ONLY when `cpuMaxPercent < 5` AND `cpuAvgPercent < 2` AND `networkOutBytesAvgPerDay < 5_000_000` (5 MB/day) over 14 days. Set `confidence: "high"`, `utilizationMeasured: true`, and include real evidence (`14d avg CPU 1.1%, max 3.4%, net out 0.8 MB/day`) in `metadata` and `description`.
    - Flag `right_size` ONLY when `cpuMaxPercent < 35` AND `cpuAvgPercent < 20` (and `memoryAvgPercent < 40` if available). Set `confidence: "high"`. If CPU regularly spikes >70%, do NOT recommend downsizing!
  - **When `metrics` are unavailable (`cpuAvgPercent === null`):**
    - Explicitly mark `confidence: "needs_telemetry"` (or keep `"low"`), badge in UI as **"Estimated (No CloudWatch/Monitor Telemetry)"**, and provide a 1-click IAM policy snippet telling the operator the exact read permission needed (`cloudwatch:GetMetricData`).
- **Pricing Table Upgrade:**
  - Expand `HOURLY_COST_ESTIMATES` OR cross-reference actual billed EC2/Compute/Droplet spend from `CostRecord` / provider pricing data so savings estimates match real instance pricing across AWS/GCP/Azure/DO/Hetzner/Linode.
- **UI Upgrade (`src/app/(dashboard)/optimization/page.tsx`):**
  - Display 14-day `CPU Avg / Max` and `Net/day` sparkline/badges on every recommendation card, plus a filter for `"High-Confidence (Telemetry Verified)"` vs `"Unverified"`.

---

### Phase 3: Daily Cost Granularity + Modern AI / SaaS Spend Tracking + Actionable Anomaly Alerts
**Goal:** Catch runaway bills in **hours/1 day** instead of 20 days later, and track **AI/LLM & Managed Data spend** alongside cloud VMs.

#### 3.1 Upgrade `CostRecord` from Monthly-Only to Daily Granularity
- **File:** `src/models/CostRecord.ts`
  - Add `granularity: { type: String, enum: ["daily", "monthly"], default: "monthly", required: true }`.
  - Update compound unique index (with migration script `scripts/migrate-costrecord-granularity.ts`):
    `{ cloudAccountId: 1, service: 1, granularity: 1, periodStart: 1 }`.
- **Provider Cost Sync (`aws.ts`, `gcpBilling.ts`, `azure.ts`, `digitalocean.ts`, `linode.ts`):**
  - AWS Cost Explorer: request `Granularity: "DAILY"` for the trailing 30–60 days (1 API call returns daily service rows!) + monthly summary for 6 months if needed.
  - GCP BigQuery billing export: `GROUP BY DATE(usage_start_time), service` for trailing 30 days.
  - Azure Consumption: aggregate `usageDetails` by day (`date` field).
  - Sync engine (`src/lib/sync/engine.ts`): upsert daily `CostRecord` rows (`granularity: "daily"`), and keep `/api/billing/summary`, `/api/billing/trend`, `/api/billing/by-service` backward-compatible by summing daily rows for the selected window (or reading daily series directly for clean daily spend charts!).

#### 3.2 Upgrade Anomaly Detection & Burn-Rate Forecasting
- **File:** `src/lib/ai/anomaly.ts`
  - Compare **yesterday / rolling 24h–48h daily spend** per `{ provider, service }` against the **trailing 21-day median + MAD (or mean + 2*stddev)** for that same service and day-of-week!
  - Trigger `CostAnomaly` immediately when daily spend exceeds both `% threshold` (e.g., `+50%`) AND minimum dollar delta (e.g., `+$10/day`) so noise is suppressed while real runaway NAT Gateways / GPUs / LLM spikes fire within 1 sync cycle!
- **File:** `src/lib/optimization/forecaster.ts`
  - Replace naive 6-month OLS with **Daily Run-Rate + Day-of-Week Weighted Month-End Projection** (`spent_so_far + remaining_days * weighted_7d_daily_avg`) alongside multi-month trend, surfacing **"Projected Month-End Bill vs Budget"** on Dashboard & Alerts.

#### 3.3 Track 2026 AI / LLM & Modern Infrastructure Spend
- **Problem:** Startups blow budgets on OpenAI, Anthropic, Groq, and Managed DBs, not just EC2.
- **Files:**
  - `src/models/CloudAccount.ts`: Extend `CLOUD_PROVIDERS` and `BILLABLE_PROVIDERS` cleanly (or introduce `COST_SOURCE_PROVIDERS`) with `"openai"` and `"anthropic"` (read-only usage/cost API keys stored in the exact same AES-256-GCM vault!).
  - `src/lib/providers/openaiCost.ts` & `src/lib/providers/anthropicCost.ts`: Call official organization usage/cost endpoints (`/v1/organization/costs` for OpenAI, usage/cost endpoints for Anthropic; `listVMs()` & `listStorage()` return `[]`, `listDailyCosts()` returns model-level spend like `gpt-5`, `claude-sonnet`, embeddings).
  - Result: **Unified Cloud + AI Spend Dashboard** — answers "What did AWS + Hetzner + OpenAI + Anthropic cost us yesterday?" in one place, making Panoptes instantly relevant in 2026!

---

### Phase 4: Agency / Multi-Workspace Mode + Off-Hours Cost Guardrails (The #1 Painkiller Wedge)
**Goal:** Turn `OrgMembership` + `VmSchedule` into a killer workflow for **Agencies, MSPs, and Multi-Team Orgs**.

#### 4.1 Instant Workspace / Client Switcher UI & API
- **Current gap:** `OrgMembership` model supports a user belonging to multiple organizations, and `User.organizationId` holds active org, yet switching orgs cleanly from topbar + viewing an **Agency Rollup** across managed orgs is missing/incomplete.
- **Implement:**
  - `GET /api/organizations/mine`: Lists all `Organization`s where the user has an `OrgMembership` (with role, monthly spend, open critical findings, pending approvals count).
  - `POST /api/organizations/switch`: Validates `OrgMembership`, updates `User.organizationId` + `User.role`, refreshes active `UserSession`, writes `AuditLog`, returns refreshed context.
  - **Agency Portfolio Overview (`/portfolio` or `/agency` page):** Read-only cross-org summary card grid (only organizations the user is a member of) showing: Client Name, This Month Spend, Projected Month-End, Pending Approvals, Open Critical Alerts — click any client to switch into its isolated tenant workspace.
  - Strict tenant rule: Never mix individual resource rows across orgs on detail pages; each workspace remains strictly isolated.

#### 4.2 Smart Start/Stop Working-Hours Schedules (Stop Paying 168 hrs/wk for 45 hrs/wk Dev/Staging!)
- **Current gap:** `VmSchedule.ts` only supports a single daily `stop` time (`cronTime`), no `start` schedule, and no weekday-only skip (`Mon–Fri` vs `Sat–Sun`), meaning developers still have to manually wake up VMs every morning!
- **Files:** `src/models/VmSchedule.ts`, `src/app/api/schedules/`, `src/lib/sync/schedules.ts`, `src/app/(dashboard)/schedules/` (or VMs UI)
- **Changes:**
  - Support **Parking Windows**: `action: "stop" | "start"`, `daysOfWeek: number[]` (e.g. `[1,2,3,4,5]` Mon–Fri, or `[0,6]` weekend keep-stopped), `stopTime` + optional `wakeTime`, and **Auto-Estimated Monthly Savings** (`hourlyRate * parkedHoursPerMonth`, shown cleanly as `"Schedule savings estimate"`).
  - Support bulk tag-based rules (e.g. apply 19:00–08:00 + weekends park schedule to all VMs tagged `env:staging` / `env:dev`).
  - Handle DST safely using `Intl.DateTimeFormat` with IANA `timezone` and idempotent `lastRunWindowKey` (`YYYY-MM-DD-action`) so a retry never double-triggers.

---

### Phase 5: Actionable Slack/Webhook Governance + Agentic AI Copilot Upgrade
**Goal:** Bring approvals and root-cause triage where engineers actually live (Slack + tool-grounded AI), instead of passive dashboards.

#### 5.1 Interactive Slack Notifications & Block Kit Approval Links
- **Files:** `src/lib/notify/`, `src/app/api/slack/`
- Send rich Slack messages for:
  - Daily anomaly spikes (`+142% on AWS NAT Gateway: $84/day vs $34 baseline`)
  - Scheduled VM parking confirmations
  - Pending `ActionRequest` approvals with deep-link (`Approve / Dry-Run / Inspect` in console; optional signed Slack interactivity endpoint verified via `X-Slack-Signature` + HMAC timestamp + mandatory TOTP step-up link for destructive execution).

#### 5.2 Upgrade AI Copilot from Static 12K Summary to Grounded Tool-Using Analyst
- **Files:** `src/lib/ai/client.ts`, `src/lib/ai/context.ts`, `src/app/api/ai/query/route.ts`
- **Changes:**
  - Give the model **read-only structured database tools** (strictly scoped to `session.organizationId`):
    - `getDailySpendBreakdown(days, provider?)`
    - `getTopSpendingServices(days)`
    - `getIdleOrOverprovisionedVMs()` (reads real Phase 2 telemetry)
    - `getOpenAnomaliesAndAlerts()`
    - `getOpenSecurityAndDriftSummary()`
  - Allow creating a **Draft `ActionRequest`** (never executing directly!) when the user asks *"Create an approval request to resize staging-api from m5.xlarge to m5.large"* — user must still review the dry-run preview and go through normal 2-person approval + 2FA execution!
  - Multi-turn conversation persistence (scoped `AiConversation` or recent thread history in Mongo) instead of isolated 1-off prompts.

---

### Phase 6: Zero-Trust Onboarding & Self-Hosted VPC Packaging ("Solve the Credential Trust Wall")
**Goal:** Remove the #1 reason DevOps leads refuse to connect real AWS/K8s accounts.

1. **Read-Only First Onboarding & Minimal IAM Policy Generator:**
   - Update `src/components/OnboardingWizard.tsx` + `/docs`:
   - Split cloud permissions cleanly into **Tier 1: Read-Only Visibility** (recommended default — `ec2:Describe*`, `cloudwatch:GetMetricData`, `ce:GetCostAndUsage`, `s3:GetBucket*`, `iam:GetAccountSummary` — ZERO write permissions) and **Tier 2: Optional Guardrails & Remediation** (only needed if user enables auto-stop schedules or remediation approvals).
   - Add one-click downloadable Terraform module & CloudFormation/IAM JSON policy so customers attach a least-privilege IAM Role/User in 30 seconds instead of pasting Admin keys!
   - Support **AWS IAM Role Assumption (`sts:AssumeRole` with `ExternalId`)** in `src/lib/providers/aws.ts` (`@aws-sdk/client-sts`) so hosted SaaS customers never have to generate long-lived IAM User access keys!
2. **Production Self-Hosted VPC Bundle (`docker-compose.prod.yml`):**
   - Enhance `Dockerfile` and add `docker-compose.prod.yml` with:
     - Dedicated `worker` service (or sidecar cron calling `/api/cron/*` with `CRON_SECRET`)
     - Caddy/Nginx TLS reverse proxy example
     - Mandatory startup env validation (`NEXTAUTH_SECRET`, `CREDENTIAL_ENCRYPTION_KEY` never using demo defaults in `NODE_ENV=production`)
     - Automated `mongodump` backup cron script & restore runbook verification.

---

### Phase 7: Honest Plan Cleanup, GDPR Purge Completion & Pricing Alignment
**Goal:** Align every promise on pricing/marketing pages with 100% working backend enforcement.

1. **Complete GDPR Purge Background Job (`src/app/api/account/data/route.ts`, `User.ts`, `Organization.ts`):**
   - Currently `DELETE /api/account/data` sets `deletionScheduledAt` (30 days), and `Organization.ts` notes "a background purge job cascades deletion", which is not yet scheduled.
   - Implement `purgeExpiredDeletions()` called by `/api/cron/lifecycle` that hard-deletes expired orgs/users and cascades across `CloudAccount`, `K8sCluster`, `Resource`, `CostRecord`, `CostRecommendation`, `CostAnomaly`, `Alert`, `VmSchedule`, `IacState`, `DriftFinding`, `SecurityFinding`, `ActionRequest`, `OrgMembership`, `UserSession`, `ApiKey`, while preserving anonymized/minimal billing compliance ledger if required.
2. **Enterprise Readiness or Honest Scoping:**
   - Either implement real OIDC/SAML SSO (e.g. via NextAuth OIDC provider config per `Organization`) + remove `scim`/`custom_roles` from active selling copy until built, OR mark Enterprise strictly as **"Self-Hosted VPC License + Dedicated Onboarding + Custom Retention"** (without dangling unbuilt SaaS checkboxes).
3. **Value-Aligned Pricing (`src/lib/billing/plans.ts`, `LandingPage.tsx`):**
   - Align tiers with the real ICP:
     - **Free / Self-Hosted Core:** 1 workspace, 2 cloud accounts (read-only), daily spend & alerts, 7d audit log.
     - **Pro ($49/mo):** Unlimited cloud + AI accounts, real telemetry right-sizing, off-hours VM parking schedules, Slack alerts, AI Copilot, 90d audit log.
     - **Agency / Team ($149/mo):** Multi-workspace portfolio switcher, 25 team/client seats, approval workflows + 2FA governance, client-ready scheduled PDF/Excel reports, 365d audit log.

---

### Phase 8: End-to-End Integration Hardening & Launch Readiness
1. **Clean Up Non-Product Noise in Repo:**
   - Ensure `opspilot/` and `scratch/` are clearly excluded from production Docker builds (`.dockerignore`) and do not confuse contributors or users.
   - Update `README.md`, `docs/FEATURE_MATRIX.md`, `docs/IMPLEMENTATION_STATUS.md`, and `CHANGELOG.md` strictly to match verified code after each phase.
2. **Production Smoke Checklist (Must Pass Before Real Customer Onboarding):**
   - [ ] Test AWS AssumeRole read-only connection + CloudWatch 14d metrics + Cost Explorer daily sync on a real sandbox AWS account.
   - [ ] Test Hetzner + DigitalOcean account sync + off-hours parking schedule execution via `/api/cron/schedules`.
   - [ ] Test OpenAI / Anthropic read-only usage sync + daily spike Slack alert.
   - [ ] Test Agency multi-org switch + two-person approval + dry-run + 2FA execution + audit CSV export (verify zero formula injection).
   - [ ] Test `docker compose -f docker-compose.prod.yml up` cold start with real secrets + zero demo fallbacks.

---

## 4. Non-Goals (What Agents MUST NOT Waste Time On Right Now)

To keep product focus sharp and avoid the "inch deep, mile wide" trap:
- **DO NOT** build 300+ custom CSPM rules to compete with Wiz/Prowler — keep the existing 7 high-signal checks clean and accurate.
- **DO NOT** build full Terraform remote runner / GitOps PR execution to compete with Spacelift/env0 — keep uploaded `tfstate` drift check as a lightweight bonus utility.
- **DO NOT** build custom Kubernetes APM / distributed tracing to compete with Datadog — keep K8s focused on cluster inventory, resource request-vs-actual waste (using Metrics Server), pod restart, and safe deployment rollback.
- **DO NOT** implement full SCIM provisioning until at least 3 paying enterprise customers ask for it in writing.

---

## 5. Recommended First Sprint for Immediate Execution

If executing right now, start cleanly in this order:
1. **Sprint 1 (Phase 1):** Fix `audit-logs/export` CSV formula injection + cache headers -> add `CronLock` + `/api/cron/*` endpoints with `CRON_SECRET` -> make rate limiter Mongo-backed.
2. **Sprint 2 (Phase 2):** Add CloudWatch / GCP Monitoring / Azure Monitor / DO & Hetzner metrics -> make `idleDetector` and `rightSizer` telemetry-driven (`utilizationMeasured: true`).
3. **Sprint 3 (Phase 3):** Upgrade `CostRecord` to daily granularity -> add daily spike anomaly detection + OpenAI/Anthropic API spend adapters.
4. **Sprint 4 (Phase 4 & 6):** Ship Multi-Org Agency Switcher + Mon–Fri Parking Windows + AWS `AssumeRole` Read-Only IAM generator + `docker-compose.prod.yml`.
