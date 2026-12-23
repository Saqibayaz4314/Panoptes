# HTTP API quick reference

These read examples target a local full application. Use a signed-in session for protected calls. The CLI handles session cookies. API key support varies by route. Never put a token in a URL.

| GET path | CLI | Contract |
| --- | --- | --- |
| /api/health | status | Public JSON with status, timestamp, subsystems and incidents. HTTP 200 healthy, 206 degraded, 503 unhealthy. |
| /api/auth/session | whoami | NextAuth session. Check for a user before assuming sign-in. |
| /api/dashboard/overview | overview | Current workspace summary from the dashboard route. |
| /api/resources?type=vm&page=1&limit=20 | vm list | items, total, page, totalPages. Invalid type returns 400. Supports q, region, provider, tag, status and sorting. |
| /api/action-requests | approvals list | actionRequests, total and pagination. Each item includes permissions. |

~~~sh
pnpt status --server http://127.0.0.1:3000
pnpt login --server http://127.0.0.1:3000
pnpt vm list --server http://127.0.0.1:3000 --json
pnpt approvals list --server http://127.0.0.1:3000 --json
~~~

The [resource filter](../src/app/api/resources/_lib/filter.ts) combines account and cluster ownership with all user filters. Search cannot widen workspace access. Use returned Panoptes IDs for subsequent requests. Do not retry denied writes automatically. See the [command registry](../packages/cli/src/commands.ts) and [route implementations](../src/app/api) for operation-specific checks.
