# Notifications: Webhooks & Slack

Every outbound notification goes through one pipeline: **ledger → attempt → retry → dead-letter**.

## Flow

1. An event happens (audit action, new cost anomaly, new critical security finding, account sync failure).
2. For each matching, active endpoint a `NotificationDelivery` row is created (`pending`) and attempted immediately.
3. 2xx → `success`. Anything else is classified:
   - **Retryable** (network error, timeout, 408/425/429, 5xx) → `retrying`, next attempt after **1 min → 5 min → 30 min → 2 h → 6 h** (±10% jitter, `Retry-After` honoured up to 6 h).
   - **Permanent** (other 4xx, redirects, unsafe/internal URL) → `dead` immediately.
   - Retries exhausted (6 attempts) → `dead`.
4. A cron worker (every minute, `processDueDeliveries`) sends due retries. A soft lease (`lockedUntil`) stops overlapping workers/instances from double-sending; a crashed worker's lease expires after 2 min.
5. `dead` deliveries stay in the history (30 days, TTL) and can be re-sent from **Settings → History → Re-send**. Re-sending keeps the same event id so receivers can de-duplicate.
6. **Auto-disable:** 10 dead deliveries in a row disable the endpoint and email the org's owners/admins. Any success resets the streak. Re-enabling clears the state.

## Events

| Event | Fired when |
| --- | --- |
| `anomaly.detected` | A *new* cost anomaly is recorded (re-detections don't re-alert) |
| `security.critical_finding` | A *new* critical finding appears in a scan |
| `sync.failed` | A cloud account goes healthy → failing (not on every failed cycle) |
| `budget_alert_triggered` / `_recovered` | Budget thresholds (audit stream) |
| other audit actions | `drift_check_run`, `action_request_*`, `invitation_*`, … |

Subscriptions: `*`, an exact name, or a prefix wildcard (`security.*`, `action_request_*`). Bursts are capped at 10 individual notifications per scan/sync; the remainder is rolled into one summary.

## Receiving webhooks

Headers: `x-panoptes-timestamp`, `x-panoptes-signature`, `x-panoptes-event`, `x-panoptes-delivery`, `x-panoptes-attempt`.
Body: `{ "id": <stable event id>, "event": "...", "timestamp": "...", "data": {...} }`.
Verify: `HMAC_SHA256(secret, "<timestamp>.<raw body>")` (hex) must equal `x-panoptes-signature`; reject old timestamps. Deduplicate on `id`. Respond 2xx quickly.

The secret is shown **once** (on creation or rotation) and never returned by the API afterwards.

## Security

- URLs are validated on save and again (with DNS resolution) before every delivery: no credentials in URL, no localhost / private / link-local / CGNAT ranges, https required in production; redirects are not followed.
- Slack URLs must be `https://hooks.slack.com/...` (extra hosts via `SLACK_WEBHOOK_ALLOWED_HOSTS`). Slack URLs contain a secret token, so the API never returns them (only the host) and delivery history stores only a label.
- `WEBHOOK_ALLOW_PRIVATE_URLS=true` disables the internal-address checks for dev / self-hosted setups.
- Webhooks are organization-scoped. Legacy per-user webhooks are adopted into their creator's organization on first use. Mutations need a member/admin/owner role; viewers can only read.
- Delivery is plan-gated (`webhook_alerts` / `slack_alerts`) at dispatch time too.

## API

| Route | Purpose |
| --- | --- |
| `GET/POST /api/webhooks`, `PATCH/DELETE /api/webhooks/:id` | CRUD (PATCH accepts only `url`, `events`, `active`) |
| `POST /api/webhooks/:id/ping` | Single-attempt test, recorded in history |
| `POST /api/webhooks/:id/rotate-secret` | New secret, returned once |
| `GET /api/webhooks/:id/deliveries`, `GET /api/slack/:id/deliveries` | History (`status`, `limit`, `before` cursor) + 24 h stats |
| `GET /api/deliveries/:id` | One delivery: payload + per-attempt log |
| `POST /api/deliveries/:id/redeliver` | Re-send now |
| `PATCH /api/slack/:id` | Enable / disable |

## Not included (yet)

Cooldown periods, maintenance windows, Jira / Linear / Teams integrations, per-channel preferences, acknowledgement workflow.
