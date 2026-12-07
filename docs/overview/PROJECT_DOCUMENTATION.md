# Panoptes — Complete Project Documentation

> Deep technical reference for the Panoptes codebase. For the quickstart
> (install, demo credentials, connecting real cloud accounts) see
> `README.md` — this document covers system design, architecture, data
> model, security, every feature module, the full API surface, background
> jobs, operations and known limitations.

---

## 1. Project Overview

**Panoptes is a unified multi-cloud operations dashboard.** It connects
AWS, GCP, Azure, DigitalOcean, Hetzner and Linode accounts, syncs their
virtual machines, storage and spend into MongoDB, and presents one
coherent view with live controls:

- **VMs** — sortable/filterable fleet table with start / stop / restart.
- **Storage** — unified bucket/container inventory across providers.
- **Billing** — cost trend, cost-by-service and provider-comparison charts.
- **Budget alerts** — overall or per-provider spend thresholds with
  optional e-mail notification.
- **Scheduled auto-stop** — per-VM daily stop schedules in any IANA
  timezone.
- **Kubernetes** — clusters, nodes, pods, pod logs and pod restart.
- **Security posture** — recurring scans for public buckets and
  world-open risky ports.
- **IaC drift** — Terraform state uploads compared against live resources.
- **AI Cost Assistant** — natural-language spend questions answered from
  the user's own synced data (Groq).
- **Cost anomaly detection** — baseline-based spend-spike findings.
- **Audit log + global search** — every mutating action recorded; one
  search box across the whole estate.
- **Auth & RBAC** — NextAuth credentials login (optional Google OAuth),
  JWT sessions, `admin` / `viewer` roles, TOTP 2FA for destructive
  actions.

### Delivery phases

| Phase | Scope |
| ----- | ----- |
| **Phase 1 (MVP)** | Unified overview, multi-provider account connect + credential vault, sync engine + cron, VMs (live actions + schedules), storage, billing charts, budget alerts, audit log, auth/RBAC, onboarding wizard, Docker deployment. |
| **Phase 2 (expansion)** | Module B — Kubernetes (clusters/nodes/pods, kubeconfig vault, pod restart/logs). Module C — IaC drift detection (tfstate upload + comparator). Module D — security posture scanner. S1 — TOTP 2FA for destructive actions. Plus: AI Cost Assistant, cost anomaly detection, global search. |

### Ownership model

Cloud accounts are **per-user owned**: every account a user connects
belongs to that user, and all resources/cost/findings flow only from
their own accounts (`userId` on accounts → `cloudAccountId $in` on every
read query). `viewer` is a read-only role over the viewer's own data.
There is no shared-organization pool yet (documented limitation).

---

## 2. System Design & Architecture

### 2.1 High-level architecture

```
                         ┌──────────────────────────────────────────────┐
                         │                 Browser                      │
                         │  Next.js App Router UI (Tailwind + shadcn)   │
                         └───────────────┬──────────────────────────────┘
                                         │ HTTPS, JWT session cookie
                                         ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                        Next.js 14 (App Router)                             │
│                                                                            │
│  middleware.ts — CSP nonce + security headers (page navigations only)      │
│                                                                            │
│  Pages (RSC)                API route handlers (/api/*)                    │
│   reads snapshots ────────── session guard (requireSession)                │
│        │                     RBAC gate (requireWriteAccess)                │
│        │                     CSRF same-origin guard (crossOriginGuard)     │
│        ▼                     body-size caps (readJsonBody)                 │
│  ┌──────────┐                2FA gate for destructive actions              │
│  │ MongoDB  │◄────────────── rate limits (in-memory fixed window)         │
│  │ (cache)  │                                                              │
│  └────▲─────┘                                                              │
│       │ bulk upserts + stale sweep                                         │
│  ┌────┴──────────────────────────┐                                         │
│  │ Sync engine / K8s sync /      │   provider plug-in pattern              │
│  │ Security scan / Schedules     │   ┌─────────┬─────────┬────────┐        │
│  │ (node-cron, instrumentation)  ├──►│ AWS SDK │ GCP SDK │Azure   │        │
│  └───────────────────────────────┘   │ v3      │ libs    │ARM SDK │        │
│                                      │         │         │        │        │
│                                      │ DigitalOcean │ Hetzner │ Linode  │ │
│                                      │ REST tokens  │ REST    │ REST    │ │
│                                      └────┬────┴────┬────┴───┬────┘        │
└───────────────────────────────────────────┼─────────┼────────┼─────────────┘
                                            ▼         ▼        ▼
                                       AWS APIs  GCP APIs  Azure APIs
                                       + DO / Hetzner / Linode REST APIs
                                       (+ Kubernetes API server via kubeconfig)
```

### 2.2 Cache-first sync architecture

The UI **never calls cloud APIs on page load**. Instead:

1. The **sync engine** (`src/lib/sync/engine.ts`) polls each connected
   account through a provider plug-in and writes normalized `resources`
   + `costRecords` into MongoDB (bulk upserts + stale sweep).
2. **node-cron** jobs (registered once at boot via
   `src/instrumentation.ts`) re-sync every `SYNC_INTERVAL_MINUTES`
   (default 10), sync Kubernetes clusters on the same cadence, run the
   security scan every `SECURITY_SCAN_INTERVAL_MINUTES` (default 30), and
   execute due VM schedules every minute.
3. Pages and API routes **read only from MongoDB**, so dashboards render
   instantly and survive provider outages.

The **exceptions** — actions that intentionally hit live APIs — are:

- **VM power actions** (start/stop/restart) and **pod actions**
  (restart/logs): these must act on the live system immediately.
- **Account connection tests** (`testConnection()` before saving
  credentials) and **manual "Sync now"** triggers.

### 2.3 Provider plug-in pattern

Every cloud adapter (AWS, GCP, Azure, DigitalOcean, Hetzner, Linode,
Mock) implements the single `CloudProvider` interface in
`src/lib/providers/types.ts`:

```
testConnection() / listVMs() / listStorage() / listCosts(months)
startVM() / stopVM() / restartVM() / resizeVM()
blockBucketPublicAccess() / revokeSecurityGroupRule()
previewRemediation()      ← read-only dry-run (Phase 8)
getCollectionIssues()?    ← coverage gaps (e.g. Hetzner has no billing API)
scanSecurity()?           ← optional (Module D)
```

The three SDK adapters (AWS, GCP, Azure) use the official SDKs;
DigitalOcean, Hetzner and Linode are **token-auth REST adapters** that
share one thin HTTP client (`src/lib/providers/rest.ts`). Its
`RestApiError` carries the response `status` so the sync engine can flag
`401`/`403` as `reauth_required` — the same re-auth flow the SDK adapters
use. Hetzner exposes no billing API, so its `listCosts()` returns `[]`
and it reports a `collectionHealth` issue (`scope: "costs"`) instead.

