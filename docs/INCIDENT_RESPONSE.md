# Incident Response Guide

> **Panoptes** — on-call and incident management reference.  
> Review this document during on-boarding. Keep contact info up to date.

---

## Severity levels

| Severity | Definition | Response time | Example |
|----------|------------|---------------|---------|
| P1 — Critical | Service completely down or data breach | < 15 min | `/api/health` returns 503, login broken |
| P2 — High | Major feature unavailable, data incorrect | < 1 hour | AI Copilot unreachable, billing webhook failing |
| P3 — Medium | Degraded performance, non-critical feature broken | < 4 hours | DB latency > 500 ms, slow exports |
| P4 — Low | Cosmetic, minor UX, low-traffic edge case | Next business day | Minor UI glitch, non-urgent log noise |

---

## Incident response workflow

```
Alert received
      │
      ▼
1. Acknowledge (claim the incident, stop re-paging)
      │
      ▼
2. Triage (determine severity and impact scope)
      │
      ▼
3. Communicate (notify stakeholders for P1/P2)
      │
      ▼
4. Investigate (logs, health endpoint, DB, provider status)
      │
      ▼
5. Mitigate (rollback / hotfix / feature flag / workaround)
      │
      ▼
6. Resolve (confirm service restored)
      │
      ▼
7. Post-mortem (within 48h for P1/P2)
```

---

## Initial triage checklist

```bash
# 1. Health check
curl -s https://app.panoptes.io/api/health | jq .

# 2. Database status
# Atlas: check cluster metrics dashboard
# Self-hosted: mongo --eval "db.serverStatus()"

# 3. Recent deployments?
git log --oneline -10

# 4. Recent env changes?
# Check deployment logs / secrets manager

# 5. External dependencies
# MongoDB Atlas status: https://www.mongodb.com/cloud/atlas/status
# OpenRouter status: https://openrouter.ai
# Stripe status: https://status.stripe.com
```

---

## Common scenarios

### P1 — Application returns 503 / all requests failing

1. Check `/api/health` — which subsystem is `offline`?
2. If `database: offline` → check MongoDB Atlas cluster / connection string / IP allowlist.
3. If memory pressure → check heap ratio in `/api/health` metrics. Restart instance.
4. Roll back last deployment if recent: `git checkout <previous-tag> && npm run build && pm2 restart panoptes`.

### P1 — Possible data breach / unauthorized access

1. **Immediately:** rotate `NEXTAUTH_SECRET` and `CREDENTIAL_ENCRYPTION_KEY` (forces all sessions to expire).
2. Revoke Stripe webhook secret.
3. Change MongoDB Atlas password.
4. Enable Atlas IP allowlist if not already.
5. Audit `AuditLog` collection for unexpected actions in the last 24h.
6. Notify affected organizations within 72h (GDPR requirement).
7. File internal security incident report.

### P2 — Stripe webhook failures

1. Check Stripe Dashboard > Webhooks > recent events for failed deliveries.
2. Verify `STRIPE_WEBHOOK_SECRET` matches the endpoint secret in Stripe.
3. Check `/api/billing/webhook` logs for `Invalid signature` errors.
4. Re-enable endpoint in Stripe if it was disabled after repeated failures.
5. Manually replay failed events from Stripe dashboard once the endpoint is healthy.

### P2 — AI Copilot returning errors

1. Check `GROQ_API_KEY` is set and has quota remaining.
2. Check OpenRouter status page.
3. Verify `/api/ai/query` is not rate-limited for the affected org.
4. AI features are non-critical — no customer escalation needed unless paid plan.

### P3 — Slow database queries

1. Check Atlas slow query log (Performance Advisor).
2. Look for missing indexes: `db.collection.explain("executionStats").find(...)`.
3. Check if sync jobs are running concurrently and hammering the DB.
4. Throttle background syncs temporarily via feature flag.

### P3 — Kubernetes cluster sync failing

1. Check the cluster's `status` and `note` fields in the `k8sclusters` collection.
2. Verify the stored kubeconfig is valid: run `GET /api/k8s-clusters/[id]`.
3. Check if the cluster's API server is reachable from the Panoptes deployment IP.
4. Customer action may be needed if kubeconfig has rotated.

---

## Communication templates

### Internal Slack (P1/P2 — immediate)
```
🚨 [P1 INCIDENT] Panoptes service degraded
Status: [what is broken]
Impact: [who / what is affected]
Lead: [your name]
Next update: in 30 minutes
```

### Customer email (P1 — within 1 hour)
```
Subject: Panoptes Service Incident — [Date]

We are currently investigating an issue affecting [feature].
Our team has been paged and is actively working on resolution.

Current status: Investigating
Next update: [time]

We apologize for the inconvenience.
— Panoptes Team
```

---

## Post-mortem template

File within 48 hours of P1/P2 resolution.

```markdown
## Incident Post-Mortem — [Date] — [Short Description]

**Severity:** P1 / P2
**Duration:** [start] → [end] (total: X hours)
**Impact:** [# users / orgs affected, features broken]

### Timeline
- HH:MM — Alert triggered
- HH:MM — On-call acknowledged
- HH:MM — Root cause identified
- HH:MM — Mitigation deployed
- HH:MM — Service restored

### Root Cause
[What happened and why]

### Contributing Factors
- [Factor 1]
- [Factor 2]

### What Went Well
- [Thing 1]

### What Could Be Improved
- [Area 1]

### Action Items
| Item | Owner | Due |
|------|-------|-----|
| [Task] | [Person] | [Date] |
```

---

## Key contacts

> Fill in your team's actual contacts.

| Role | Contact |
|------|---------|
| On-call engineer | [rotation tool link] |
| Engineering lead | [name / Slack] |
| MongoDB Atlas support | https://www.mongodb.com/support |
| Stripe support | https://support.stripe.com |

---

## Useful links

- Health endpoint: `https://app.panoptes.io/api/health`
- Deployment runbook: [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md)
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)
- MongoDB Atlas: https://cloud.mongodb.com
- Stripe Dashboard: https://dashboard.stripe.com
