# CloudUnify

**One calm dashboard for AWS, GCP and Azure.** CloudUnify connects your cloud
accounts, syncs their resources and spend into MongoDB, and presents a unified
view: a live resource map, VM controls, billing analytics, budget alerts,
scheduled VM start/stop, and a full audit log.

Built with **Next.js 14 (App Router) · TypeScript · Tailwind CSS · Mongoose ·
NextAuth v4 · Recharts · Vitest**.

---

## Features

- **Unified overview** — cross-provider spend, resource totals, VM health and a
  signature "resource map" strip, all served from a cached snapshot.
- **Multi-provider accounts** — connect AWS, GCP and Azure accounts with real
  SDK-backed credential verification, or use mock/demo accounts for exploration.
- **Credential vault** — cloud credentials are verified live, then encrypted at
  rest with **AES-256-GCM** (`enc:v1:` wire format, random 12-byte IVs).
- **VMs** — sortable/filterable fleet table with **start / stop / restart**
  actions and per-VM **schedules** (auto start/stop on a cron).
- **Storage** — unified bucket/object inventory across providers.
- **Billing** — cost trend, cost-by-service and provider-comparison charts,
  monthly summaries.
- **Budget alerts** — overall or per-provider spend thresholds, with optional
  e-mail notification via SMTP.
- **Audit log** — searchable history of every action (connections, VM ops,
  alert changes, user management).
- **Auth & roles** — NextAuth credentials login (optional Google OAuth),
  JWT sessions, `admin` / `viewer` roles (viewers are read-only).
- **Onboarding wizard** — guided 3-step AWS → GCP → Azure connection flow, or
  one-click demo data.

## Architecture

CloudUnify uses a **cache-first poll pattern**: the UI never calls cloud APIs
directly. Instead:

1. **Sync engine** (`src/lib/sync/`) polls each connected account through a
   provider plug-in (`src/lib/providers/` — mock, AWS, GCP, Azure) and writes
   normalized `resources` + `costRecords` into MongoDB.
2. **node-cron** jobs (registered at boot via Next.js `instrumentation.ts`)
   re-sync every `SYNC_INTERVAL_MINUTES` and execute due VM schedules every
   minute.
3. **Pages/APIs** read only from MongoDB, so dashboards render instantly and
   stay resilient to provider outages. One-click "Sync now" is also available
   per account.

Key directories:

```
src/app/(dashboard)/    pages: /, /vms, /storage, /billing, /alerts,
                        /audit-log, /settings, /onboarding
src/app/(auth)/         /login, /register
src/app/api/            Next.js route handlers (session-guarded, role-checked)
src/lib/providers/      provider plug-ins (list/test/listVMs/startVM/…/costs)
src/lib/sync/           sync engine, scheduler, VM schedules
src/lib/crypto.ts       AES-256-GCM credential vault
src/models/             7 Mongoose models (User, CloudAccount, Resource,
                        CostRecord, Alert, AuditLog, VmSchedule)
scripts/seed.ts         idempotent demo seed (npm run seed)
```

---

## Quickstart (local development)

Prerequisites: **Node.js 22+**, **MongoDB 6/7** running locally (or use the
Docker quickstart below).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local
```

Then edit `.env.local` and generate the two secrets:

```bash
# NEXTAUTH_SECRET (base64, 32 random bytes)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# CREDENTIAL_ENCRYPTION_KEY (hex, 32 random bytes — must be 64 hex chars)
openssl rand -hex 32
# or without openssl:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```bash
# 3. Seed demo data (admin/viewer users, 3 mock accounts, resources,
#    cost records, a budget alert, audit entries). Idempotent — it wipes
#    and rebuilds the collections on each run.
npm run seed