All consumers (sync engine, resource API, billing API, security scan)
depend only on the **normalized shapes** (`NormalizedVM`,
`NormalizedStorage`, `CostEntry`, `NormalizedSecurityFinding`) — never on
raw SDK payloads. The registry (`src/lib/providers/index.ts`) is the only
place that decrypts vault credentials and constructs providers. Kubernetes
has its own parallel registry (`src/lib/k8s/provider.ts`) because clusters
are owned by `k8sClusters`, not `cloudAccounts`.

### 2.4 Mock-first demo mode

Accounts (and clusters) with `isMock: true` are served by a
**deterministic seeded provider** (`src/lib/providers/mock.ts`): a PRNG
(xmur3 → mulberry32) seeded with the account label + id always produces
the same fleet, costs and findings. Start/stop mutate a module-level
store kept on `globalThis` so actions survive Next.js dev hot-reloads.
Mock accounts never touch the vault or the network. They can only be
created by the seed script (`npm run seed` — the demo workspace); the
console UI and both creation APIs reject new mock accounts unless
`ALLOW_MOCK_ACCOUNTS=true` is set explicitly.

### 2.5 Sessions & RBAC

- **NextAuth v4 with JWT strategy** (7-day `maxAge`). Role + Mongo user
  id are embedded in the token; the `session` callback refreshes the role
  from the DB on every resolution so promotions/demotions apply without
  re-login, and invalidates sessions of deleted users.
- **RBAC**: `admin` may do everything; `viewer` is read-only — every
  mutating API route calls `requireWriteAccess()` which rejects non-GET
  methods from viewers with 403.
- **Data isolation**: every read query is scoped to the session user's
  accounts (`cloudAccountId $in userAccountIds`), clusters or alerts —
  one user's data is never visible to another.

---

## 3. Tech Stack

All runtime dependencies are **exact-pinned** (no `^`/`~`) in
`package.json` — reproducible builds and deliberate, reviewed upgrades.

| Layer | Technology | Version |
| ----- | ---------- | ------- |
| Framework | Next.js (App Router, standalone output) | 14.2.35 |
| Language | TypeScript | 5.9.3 |
| Database / ODM | Mongoose + MongoDB 6/7 | 8.24.4 |
| Auth | NextAuth v4 (JWT, credentials + optional Google) | 4.24.15 |
| Passwords | bcryptjs | 3.0.3 |
| UI | React 18.3.1, Tailwind CSS 3.4.19, shadcn/ui (Radix primitives), lucide-react, sonner, vaul | pinned |
| Charts | Recharts | 3.10.1 |
| Validation | Zod | 4.4.3 |
| AWS | @aws-sdk/client-ec2, /client-s3, /client-cost-explorer | 3.1118.0 (all three) |
| GCP | @google-cloud/compute, /storage, /billing | 7.1.0 / 8.0.1 / 6.0.0 |
| Azure | @azure/identity, arm-compute, arm-storage, arm-network, arm-consumption | 4.13.2 / 25.1.1 / 20.1.0 / 33.3.0 / 10.0.0 |
| DigitalOcean | REST (shared `src/lib/providers/rest.ts`), personal access token | — |
| Hetzner | REST (shared client), API token; no billing API (costs unavailable) | — |
| Linode | REST (shared client), API token; invoice items for costs | — |
| Kubernetes | @kubernetes/client-node | 1.4.0 |
| YAML parsing | yaml (kubeconfig, no eval) | 2.9.0 |
| AI | openai SDK pointed at Groq endpoint (default `openai/gpt-oss-120b`, overridable via `GROQ_MODEL`) | 7.8.0 |
| 2FA | otplib (TOTP), qrcode.react (enrollment QR code) | 12.0.1 / 4.2.0 |
| Cron | node-cron | 4.6.0 |
| E-mail | nodemailer (also pinned via `overrides`) | 9.0.5 |
| Testing | Vitest (Mongo-free unit tests) | 4.1.11 |
| Script runner | tsx | 4.23.12 |
| Container | Docker multi-stage on node:22-alpine, Next `standalone` output | — |

Node-only packages (mongoose, cloud SDKs, otplib, openai, yaml,
node-cron, nodemailer) are listed under
`experimental.serverComponentsExternalPackages` in `next.config.mjs` so
they are never bundled into the server bundle.

---

## 4. Data Model

13 Mongoose models (`src/models/`), all `{ versionKey: false }`.
Fields marked **secret** use `select: false` and are vault ciphertext —
they never leave the server.

| Collection (model) | Purpose | Key fields | Indexes | Relationships |
| --- | --- | --- | --- | --- |
| `users` (User) | Accounts & auth state | name, email (unique), passwordHash **secret**, role (`admin`/`viewer`, default viewer), failedLoginCount, lockedUntil, twoFactorEnabled, twoFactorPending, twoFactorSecret **secret**, lastTotpUsed **secret** | unique `email` | owns everything |
| `cloudaccounts` (CloudAccount) | Connected AWS/GCP/Azure/DigitalOcean/Hetzner/Linode accounts | userId, provider (`aws`/`gcp`/`azure`/`digitalocean`/`hetzner`/`linode`/`k8s` tag), label, encryptedCredentials **secret**, isMock, region, status (`connected`/`error`/`reauth_required`), lastSyncedAt | `{userId}`, `{status,lastSyncedAt}` | → User |
| `resources` (Resource) | Unified VM/storage/k8s inventory | cloudAccountId XOR k8sClusterId, type (`vm`/`storage`/`k8s-cluster`/`k8s-node`/`k8s-pod`), provider, externalId, name, region, status (`running`/`stopped`/`error`/`unknown`), instanceType, sizeBytes, ipAddress, tags, rawMeta (`select:false`), lastSyncedAt | **two partial unique indexes** (below); `{provider,type,status}`, `{type,region}`, `{name}`, `{lastSyncedAt}` | → CloudAccount or K8sCluster |
| `costrecords` (CostRecord) | Monthly cost per service | cloudAccountId, provider, service, amount, currency, periodStart, periodEnd, recordedAt | unique `{cloudAccountId,service,periodStart}`; `{provider,periodStart:-1}` | → CloudAccount |
| `alerts` (Alert) | Budget thresholds | userId, type (`budget_threshold`/`resource_error`), thresholdAmount, provider (null = overall), triggered, triggeredAt | `{userId,triggered}` | → User |
| `vmschedules` (VmSchedule) | Scheduled auto-stop | resourceId, userId, cronTime (`HH:mm` regex), timezone (IANA), enabled, lastRunAt | `{enabled}`; unique `{resourceId,userId}`; `{userId,createdAt:-1}` | → Resource, User |
| `auditlogs` (AuditLog) | Action trail | userId, action, resourceId, details (mixed), createdAt | `{userId,createdAt:-1}` | → User, Resource |
| `costanomalies` (CostAnomaly) | Spend-spike findings | cloudAccountId, provider, service (null = account rollup), baselineAmount, actualAmount, deviationPercent, periodStart/End, status (`new`/`acknowledged`/`dismissed`) | unique `{cloudAccountId,provider,service,periodStart}`; `{status,detectedAt:-1}` | → CloudAccount |
| `aiquerylogs` (AiQueryLog) | AI assistant usage log | userId, question (≤2000), answerPreview (≤500), model | `{userId,createdAt:-1}` | → User |
| `securityfindings` (SecurityFinding) | Security posture findings | cloudAccountId, provider, resourceExternalId, findingType (`public_bucket`/`open_port`/`no_mfa`/`unencrypted_storage`/`storage_logging_disabled`/`storage_versioning_disabled`/`insecure_transport`), severity (`low`/`medium`/`high`/`critical`), description, recommendation, status (`open`/`acknowledged`/`resolved`) | unique `{cloudAccountId,findingType,resourceExternalId}`; `{severity,status}`; `{cloudAccountId,status}` | → CloudAccount |
| `k8sclusters` (K8sCluster) | Connected clusters | userId, name, provider (`eks`/`gke`/`aks`/`self-managed`), isMock, status (`connected`/`error`), note, lastSyncedAt, encryptedKubeconfig **secret** | unique `{userId,name}`; `{userId,status}` | → User |
| `iacstates` (IacState) | Uploaded Terraform states | cloudAccountId, sourceLabel, encryptedRawState **secret**, sha256Hash, resourceCount, normalizedEntries (whitelisted extract), uploadedAt | `{cloudAccountId,uploadedAt:-1}` | → CloudAccount |
| `driftfindings` (DriftFinding) | IaC drift findings | iacStateId, cloudAccountId, resourceExternalId, driftType (`unmanaged`/`missing_in_cloud`/`attribute_mismatch`), details, status (`open`/`resolved`) | unique `{iacStateId,resourceExternalId}`; `{cloudAccountId,status}` | → IacState, CloudAccount |

