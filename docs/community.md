# Community setup and operations

## Choose an environment

| Goal | Requirements | Entry point |
| --- | --- | --- |
| Explore sample spend and approvals | Node 22 or a browser | npm run demo or [offline HTML](../demo/index.html) |
| Develop the app | Node 22, npm, local MongoDB 7 | npm ci, npm run setup:local, npm run dev |
| Evaluate a standalone build | Node 22 for setup, Docker with Compose | npm run setup:local, docker compose up --build |

Use a clean checkout without inherited cloud profiles, production settings or existing environment files. Run commands from the root. On Windows use npm.cmd if PowerShell blocks npm.ps1. The demo only serves GET / on 127.0.0.1 port 4173. It has no API or authentication. The full application can reach providers even when mock accounts are allowed.

## Configuration

The local generator creates a new .env and refuses to replace an existing file. Next also reads .env.local and process variables, which can override it. Compose reads .env for interpolation. Review the [environment template](../.env.example) and forward any additional settings explicitly in Compose.

| Setting | Purpose |
| --- | --- |
| MONGODB_URI | Local development uses panoptes_dev on loopback. Compose uses the internal mongo service and panoptes database. |
| NEXTAUTH_URL and NEXTAUTH_SECRET | Trusted origin and stable random session secret. Use HTTPS outside local development. |
| CREDENTIAL_ENCRYPTION_KEY | Keep the 64 hex characters secure and backed up separately from MongoDB. Losing this key can make stored provider credentials unreadable. |
| NEXT_PUBLIC_APP_URL | Set the public site origin before building when overriding hosted metadata. |
| PROMO_LINK_ADMIN_EMAILS | Comma-separated owner emails. Empty or absent disables promo management. Before upgrading, set this explicitly for authorized owners and restart the app. |
| ALLOW_MOCK_ACCOUNTS | Defaults to false. Enabling synthetic accounts does not disable live operations. |
| SYNC_INTERVAL_MINUTES and SECURITY_SCAN_INTERVAL_MINUTES | Scheduler defaults are 10 and 30 minutes respectively. |
| SMTP, Google OAuth, Stripe and Groq settings | Leave unset for local checks. Features requiring these services will be unavailable. |

### Key rotation

Back up the database and keys, verify recovery on a disposable copy and review [the rotation script](../scripts/rotate-encryption-key.ts) before changing keys. Retain previous keys until existing records have been migrated and verified. Never paste key values in an issue.

## Architecture

~~~mermaid
flowchart TD
  Web[React dashboard] --> API[Next.js routes]
  CLI[Node CLI] --> API
  API --> Auth[Session and organization checks]
  Auth --> DB[(MongoDB)]
  Auth --> Ops[Provider operations]
  Cron[Node scheduler] --> Sync[Inventory and cost sync]
  Sync --> Ops
  Sync --> DB
  Ops --> Cloud[Cloud adapters]
  Ops --> K8s[Kubernetes client]
~~~

[Instrumentation](../src/instrumentation.ts) starts [cron jobs](../src/lib/sync/scheduler.ts) in the Node runtime. On Vercel the hook skips registration unless ENABLE_IN_PROCESS_CRON is true. Short-lived functions cannot guarantee scheduled execution. Keep one persistent scheduler and verify duplicate-job protections before scaling replicas. A healthy HTTP probe alone does not prove that sync is current.

## Self-hosting

Start with a new volume. Compose waits for the MongoDB ping, and the app creates collections as records are written. Use the registration page with a disposable local identity. No seed or migration is needed for the standalone demo. Avoid seed, grant and migration scripts against shared databases.

Check docker compose ps and GET /api/health. The app binds to loopback port 3000 on the host. Place a TLS reverse proxy in front before remote access and keep MongoDB private. Configure trusted proxy headers only for a controlled proxy. Preserve the database volume and vault keys across upgrades.

Stop with docker compose down. To intentionally discard a disposable database, docker compose down -v removes the project volumes. For local development stop the server with Ctrl+C. Delete local keys only after retiring all associated data.

## Verification

~~~sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:local
npm run cli:test
npm run cli:build
npm run docs:check
npm run build
docker compose config --quiet
docker build -t panoptes:local .
~~~

Use synthetic runtime secrets for builds. CLI tests compile first. Keep type checking separate from builds that generate route types. For package inspection run npm pack --dry-run inside packages/cli. Never publish during verification.

## Troubleshooting

- If npm ci fails, check Node version, registry access and the lockfile before retrying.
- If Google Fonts is blocked, set PANOPTES_SYSTEM_FONTS=1 in the build environment to use system fonts.
- For health 503 check MongoDB reachability and required settings. For 206 inspect subsystem status and latency.
- If the CLI points to the hosted service, supply --server explicitly. A local dashboard session does not automatically log in the CLI.
- For missing resources check active organization, provider permissions and last sync. See [coverage](providers.md) and [API examples](api.md).
