# Billing — setup and operations

Panoptes sells one self-serve plan, **Pro** (stored internally as tier `growth`), next to **Free** and sales-led **Enterprise**. Payments use Stripe Checkout and the Stripe Billing Portal; Panoptes never sees card numbers.

## How it works

| Moment | What happens |
| --- | --- |
| Sign-up (new organization) | A 14-day Pro trial starts automatically, no card. Joining an existing org via invitation does not start another trial. |
| Day 11 | Hourly job emails the owner "3 days left". |
| Trial ends, no subscription | Job downgrades the org to Free and emails the owner. Access drops to Free the moment the end date passes, even before the job runs. |
| Owner clicks **Subscribe / Upgrade** | `/api/billing/checkout` → Stripe Checkout. Remaining trial days are carried into Stripe (`trial_end`), so the first charge happens after the trial. |
| Payment succeeds | Stripe calls `/api/billing/webhook` → plan becomes Pro / active, owner gets a welcome email. The UI polls for up to ~40 s after returning from Checkout. |
| Card fails | `past_due` → access is Free, owner is emailed (at most every 3 days), banner shown. When Stripe collects the payment the org recovers automatically. |
| Owner cancels in the portal | `cancel_at_period_end` is shown in the UI; Pro stays until the period ends, then the org is Free. |

Only the organization **owner** can open Checkout, the portal or see invoices.

## Stripe setup (test mode first)

1. **Product & price**: Stripe Dashboard → Product catalog → create "Panoptes Pro" with a recurring monthly price (for example $29). Copy the price id (`price_...`).
2. **API key**: Developers → API keys → secret key (`sk_test_...`).
3. **Webhook**: Developers → Webhooks → Add endpoint `https://<your-host>/api/billing/webhook` with exactly these events:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`. Copy the signing secret (`whsec_...`).
   Locally: `stripe listen --forward-to localhost:3000/api/billing/webhook` prints a temporary `whsec_...`.
4. **Customer portal**: Settings → Billing → Customer portal → activate. Enable "Cancel subscriptions" and "Update payment methods".
5. **Environment** (`.env.local` / hosting env):
   ```
   NEXTAUTH_URL=https://<your-host>
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_PRICE_PRO=price_...
   ```
   Optional email: set `SMTP_*` so trial / payment emails are actually sent (without SMTP they are skipped silently).
6. **Existing organizations**: `npm run migrate-grant-trials -- --dry-run`, then without `--dry-run`, to give old orgs their one trial.

Without the Stripe variables the app still runs: trials work, the Upgrade buttons say payments aren't enabled.

## Test it end to end

1. Register a new account → Settings shows "Pro trial — 14 days left".
2. Plans → **Subscribe to Pro** → pay with `4242 4242 4242 4242`, any future expiry, any CVC.
3. You land on `/plans?checkout=success`; within seconds the page says "You're on Pro". Settings shows the invoice and a working **Manage billing** button.
4. Failed payment: subscribe with `4000 0000 0000 0341` (attaches, then fails on charge) or use the Stripe dashboard "Test clocks" to advance time; the banner turns red and Pro features pause.
5. Portal → cancel: the banner says "Your Pro subscription ends on …".
6. Webhook replay: Stripe dashboard → Events → resend. The response is `{"received":true,"duplicate":true}`; nothing changes twice.

## What each plan can do (enforced on the server)

| | Free | Pro (trial or paid) |
| --- | --- | --- |
| Inventory (VMs, storage), settings, audit log | ✅ | ✅ |
| Cloud accounts / resources / members | 1 / 100 / 1 | unlimited / unlimited / 25 |
| Audit-log history | 7 days | 90 days |
| Cost, anomalies, savings, security, drift, Kubernetes, AI Copilot, approvals, executive report, exports, Slack, webhooks | 🔒 402 | ✅ |

A locked API call returns `402` with `{"code":"plan_required","feature":"…","requiredPlan":"pro","reason":"plan|trial_ended|payment_failed"}`. Data is never deleted on downgrade (except resources beyond the Free cap, which the next sync no longer stores); upgrading restores access, and the next sync refills inventory.

> **Before deploying enforcement:** run `npm run migrate-grant-trials`. Organizations with no subscription record are treated as Free, and would otherwise lose access to paid pages immediately.

## Operations notes

- **Idempotency**: every Stripe event id is claimed in `billingevents` before it is applied; a failed attempt releases the claim so Stripe's retry runs; a crashed attempt is reclaimable after 5 minutes. Rows expire after 90 days.
- **Ordering**: `lastStripeEventAt` prevents an older event from overwriting a newer one.
- **Unknown prices**: a Stripe price that isn't `STRIPE_PRICE_*` never changes the stored plan.
- **Price changes**: change the Stripe price, update `STRIPE_PRICE_PRO`; the website reads the amount from Stripe (10-minute cache), so UI and invoices cannot drift.
- **Support**: grant or extend a trial manually by editing the org's `subscriptions` document (`status: "trialing"`, `plan: "growth"`, `trialEndsAt`).