### Resource partial unique indexes (important)

One canonical record per provider resource, split into **two partial
unique indexes**:

```
unique { cloudAccountId, provider, externalId }  WHERE cloudAccountId exists
unique { k8sClusterId, externalId }              WHERE k8sClusterId exists
```

Because `$exists` matches null-valued fields, cloud docs must never carry
`k8sClusterId` and vice versa (schema deliberately sets no default).
Existing Phase 1 databases must run
`npm run migrate-resource-indexes` before deploying Phase 2.

### Vault-encrypted fields (`select: false`, AES-256-GCM `enc:v1:`)

| Field | Collection |
| --- | --- |
| `encryptedCredentials` | cloudaccounts |
| `encryptedKubeconfig` | k8sclusters |
| `twoFactorSecret` | users |
| `encryptedRawState` | iacstates |

---

## 5. Security Architecture

### 5.1 Credential vault — AES-256-GCM (`src/lib/crypto.ts`)

- Wire format: `enc:v1:<iv-base64>:<authTag-base64>:<ciphertext-base64>`.
- Fresh random **12-byte IV per encryption**, generated internally —
  callers can never supply one (no IV-reuse footguns). 16-byte GCM auth
  tag; decryption throws on tampering/wrong key.
- **Key rotation**: ordered key list — slot 0 (from
  `CREDENTIAL_ENCRYPTION_KEY`) is the primary used for new encryption;
  decryption tries keys in order (`CREDENTIAL_ENCRYPTION_KEYS`
  colon-list, then `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY`; duplicates
  dropped). `reEncryptIfNeeded()` re-wraps ciphertexts still on a retired
  key.
- **Rotation runbook** (`npm run rotate-key` →
  `scripts/rotate-encryption-key.ts`): generate a new key
  (`openssl rand -hex 32`) → set it as primary and keep the old one in
  `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY` → run the script, which
  re-encrypts all **four** ciphertext fields (cloud credentials,
  kubeconfigs, TOTP secrets, tfstates), skipping absent collections →
  drop the retired key once the script reports completion.

### 5.2 Middleware — CSP & security headers (`src/middleware.ts`)

Runs on every page navigation (matcher excludes `/api/*`, `/_next/*`,
favicon):

- Per-request **CSP nonce** (`crypto.randomUUID()`, Edge-safe Web Crypto)
  exposed as `x-nonce` request header + CSP response header; Next.js
  applies it to framework-injected scripts.
- Strict CSP: `default-src 'self'`, nonce + `strict-dynamic` script-src,
  `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`,
  `base-uri 'self'`, `upgrade-insecure-requests` (prod over https). `'unsafe-eval'`
  is dev-only (webpack HMR).
- **Enforced by default**; explicit `CSP_ENFORCE=false` switches to
  report-only diagnostics.
- Additional headers: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY` (always, non-configurable),
  `Permissions-Policy` (camera/mic/geo off), **HSTS only when
  `NEXTAUTH_URL` is https**.

### 5.3 Session cookies (`src/lib/auth.ts`)

httpOnly, `SameSite=Lax`; `Secure` + `__Secure-` name prefix **iff**
`NEXTAUTH_URL` starts with `https://` — both are derived from the same
scheme check so they always agree (a Secure-only cookie on plain http
would break login).

### 5.4 Login protection

- **Lockout state machine** (`src/lib/lockout.ts`): 5 consecutive wrong
  passwords → 15-minute lock (`LOGIN_MAX_ATTEMPTS = 5`,
  `LOGIN_LOCK_DURATION_MS = 15 min`). Counter resets on lock and on
  success. Errors are generic (no account enumeration); failures and
  locks are audit-logged (`login_failed`, `account_locked`).
- **Per-email+IP rate limit**: 5 attempts / 10 minutes, applied before
  any DB work (`loginRateLimit`).
- **Registration** rate-limited: 10/min per IP. **Change-password**:
  10/min per user+IP.
- Accepted trade-off: lockout is externally triggerable (see
  §11 Known Limitations).

### 5.5 CSRF, body limits, error hygiene

- **Same-origin guard**: every mutating custom route compares
  `Origin`/`Referer` host against request host + `NEXTAUTH_URL`
  (`crossOriginGuard` → 403). Absent headers (curl/SDKs) are allowed;
  browsers always send Origin on POST. NextAuth keeps its own CSRF token
  on `/api/auth/*`.
- **Body-size budgets** (`src/lib/http.ts`), rejected with 413 before
  parsing and re-checked after decode: JSON 64 KB, AI query 128 KB,
  kubeconfig 512 KB, tfstate 5 MB.
- **Secret redaction** (`src/lib/redact.ts`): everything logged from
  provider errors passes through `redact()` — PEM private-key blocks,
  `enc:v1:` ciphertext, AWS key IDs (`AKIA…`), key/secret/password/token
  assignments, and long base64 blobs are replaced.
- **Error-leak prevention**: API routes return generic error messages for
  unexpected failures; auth-shaped errors (401/403) are mapped
  mechanically via `AuthApiError`.

### 5.6 RBAC

`requireSession()` (401 without a session) then `requireWriteAccess()`
(403 for viewers on any method other than GET/HEAD). The 403 message
tells the user how to recover (ask an admin).

### 5.7 TOTP 2FA for destructive actions (`src/lib/twoFactor.ts`)

- Opt-in enrollment from Settings; secret stored vault-encrypted in a
  **pending** state — only a valid code against the pending secret arms
  `twoFactorEnabled` (a mistyped entry can never arm 2FA).
