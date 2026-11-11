# Deployment Runbook

> **Panoptes** — production deployment guide.  
> Keep this document up to date whenever deployment topology or dependencies change.

---

## Prerequisites

| Requirement | Version |
|-------------|---------|
| Node.js | 20 LTS |
| npm | 10+ |
| MongoDB | 6.0+ |
| Docker (optional) | 24+ |

### Required environment variables

Copy `.env.example` to `.env.local` and fill every required value before deploying.

| Variable | Required | Description |
|----------|----------|-------------|
| `MONGODB_URI` | ✅ | MongoDB connection string (SRV format for Atlas) |
| `NEXTAUTH_SECRET` | ✅ | 32+ byte random secret (`openssl rand -hex 32`) |
| `NEXTAUTH_URL` | ✅ | Full public URL, e.g. `https://app.panoptes.io` |
| `NEXT_PUBLIC_APP_URL` | ✅ | Canonical public origin used in outbound links (emails, Stripe redirects, metadata). Never `localhost` |
| `CREDENTIAL_ENCRYPTION_KEY` | ✅ | 32-byte hex AES-256 key for credential vault |
| `GROQ_API_KEY` | AI features | Groq key for AI Copilot |
| `STRIPE_WEBHOOK_SECRET` | Billing | Stripe endpoint signing secret |
| `STRIPE_PRICE_STARTER` | Billing | Stripe price ID for Starter plan |
| `STRIPE_PRICE_GROWTH` | Billing | Stripe price ID for Growth plan |
| `STRIPE_PRICE_ENTERPRISE` | Billing | Stripe price ID for Enterprise plan |
| `APP_VERSION` | Monitoring | Semantic version string (no longer exposed by the public `/api/health` response) |
| `CSP_ENFORCE` | Security | CSP is enforced by default; explicit `false` switches to report-only diagnostics |
| `LOG_LEVEL` | Observability | `debug` enables verbose logging (default: info) |

---

## Local development

```bash
npm install
cp .env.example .env.local
# Fill required values in .env.local
npm run dev
```

Health check: `curl http://localhost:3000/api/health`

---

## Production build (bare metal / VPS)

```bash
# 1. Pull latest code
git pull origin main

# 2. Install dependencies (CI mode — exact lockfile)
npm ci --production=false

# 3. Type-check + tests
npx tsc --noEmit
npm test

# 4. Build
npm run build

# 5. Restart (PM2 example)
pm2 restart panoptes --update-env
```

> **Warning — env precedence:** Next.js loads `.env.local` in EVERY environment
> (including production) and it OVERRIDES `.env`. A stale `.env.local` with
> `NEXTAUTH_URL=http://localhost:3000` on the server sends `localhost` links in
> real emails, disables `Secure` session cookies and HSTS. Deploy with
> `.env.production` (or the platform's env settings) and keep
> `NEXTAUTH_URL` / `NEXT_PUBLIC_APP_URL` set to the https public URL.

---

## Docker deployment

```bash
# Build image
docker build -t panoptes:$(git rev-parse --short HEAD) .

# Run (pass env file)
docker run -d \
  --name panoptes \
  --env-file .env.production \
  -p 3000:3000 \
  panoptes:latest

# Health check
docker exec panoptes curl -s http://localhost:3000/api/health | jq .status
```

### Docker Compose (with MongoDB)

```bash
docker compose up -d
```

---

## Database

### Indexes

All critical indexes are created by Mongoose schema definitions at startup.
No manual `db.createIndex()` commands are required.

### Backups (MongoDB Atlas)

1. Enable **Continuous Cloud Backup** in Atlas.
2. Set point-in-time restore window to **7 days** (minimum).
3. Test restore monthly: restore to a staging cluster, run `npm test` against it.

### Backups (self-hosted)

```bash
# Daily snapshot (add to cron)
mongodump --uri="$MONGODB_URI" --gzip --archive=/backups/panoptes-$(date +%Y%m%d).gz

# Verify restore
mongorestore --uri="$MONGODB_URI_TEST" --gzip --archive=/backups/panoptes-latest.gz
```

---

## Health monitoring

Configure your uptime monitor to poll `GET /api/health`:

- **Expected 200** — healthy
- **206** — degraded (investigate, do not page immediately)
- **503** — critical, page on-call

### Recommended alert thresholds

| Metric | Warning | Critical |
|--------|---------|----------|
| DB latency | > 200 ms | > 1000 ms |
| Heap/RSS ratio | > 75% | > 85% |
| Health status | `degraded` | `unhealthy` |
| Response time | > 500 ms | > 2000 ms |

---

## Zero-downtime deployment

Panoptes is stateless (no local disk writes). A rolling restart is safe:

1. Deploy new version alongside old (blue/green or rolling).
2. MongoDB schema changes use additive-only migrations (new optional fields).
3. Old instances continue to run while new ones start.
4. Remove old instances once health checks pass.

---

## Rollback

```bash
# Revert to previous Git tag
git checkout v<previous-version>
npm ci --production=false
npm run build
pm2 restart panoptes --update-env

# Or Docker
docker run -d --env-file .env.production panoptes:<previous-sha>
```

---

## Post-deployment verification

```bash
# 1. Health check
curl -s https://your-domain.com/api/health | jq '{status, subsystems}'

# 2. Auth endpoint
curl -s https://your-domain.com/api/auth/session

# 3. Subscription check (with valid session cookie)
curl -s -H "Cookie: ..." https://your-domain.com/api/subscription | jq .plan
```

---

## Environment promotion checklist

- [ ] All required env vars set
- [ ] `NEXTAUTH_URL` matches actual deployment URL
- [ ] MongoDB Atlas IP allowlist includes deployment IP range
- [ ] Stripe webhook endpoint registered and secret copied
- [ ] CSP enforced (default); `CSP_ENFORCE=false` used only for temporary report-only diagnostics
- [ ] Health endpoint returns 200
- [ ] Test account login works end-to-end
- [ ] AI Copilot returns response (if GROQ_API_KEY set)