# 4. Start the dev server
npm run dev
```

Open <http://localhost:3000>.

### Demo credentials

| Role   | Email               | Password     |
| ------ | ------------------- | ------------ |
| Admin  | `admin@demo.local`  | `demo1234`   |
| Viewer | `viewer@demo.local` | `demo1234`   |

---

## Docker quickstart

Runs MongoDB 7 + CloudUnify with sensible defaults (documented
`${VAR:-default}` fallbacks in `docker-compose.yml`):

```bash
docker compose up --build
```

Then open <http://localhost:3000>, register an account (or run the seeder
against the compose database), and use the **onboarding wizard's "Use demo
data instead"** button to explore instantly.

> **Production:** override `NEXTAUTH_SECRET` and
> `CREDENTIAL_ENCRYPTION_KEY` via a `.env` file next to `docker-compose.yml`
> — the built-in defaults are for local demos only. `nginx.conf.example`
> contains a TLS-termination template (443 → app:3000, websocket upgrade
> headers, certbot notes).

The `Dockerfile` is a multi-stage build (`deps → build → runner`) on
`node:22-alpine` producing a small image from Next's `standalone` output,
running as an unprivileged user.

---

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MONGODB_URI` | yes | — | MongoDB connection string, e.g. `mongodb://localhost:27017/cloudunify`. |
| `NEXTAUTH_URL` | yes (prod) | — | Public URL of the app; used by NextAuth for callback URLs. |
| `NEXTAUTH_SECRET` | yes | — | JWT signing secret. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. |
| `CREDENTIAL_ENCRYPTION_KEY` | yes | — | 32-byte key as **64 hex chars** for the AES-256-GCM credential vault. Generate: `openssl rand -hex 32`. |
| `SYNC_INTERVAL_MINUTES` | no | `10` | How often the cron sync refreshes all accounts. |
| `ALLOW_MOCK_ACCOUNTS` | no | *(unset = `false`)* | When `true`, demo/mock accounts can be created (used by seed, onboarding, settings). Note: the variable ships **enabled** in both `docker-compose.yml` (`${ALLOW_MOCK_ACCOUNTS:-true}`) and `.env.example` — set it to `false` explicitly to disable demo accounts. |
| `SMTP_HOST` | no | *(blank)* | SMTP relay for alert e-mails; blank disables e-mail. |
| `SMTP_PORT` | no | `587` | SMTP port (`465` switches to implicit TLS). |
| `SMTP_USER` / `SMTP_PASS` | no | *(blank)* | SMTP credentials when the relay requires auth. |
| `SMTP_FROM` | no | `CloudUnify <alerts@cloudunify.local>` | From-address for alert e-mails. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | *(blank)* | Enables the "Sign in with Google" NextAuth provider. |

---

## Connecting REAL cloud accounts

Use the **onboarding wizard** (`/onboarding`) or **Settings → Connect**.
Credentials are tested live before saving and stored encrypted; read-only
access is all CloudUnify needs.

### AWS

1. Open the **IAM console** and create a dedicated IAM user
   (e.g. `cloudunify-reader`) under *Users → Create user*.
2. Attach **read-only policies only**: `EC2ReadOnlyAccess`,
   `AmazonS3ReadOnlyAccess`, and Cost Explorer read access.
3. **Note:** Cost Explorer must be enabled separately in the
   **Billing console → Cost Explorer** before cost data will flow.
4. On the user's *Security credentials* tab, choose **Create access key**
   (usage: Other / CLI) and copy the Access key ID + Secret access key.
5. Enter both in the CloudUnify form.

### GCP

1. In the **Google Cloud Console**, go to *IAM & Admin → Service Accounts →
   Create service account*.
2. Grant read-only roles: **Viewer**, or the narrower **Compute Viewer** +
   **Storage Viewer** (+ **Billing Viewer** for cost data).
3. Open the service account → *Keys → Add key → Create new key → JSON*.
4. Paste the full JSON into CloudUnify (or upload the file), optionally with
   the Project ID and Billing account ID.

### Azure

1. In the **Azure portal**, go to *Microsoft Entra ID → App registrations →
   New registration* — or run
   `az ad sp create-for-rbac --role Reader --scope /subscriptions/<id>`.
2. Under *Certificates & secrets → New client secret*, create a secret and
   copy its **Value** immediately.
3. Grant the app **Reader** on the subscription (*Access control (IAM) →
   Add role assignment*).
4. Enter the **Tenant (Directory) ID**, **Client (Application) ID**,
   **client secret** and **Subscription ID**.

---

## Known limitations

- **GCP costs** require the Billing API plus a billing account ID; for
  production-grade cost export GCP recommends a **BigQuery billing export** —
  the current plug-in uses the Cloud Billing API surface only.
- **Azure consumption** data depends on the Consumption API scope; the
  service principal must have read access at the subscription level used.
- **Background sync runs in-process** via node-cron — run a **single app
  instance** per database (or disable cron and sync externally) to avoid
  duplicate jobs.
- Mock accounts generate realistic but synthetic data; they never touch real
  cloud APIs.

---

## FAQ

**Who owns cloud accounts and data?**
Cloud accounts are **per-user owned**: every account you connect belongs to
your user, and all resources/cost data flows from your own accounts only.
The `viewer` role provides **read-only** access to the data owned by that
viewer's own connected accounts — viewers cannot start/stop VMs, sync, or
edit anything. This is the current single-org model limitation: there is no
shared-organization resource pool yet, so one user's accounts are never
visible to another user.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server. |
| `npm run build` | Production build (standalone output). |
| `npm run start` | Serve the production build. |
| `npm run lint` | ESLint (next lint). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Vitest suite (Mongo-free unit tests). |
| `npm run seed` | Wipe + rebuild demo data via `tsx scripts/seed.ts`. |