- Destructive actions — **all three VM power actions** (start/stop/
  restart), pod restart, k8s cluster DELETE, cloud-account DELETE — call
  `requireTwoFactorForDestructive()` first. With 2FA disabled it is a
  pure pass-through (zero behavior change).
- Code transport: `x-2fa-code` header (preferred) or JSON body
  `twoFactorCode`. Rate-limited: 5 codes/min per user (shared budget
  across enrollment confirm, disable and destructive challenges).
- **Single-use codes**: every successful verification persists
  SHA-256(`totp:<userId>:<code>:<step>`) on `lastTotpUsed`
  (`select:false`, never plaintext); replaying a valid code inside
  otplib's ±1-step window is rejected (`isTotpReplay`).
- Fail-closed: unreadable secret (key mismatch) returns 500, never lets
  the action through. All outcomes audit-logged
  (`two_factor_challenge_passed/failed`).

### 5.8 Credentials-grade data

Kubeconfigs and uploaded Terraform states are treated exactly like cloud
credentials: vault-encrypted, `select:false`, decrypted only at point of
use (`src/lib/k8s/provider.ts` / drift check), never returned by any GET
route — only metadata and whitelisted extracts leave the server.

### 5.9 Rate-limit budget (complete table)

| Surface | Key | Budget | Where |
| --- | --- | --- | --- |
| Login | `login:<email>:<ip>` | 5 / 10 min | `src/lib/auth.ts` |
| Register | `register:<ip>` | 10 / min | `/api/auth/register` |
| Change password | `change-password:<user>:<ip>` | 10 / min | `/api/auth/change-password` |
| Manual account sync | `sync:<accountId>` | 3 / min | `/api/cloud-accounts/[id]/sync` |
| Manual K8s sync | `k8s-sync:<clusterId>` | 3 / min | `/api/k8s-clusters/[id]/sync` |
| Pod actions (restart/logs) | `pod-action:<userId>` | 20 / min | `/api/resources/[id]/pod-*` |
| 2FA verification | `2fa-verify:<userId>` | 5 / min | `requireTwoFactorForDestructive` |
| AI queries | `ai:<userId>` | 10 / min | `/api/ai/query` |
| Security scan (per account) | `security-scan:<accountId>` | 2 / min | `/api/security/scan` |
| Security scan (user-wide) | `security-scan:user:<userId>:<ip>` | 2 / min | `/api/security/scan` |
| Tfstate upload | `iac-upload:<userId>` | 5 / min | `/api/iac-states` |
| Drift check | `iac-check:<userId>` | 5 / min | `/api/iac-states/[id]/check` |

The limiter is an in-memory fixed-window counter stashed on `globalThis`
(survives Next.js dev hot-reloads; single-instance only — see §11).
Forwarded client-IP headers are ignored unless `TRUST_PROXY_HEADERS=true`;
enable that only behind a proxy that overwrites identity headers with one
validated client IP (`nginx.conf.example`) and blocks direct access to Node.

---

## 6. Feature Modules

### 6.1 Auth & RBAC

**What**: credentials login, optional Google OAuth, registration,
password change, lockout, `admin`/`viewer` roles.

**How**: `src/lib/auth.ts` implements the NextAuth `authorize()` flow:
per-email+IP rate limit → load user with `+passwordHash` → lockout check
→ `bcrypt.compare` → persist lockout state on failure / clear it on
success → return `{id, name, email, role}`. Google sign-in is **gated**:
the `signIn` callback looks the e-mail up in the DB and denies unknown
Google accounts. The JWT callback propagates `userId` + role; the session
callback re-reads the role from Mongo on each resolution. `signOut` is
audit-logged.

**Key files**: `src/lib/auth.ts`, `src/lib/session.ts`,
`src/lib/lockout.ts`, `src/app/(auth)/login`, `src/app/(auth)/register`.

**Endpoints**: `POST /api/auth/register`, `POST /api/auth/change-password`,
NextAuth routes under `/api/auth/[...nextauth]`.

**UI**: `/login`, `/register`.

### 6.2 Cloud account connect + credential vault

**What**: connect AWS/GCP/Azure accounts, rename, disconnect. (Mock
accounts are seed-script only — see §2.4.)

**How**: POST validates the provider-specific credentials shape with zod,
builds a provider via `buildProvider()`, runs `testConnection()` **live**
(AWS: EC2 DescribeRegions; GCP: ZonesClient.list; Azure: first page of
`virtualMachines.listAll()` with a wall-clock timeout), then encrypts the
credentials with `encryptJSON()` and stores them. Auth-test failures map
to human-readable messages. Deletion is a destructive action (2FA gate)
and removes the account's resources, costs, schedules, findings.

**Key files**: `src/app/api/cloud-accounts/*`, `src/lib/providers/*`,
`src/lib/crypto.ts`, `src/components/ConnectCloudAccountModal.tsx`.

**Endpoints**: `GET/POST /api/cloud-accounts`,
`GET/PATCH/DELETE /api/cloud-accounts/[id]`,
`POST /api/cloud-accounts/[id]/sync`.

**UI**: Settings → connected accounts; onboarding wizard.

### 6.3 Sync engine

**What**: keep MongoDB converged with upstream reality.

**How** (`src/lib/sync/engine.ts`): per-account in-flight guard
(globalThis Set) → load account with `+encryptedCredentials` →
`Promise.all(listVMs, listStorage, fetchCostsBestEffort)` → bulk upsert
resources keyed `{cloudAccountId, provider, externalId}` and costs keyed
`{cloudAccountId, service, periodStart}` in 500-op `bulkWrite` batches →
**stale sweep**: delete this account's resources with `lastSyncedAt`
before the scan start, then orphan-cleanup their VmSchedules → mark
account `connected`. On failure the error is classified (`isAuthError`
name/message/status heuristics): auth-shaped → `reauth_required`
(excluded from future syncs until fixed), otherwise `error`.

**Cost sync is best-effort** (`fetchCostsBestEffort`): a billing API
failure (e.g. missing `ce:GetCostAndUsage`, Cost Explorer not enabled)
never bricks the sync — VMs/storage keep working; the failure is
redacted and logged. Cost history: 6 months per sync. After a successful
sync the budget-alert evaluator and anomaly detection run (both wrapped
so they can never fail the sync).

`syncAll()` processes all non-reauth accounts with bounded concurrency
(`pLimit(2)`) and returns a full report. Manual "Sync now" runs the same
path per account (3/min rate limit, 502 on provider failure).

**Key files**: `src/lib/sync/engine.ts`, `src/lib/sync/scheduler.ts`.
**Endpoints**: `POST /api/cloud-accounts/[id]/sync`.

### 6.4 VM management

**What**: unified fleet table across providers with live power actions.

**How**: `GET /api/resources` serves the cached snapshot with filters
(`src/app/api/resources/_lib/filter.ts`: provider/type/status/region/
search + pagination/sort). Actions (`/start`, `/stop`, `/restart`) are
**live calls** through the provider layer using the resource's
`externalId` + region: AWS regional EC2 commands; GCP zone-resolved
instance commands; Azure ARM id parsing (`stopVM` **deallocates** so
billing stops). Every action: session → write-access → 2FA gate →
provider call → audit log → optimistic cache update. Azure IPs are
intentionally omitted (NIC lookup would double the SDK surface).

**Key files**: `src/app/api/resources/[id]/_lib/vmAction.ts`,
`src/components/ResourceTable.tsx`, `(dashboard)/vms/page.tsx`.

### 6.5 Storage view

**What**: unified bucket/container inventory. Same `resources`
collection (`type: "storage"`), rendered on `/storage`. AWS/GCP skip
object enumeration (`sizeBytes = 0`, omission recorded in `rawMeta`);
Azure lists storage accounts (not containers).

### 6.6 Billing & cost charts + budget alerts

**What**: cost analytics and threshold alerting.

**How**: `GET /api/billing/summary|trend|by-service` aggregate
`costrecords` (monthly granularity, trailing 6 months). The dashboard
renders CostTrendChart / CostByServiceChart / ProviderComparisonChart
(Recharts, shared `chartTheme`). The **budget evaluator**
(`src/lib/alerts/evaluator.ts`) runs after every successful sync: pure
decision function `decideAlertState(spend, threshold, triggered)` →
trigger when current-month spend ≥ threshold (audit + optional SMTP
e-mail via `src/lib/notify/email.ts`), recover when spend drops below.
The evaluator never throws.

**Endpoints**: `GET /api/billing/*`, `GET/POST /api/alerts`,
`PATCH/DELETE /api/alerts/[id]`. **UI**: `/billing`, `/alerts`.

### 6.7 Scheduled auto-stop

**What**: stop a VM daily at a wall-clock time in any IANA timezone.

**How** (`src/lib/sync/schedules.ts`): a `* * * * *` cron calls
`processDueSchedules()` each minute: enabled schedules whose `cronTime`
matches the current `HH:mm` **in the schedule's own timezone**
(`Intl.DateTimeFormat`, DST-safe) fire `stopVM` through the provider,
update the cached resource, stamp `lastRunAt` and audit. De-dup:
`lastRunAt ≥ start-of-current-minute` skips; a globalThis flag prevents
overlapping ticks; each schedule is isolated in its own try/catch. One
schedule per resource per user (unique index, 409 on duplicate).

**Endpoints**: `GET/POST /api/schedules`,
`PATCH/DELETE /api/schedules/[id]`. **UI**: per-VM dialog
(`ScheduleVmDialog.tsx`) on `/vms`.

### 6.8 Audit log + global search

**What**: searchable history of every action; one search box across
resources.

**How**: `logAudit(userId, action, details?, resourceId?)` — awaited but
failure-swallowing (an audit write never breaks the action it records).
Actions include account connect/delete, VM ops, schedule runs, alert
changes, login failures/lockouts, 2FA challenge outcomes, sign-out, user
management. `GET /api/audit-logs` supports text/action filtering +
pagination. `GET /api/search?q=` regex-searches resource names/ids
across the user's estate (top-bar search).

**UI**: `/audit-log`, topbar search.

### 6.9 AI Cost Assistant (Groq)

**What**: natural-language questions about the user's own spend.

**How**: `GET /api/ai/config` reports whether the assistant is enabled
(the UI hides the launcher otherwise). `POST /api/ai/query` hardening
chain: CSRF guard → session → 128 KB body cap → zod validation (≤2000
chars) → config gate (**503** without `GROQ_API_KEY`) → 10 queries/min
per user → **context builder** (`src/lib/ai/context.ts`): a ~12,000-char
(≈3k-token) plain-text estate snapshot — current-month spend by
provider/service, monthly totals, resource counts, open anomalies —
strictly scoped to the user's accounts, never credentials, never
`rawMeta` → `answerCostQuestion()` on Groq's OpenAI-compatible endpoint
(model from `getAiModel()` — default `openai/gpt-oss-120b`, overridable via
`GROQ_MODEL`; temperature 0.2, max 2048 tokens, widened to 4096 on the
single empty-answer retry for reasoning models). The
system prompt forbids inventing numbers and speculation. Each query is
fire-and-forget logged (`aiquerylogs`: question + 500-char answer preview
+ model). The client is cached on `globalThis`, **keyed on the current
API key value** so rotation without restart works.

**Key files**: `src/lib/ai/{client,context}.ts`,
`src/app/api/ai/query/route.ts`, `src/components/AiChatPanel.tsx`.

### 6.10 Cost anomaly detection

**What**: surface services whose current-month spend spiked versus their
recent baseline.

**How** (`src/lib/ai/anomaly.ts`): after every successful account sync,
`detectAnomaliesForAccount()` loads 8 months of the account's cost
records, folds them into per-service baseline/actual pairs
(`summarizeServiceSpend`): baseline = mean of up to **3 most recent
complete months**, actual = current (partial) month; a whole-account
rollup (`service: null`) is included. Pure decision `decideAnomaly`:
only **upward** deviations, baseline ≥ **$10 floor** (noise suppression),
deviation ≥ `ANOMALY_THRESHOLD_PERCENT` (default **40%**, invalid values
fall back). Findings upsert on
`{cloudAccountId, provider, service, periodStart}` with `$setOnInsert`
status — acknowledge/dismiss decisions survive re-detection. Detection
is wrapped so it can never fail a sync. The seed script bumps one
service +75% to demo a finding.

**Endpoints**: `GET /api/anomalies`, `PATCH /api/anomalies/[id]`
(acknowledge/dismiss). **UI**: `AnomalyBanner.tsx` on the home
dashboard, `/anomalies` page.

### 6.11 Security posture scanner

**What**: recurring scans for public buckets and world-open risky ports.

**How**: providers optionally implement `scanSecurity()` —
AWS (S3 bucket policy status + public-access block; EC2 security-group
rules), GCP (GCS IAM/policy; VPC firewall rules), Azure (storage account
public access; NSG rules), Mock (seeded findings). Shared rule engine
`src/lib/security/rules.ts`: world CIDRs `0.0.0.0/0`/`::/0` (Azure also
matches wildcard/service-tag prefixes); risky ports **22 SSH, 3389 RDP →
critical**; **3306 MySQL, 1433 SQL Server → medium**; **public buckets →
high**; port-less firewall rules (ICMP/ESP/AH) produce no findings.
The scan job (`src/lib/sync/securityScan.ts`) runs on its **own cron**
(default 30 min, separate from resource sync), with per-account
in-flight guards and `pLimit(2)`: upsert-dedupe on
`{cloudAccountId, findingType, resourceExternalId}` (`$setOnInsert`
keeps status/detectedAt) → re-open resolved findings that reappeared →
mark findings absent from the fresh scan as resolved. The IAM no-MFA
check (`no_mfa`) is reserved but intentionally skipped in v1.

**Endpoints**: `GET /api/security/findings`,
`PATCH /api/security/findings/[id]` (acknowledge/resolve),
`POST /api/security/scan` (manual re-scan, 2/min per account and per
user+IP). **UI**: `/security`, `SecuritySummaryCard` on home.

### 6.12 Kubernetes

**What**: connect clusters by kubeconfig; view clusters/nodes/pods;
restart pods and read pod logs.

**How**: `POST /api/k8s-clusters` validates + **live-tests** the
kubeconfig (`validateKubeconfig` with the `yaml` package — no eval; the
first cluster's `clusters[0].cluster.server` must be **https://**; exec
authenticators are not executed), then vault-encrypts it. Mock clusters
(`isMock: true`) demo credential-free. `syncAllK8s` (same cadence as the
cloud sync) lists nodes + pods **paginated** (limit 500 + continue
token, max 60 pages) through `src/lib/k8s/provider.ts` — the only place
the kubeconfig is decrypted — normalizes them (`src/lib/k8s/normalize.ts`
curates a `rawMeta` whitelist; full pod specs with env secrets never
enter the DB), and upserts into `resources` keyed `{k8sClusterId,
externalId}`: the cluster itself (type `k8s-cluster`), nodes
(`k8s-node`), pods (`k8s-pod`, namespace rides in `region` so shared
tables/filters work). **Hard cap: 1,500 pods per cluster** — beyond it
the first 1,500 pods are synced, the cluster is marked `error` with a
note, and the stale sweep is **skipped** (sweeping a truncated listing
would delete live pods). Pod restart = delete the pod (its controller
recreates it); logs are tail-capped. Both are live API calls, throttled
20/min/user, 2FA-gated for restart.

**Key files**: `src/lib/k8s/{provider,normalize}.ts`,
`src/lib/sync/k8s.ts`, `src/components/k8s/*`.
**Endpoints**: `GET/POST /api/k8s-clusters`,
`GET/DELETE /api/k8s-clusters/[id]`,
`POST /api/k8s-clusters/[id]/sync`,
`POST /api/resources/[id]/pod-restart`,
`GET /api/resources/[id]/pod-logs`. **UI**: `/kubernetes`.

### 6.13 IaC drift detection

**What**: compare uploaded Terraform state against the live cached
estate and report divergence.

**How**: `POST /api/iac-states` (5 MB cap, 5/min) parses tfstate **v4**
with a hardened parser (`src/lib/drift/parser.ts`): zod `.strip()`
whitelist schemas build fresh objects — **no deep-merge, no eval** —
`__proto__`/`prototype`/`constructor` own-properties are rejected
(prototype-pollution proof), and every dimension is bounded (5,000
resources, 200 instances/resource, 10,000 entries, 256-char strings,
250k-node/depth-16 dangerous-key walk). Output: whitelisted
`normalizedEntries` (`resourceType`, `externalId`, attributes
instanceType/region/status/ami) persisted alongside the **vault-encrypted
raw state** (`encryptedRawState`, never returned by any GET; sha256 of
the canonical serialization for dedupe).

`POST /api/iac-states/[id]/check` (on-demand, 5/min) runs the pure
comparator (`src/lib/drift/comparator.ts`) against the user's cached
vm/storage resources, producing three drift types:

| Type | Meaning |
| --- | --- |
| `unmanaged` | live resource whose externalId is not in the state |
| `missing_in_cloud` | state entry absent from live resources |
| `attribute_mismatch` | exists on both sides but instanceType / region / status differ |

Findings upsert on `{iacStateId, resourceExternalId}`; vanished findings
auto-resolve, reappearing ones re-open.

**Endpoints**: `GET/POST /api/iac-states`,
`DELETE /api/iac-states/[id]`, `POST /api/iac-states/[id]/check`,
`GET /api/drift/summary`, `PATCH /api/drift/findings/[id]`.
**UI**: `/iac-drift`.

### 6.14 Onboarding wizard, Settings, 2FA enrollment

- **Onboarding** (`/onboarding`): guided 3-step AWS → GCP → Azure
  connection flow, or one-click demo data (mock accounts when allowed).
- **Settings** (`/settings`): manage connected accounts, user list
  (admin), change password, 2FA management.
- **2FA enrollment** (`GET/POST /api/settings/two-factor`): GET returns
  enrollment status; POST is a small state machine — begin enrollment
  (generate secret via otplib, store vault-encrypted, `twoFactorPending`,
  return `otpauth://` URI; the UI renders it as a scannable QR code via
  `qrcode.react` with the setup key / raw URI as fallback), confirm
  with a valid code (`twoFactorEnabled=true`), or disable (valid code
  required). All code verifications share the 5/min budget and are
  audit-logged. **UI**: `/settings`, screenshots reference
  `step7-2fa-enrollment.png`.

---

## 7. API Reference

All custom routes require a session; mutating routes additionally enforce
the same-origin guard, viewer read-only gate, and 2FA where destructive.

### Auth & users

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create account (rate-limited 10/min/IP) |
| POST | `/api/auth/change-password` | Change own password (10/min) |
| * | `/api/auth/[...nextauth]` | NextAuth (login/logout/session/CSRF) |
| GET | `/api/users` | List users (admin) |
| PATCH | `/api/users/[id]` | Update user role (admin) |

### Accounts & sync

| Method | Path | Purpose |
| --- | --- | --- |
| GET/POST | `/api/cloud-accounts` | List / connect account (live test) |
| GET/PATCH/DELETE | `/api/cloud-accounts/[id]` | Read / rename / disconnect (2FA) |
| POST | `/api/cloud-accounts/[id]/sync` | Manual sync (3/min, 502 on failure) |

### Resources, VMs & schedules

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/resources` | Filtered/paginated resource snapshot |
| POST | `/api/resources/[id]/start` | Live VM start (2FA) |
| POST | `/api/resources/[id]/stop` | Live VM stop (2FA) |
| POST | `/api/resources/[id]/restart` | Live VM restart (2FA) |
| POST | `/api/resources/[id]/pod-restart` | Live pod restart (2FA, 20/min) |
| GET | `/api/resources/[id]/pod-logs` | Tail pod logs (20/min) |
| GET/POST | `/api/schedules` | List / create auto-stop schedule |
| PATCH/DELETE | `/api/schedules/[id]` | Toggle / delete schedule |

### Billing, alerts, anomalies

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/dashboard/overview` | Home dashboard aggregate snapshot |
| GET | `/api/billing/summary` | Monthly totals |
| GET | `/api/billing/trend` | Cost trend series |
| GET | `/api/billing/by-service` | Spend by provider+service |
| GET/POST | `/api/alerts` | List / create budget alert |
| PATCH/DELETE | `/api/alerts/[id]` | Update / delete alert |
| GET | `/api/anomalies` | List cost anomalies |
| PATCH | `/api/anomalies/[id]` | Acknowledge / dismiss |

### Security, Kubernetes, IaC

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/security/findings` | List posture findings |
| PATCH | `/api/security/findings/[id]` | Acknowledge / resolve |
| POST | `/api/security/scan` | Manual re-scan (2/min) |
| GET/POST | `/api/k8s-clusters` | List / connect cluster (live test) |
| GET/DELETE | `/api/k8s-clusters/[id]` | Read / disconnect (2FA) |
| POST | `/api/k8s-clusters/[id]/sync` | Manual cluster sync (3/min) |
| GET/POST | `/api/iac-states` | List / upload tfstate (5/min, 5 MB) |
| DELETE | `/api/iac-states/[id]` | Delete uploaded state |
| POST | `/api/iac-states/[id]/check` | On-demand drift check (5/min) |
| GET | `/api/drift/summary` | Drift summary per state |
| PATCH | `/api/drift/findings/[id]` | Resolve / re-open finding |

### Misc

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/audit-logs` | Searchable audit trail |
| GET | `/api/search?q=` | Global resource search |
| GET | `/api/ai/config` | AI assistant enabled? |
| POST | `/api/ai/query` | Ask the cost assistant (10/min) |
| GET/POST | `/api/settings/two-factor` | 2FA status / enroll-confirm-disable |

---

## 8. Background Jobs

Registered once at server boot by `src/instrumentation.ts` (requires
`experimental.instrumentationHook: true`, Next 14 spelling; dynamic
import keeps cron+mongoose out of the edge runtime) →
`registerCronJobs()` in `src/lib/sync/scheduler.ts`.

| Job | Schedule | Env | Function |
| --- | --- | --- | --- |
| Cloud fleet sync | `*/N * * * *`, N = `SYNC_INTERVAL_MINUTES` (default 10, clamped 1–59) | `SYNC_INTERVAL_MINUTES` | `syncAll()` |
| Kubernetes sync | same cadence as above | same | `syncAllK8s()` |
| Security scan | `*/M * * * *`, M = `SECURITY_SCAN_INTERVAL_MINUTES` (default 30, clamped 1–59) | `SECURITY_SCAN_INTERVAL_MINUTES` | `scanAllAccounts()` |
| VM schedules | `* * * * *` (every minute) | — | `processDueSchedules()` |

**globalThis guard**: Next.js dev can re-execute instrumentation across
module reloads; `registerCronJobs()` sets
`globalThis.__panoptesCronRegistered` and skips re-registration, so
cron jobs never stack. The same globalThis-stash pattern protects the
rate-limit buckets, the Mongo connection, the AI client and the
per-account/per-cluster in-flight sync guards across hot reloads.

**Single-instance requirement**: everything runs in-process — run ONE
app instance per database (or disable cron and sync externally).

---

## 9. Setup & Operations

### 9.1 Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MONGODB_URI` | yes | — | MongoDB connection string |
| `NEXTAUTH_URL` | prod | — | Public URL; `https://` enables `__Secure-` cookies + HSTS |
| `NEXTAUTH_SECRET` | yes | — | JWT signing secret (32 random bytes, base64) |
| `CREDENTIAL_ENCRYPTION_KEY` | yes | — | Vault primary key — 32 bytes as 64 hex chars |
| `CREDENTIAL_ENCRYPTION_KEYS` | no | blank | Colon-separated retired keys, newest first |
| `PREVIOUS_CREDENTIAL_ENCRYPTION_KEY` | no | blank | Single retired-key convenience slot |
| `CSP_ENFORCE` | no | unset = enforced | `false` switches to report-only diagnostics |
| `SYNC_INTERVAL_MINUTES` | no | `10` | Cloud + K8s sync cadence (clamped 1–59) |
| `SECURITY_SCAN_INTERVAL_MINUTES` | no | `30` | Security scan cadence (clamped 1–59) |
| `ANOMALY_THRESHOLD_PERCENT` | no | `40` | Upward deviation % for anomalies (invalid → default) |
| `GROQ_API_KEY` | no | blank | AI assistant; unset = 503 + hidden launcher. Server-side only |
| `GROQ_MODEL` | no | `openai/gpt-oss-120b` | Override the Groq model id (Groq retires models periodically) |
| `ALLOW_MOCK_ACCOUNTS` | no | unset = false | Gate for creating mock accounts via the API; the console offers no demo mode (seed script creates the demo workspace) |
| `SMTP_HOST` / `SMTP_PORT` | no | blank / 587 | Alert e-mail relay (blank disables; 465 = implicit TLS) |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | no | blank / blank / `Panoptes <alerts@panoptes.local>` | SMTP auth + sender |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | blank | Enable Google OAuth provider |

### 9.2 Running

```bash
npm install
cp .env.example .env.local      # then generate NEXTAUTH_SECRET + CREDENTIAL_ENCRYPTION_KEY
npm run seed                    # wipe + rebuild demo data (admin/viewer, 3 mock fleets,
                                #   budget alert, a +75% cost spike for the anomaly demo)
npm run dev                     # http://localhost:3000

npm run build && npm start      # production (standalone output)
docker compose up --build       # MongoDB 7 + app; override secrets via .env
```

Other scripts: `npm run migrate-resource-indexes` (**must run before
deploying Phase 2 onto a Phase 1 database**), `npm run rotate-key`
(vault key rotation, see §5.1), `npm test`, `npm run lint`,
`npm run typecheck`. The seed script refuses to wipe databases not named
`panoptes`/`panoptes_dev` unless `--yes` is passed.

### 9.3 Connecting REAL cloud accounts

**AWS** — dedicated IAM user with read-only policies only
(`EC2ReadOnlyAccess`, `AmazonS3ReadOnlyAccess`, Cost Explorer read —
i.e. `ce:GetCostAndUsage`). **Note**: Cost Explorer must be enabled in
the Billing console first, and AWS can take **up to ~24 h to activate**
it; until then cost sync degrades gracefully to zero records. Create an
access key (usage: Other/CLI) and paste both into Panoptes.

**GCP** — service account with read-only roles (Viewer, or Compute
Viewer + Storage Viewer + Billing Viewer), JSON key pasted into the
form; optionally project id + billing account id (costs require the
Billing API + billing account id; production-grade export = BigQuery).

**Azure** — app registration / service principal
(`az ad sp create-for-rbac --role Reader --scope /subscriptions/<id>`),
client secret, **Reader** on the subscription; Consumption API access is
needed for costs. Enter tenant id, client id, secret, subscription id.

**Kubernetes** — a valid YAML kubeconfig with a non-empty `clusters`
array; the API server URL must be **https**. Static token/cert
credentials only — exec-based authenticators (default EKS/GKE output)
are NOT executed server-side; export a static-credential kubeconfig
instead. EKS: `aws eks update-kubeconfig` then export; GKE:
`gcloud container clusters get-credentials`; AKS:
`az aks get-credentials`. The server host must be reachable from the
Panoptes host.

---

## 10. Testing & Quality

- **Unit suite**: 308 test cases across 22 spec files in
  `src/lib/__tests__`, all **Mongo-free** (pure logic + mocked SDK
  transports) — crypto vault, lockout, 2FA (incl. replay), rate limits,
  HTTP hardening, redaction, injection attempts, sync engine, schedules,
  anomaly/alert decisions, security rules, all four providers, k8s,
  drift parser/comparator, AI client/context.
- **Gates** (CI, `.github/workflows/ci.yml`): `npm run lint` →
  `npm run typecheck` → `npm test` → `npm run build` → **Docker image
  build** (the production image must build, not just the Next output).
- **Dependency audit** job: `npm audit --audit-level=high`, deliberately
  **non-blocking** (known Next 14 advisories are mitigated
  operationally — auth-gated, no rewrites/remote images/Server Actions).
- **E2E approach**: manual walkthroughs captured as repo screenshots
  (`step1-home-admin.png` … `step8-viewer-vms.png`) covering the admin
  home, AI-less launcher gating, anomaly acknowledgement, security
  findings, Kubernetes flows, IaC drift, 2FA enrollment and the viewer
  read-only experience.

---

## 11. Known Limitations

| Limitation | Detail / mitigation |
| --- | --- |
| **Monthly anomaly granularity** | Cost records are monthly; detection compares the current partial month against the mean of the last 3 complete months. Day/week spike windows from the original spec are out of scope. |
| **IAM no-MFA scanner skipped** | `no_mfa` finding type is reserved but the IAM root/user-without-MFA check is a documented v1 deviation; scans cover world-open ports + public buckets only. |
| **Single-instance rate limits** | Rate limiting, lockout keying and cron are in-memory/in-process: run ONE app instance per database. Redis-backed limiting is the drop-in upgrade path (return shape is already HTTP-friendly). |
| **Next.js 14 advisories** | Next 14.2.x is pinned; advisories mitigated via configuration (CSP nonce, body limits, same-origin guards). Upgrade path: Next 15 App Router — routes/models are already App Router-native, no rewrite required. |
| **Cost sync best-effort** | Billing API failures never fail a sync; accounts may legitimately show zero cost data (e.g. Cost Explorer not enabled/activated). |
| **Externally triggerable lockout** | Anyone who knows an e-mail can spend its 5 attempts and lock it for 15 minutes. Accepted: short window + audit trail + per-email+IP rate limit. |
| **GCP costs limited** | Cloud Billing API surface only; GCP recommends BigQuery billing export for production-grade data. |
| **Azure IPs omitted** | Private IPs live on NICs; pulling arm-network for one column was rejected (recorded in `rawMeta`). |
| **K8s exec kubeconfigs unsupported** | Static token/cert kubeconfigs required (exec authenticators are never executed). |
| **K8s sync cap** | 1,500 pods/cluster; truncated clusters are marked error and skip the stale sweep. |
| **No shared-org model** | Accounts/data are per-user; viewers see only their own estate. |
| **AWS S3 sizes skipped** | Object enumeration skipped for speed (`sizeBytes = 0`). |

---

## 12. Project Structure

```
src/
├── app/
│   ├── (auth)/                     # /login, /register
│   ├── (dashboard)/                # authenticated pages
│   │   ├── layout.tsx              #   DashboardShell wrapper
│   │   ├── alerts/  anomalies/  audit-log/  billing/
│   │   ├── iac-drift/  kubernetes/  onboarding/  security/
│   │   └── settings/  storage/  vms/
│   ├── api/                        # route handlers (see §7)
│   │   ├── ai/{config,query}/  alerts/  anomalies/  audit-logs/
│   │   ├── auth/{register,change-password,[...nextauth]}/
│   │   ├── billing/{summary,trend,by-service}/
│   │   ├── cloud-accounts/[id]/{,sync}/  dashboard/overview/
│   │   ├── drift/{summary,findings/[id]}/  iac-states/[id]/{,check}/
│   │   ├── k8s-clusters/[id]/{,sync}/
│   │   ├── resources/[id]/{start,stop,restart,pod-restart,pod-logs}/
│   │   ├── schedules/  search/  security/{findings,scan}/
│   │   ├── settings/two-factor/    users/
│   ├── layout.tsx  page.tsx        # root layout + home redirect
│   ├── globals.css
├── components/
│   ├── layout/                     # DashboardShell, Sidebar, Topbar
│   ├── charts/                     # CostTrend, CostByService,
│   │                               #   ProviderComparison, chartTheme
│   ├── k8s/                        # ConnectClusterDialog, PodLogsSheet
│   ├── ui/                         # shadcn primitives (button, card,
│   │                               #   dialog, table, tabs, …)
│   ├── HomeDashboard.tsx  StatCard  ResourceTable  StatusBadge …
│   ├── AiChatPanel  AnomalyBanner  ConnectCloudAccountModal
│   ├── ScheduleVmDialog  SecuritySummaryCard  K8sSummaryCard
│   └── TwoFactorPrompt  EmptyState  SkeletonLoader  ProviderChip
├── lib/
│   ├── providers/                  # plug-in pattern
│   │   ├── types.ts                #   CloudProvider contract + normalized shapes
│   │   ├── index.ts                #   registry (vault decrypt happens here)
│   │   └── aws.ts  gcp.ts  azure.ts  mock.ts
│   ├── sync/
│   │   ├── engine.ts               #   cloud sync (upserts, stale sweep)
│   │   ├── k8s.ts                  #   kubernetes sync (1.5k pod cap)
│   │   ├── scheduler.ts            #   node-cron registration
│   │   ├── schedules.ts            #   per-minute VM schedule runner
│   │   └── securityScan.ts         #   Module D convergence job
│   ├── k8s/                        # provider.ts (kubeconfig decrypt),
│   │                               #   normalize.ts (whitelist + validation)
│   ├── security/rules.ts           # shared scanner rules (pure)
│   ├── ai/                         # client.ts (Groq), context.ts (snapshot
│   │                               #   builder), anomaly.ts (detection)
│   ├── drift/                      # parser.ts (hardened tfstate),
│   │                               #   comparator.ts, serialize.ts
│   ├── alerts/evaluator.ts         # budget threshold evaluation
│   ├── notify/email.ts             # SMTP notifications (nodemailer)
│   ├── __tests__/                  # 22 Mongo-free vitest specs
│   ├── auth.ts  session.ts         # NextAuth options, requireSession/RBAC
│   ├── crypto.ts                   # AES-256-GCM vault + key rotation
│   ├── http.ts                     # body caps, CSRF guard, client IP
│   ├── rateLimit.ts  lockout.ts  twoFactor.ts  redact.ts  audit.ts
│   ├── db.ts  api.ts  utils.ts     # Mongo connect, client fetch helper
├── models/                         # 13 Mongoose models (see §4)
├── middleware.ts                   # CSP nonce + security headers
└── instrumentation.ts              # server-boot cron registration

scripts/
├── seed.ts                         # idempotent demo seed (npm run seed)
├── migrate-resource-indexes.ts     # Phase 1 → Phase 2 resource indexes
└── rotate-encryption-key.ts        # vault re-encryption (all 4 fields)

Dockerfile (node:22-alpine multi-stage, standalone, unprivileged)
docker-compose.yml (app + MongoDB 7)  nginx.conf.example (TLS template)
.github/workflows/ci.yml (lint→typecheck→test→build→docker + audit)
```

---

*Document generated from the codebase at commit time; all counts,
defaults and behaviors above are verified against source.*
