# UI redesign — "Operations Atlas"

Status: Phases 0–5 complete for the whole product (marketing, auth, console, public pages).
Backend, APIs, RBAC, billing and real data are untouched except one additive field set on
`GET /api/dashboard/overview` (see "Frontend ↔ backend wiring").

## Principles applied
- Neutral first; one industrial-blue action colour; amber is reserved for warnings, red for errors.
- No serif anywhere. Inter (UI) + JetBrains Mono (IDs, code). `font-serif`/`display` map to Inter.
- Flat, border-first surfaces; shadows only on popovers/modals. Radius 6px.
- Light / dark / system via `next-themes` (class strategy). No flash: tokens are CSS variables, logo and
  screenshots switch with CSS (`dark:`), not JS.
- Truthful data: no fabricated numbers, customers or uptime. Unknown is never shown as `$0`.
  Stale data is labelled with the exact last-sync time (UTC).

## Design tokens (src/app/globals.css)
Surfaces `--background / --card / --muted`, text `--foreground / --muted-foreground`,
action `--primary` (light `#2559A6`, dark `#80ABED`), status `--success / --warning / --error / --info`
(+ `-muted` and `-border`), form boundary `--border-control` (3:1), chart palette `--chart-*`.
Legacy names (`--accent-*`, `--text-*-hsl`, `accent-*` utility classes) are kept and re-pointed so
untouched components inherit the new look.

### Contrast audit (computed from the live tokens in Chromium)
| Pair | Light | Dark |
| --- | --- | --- |
| foreground / background | 15.15 | 15.87 |
| muted-foreground / background | 5.89 | 8.50 |
| muted-foreground / card | 6.32 | 7.62 |
| primary / background | 6.41 | 7.54 |
| primary-foreground / primary | 6.87 | 7.57 |
| success / card | 5.26 | 8.85 |
| warning / card | 5.51 | 9.06 |
| error / card | 5.98 | 6.79 |
| info / card | 6.87 | 8.11 |
| border-control / background (non-text, needs 3:1) | 3.40 | 4.46 |

All text pairs ≥ 4.5:1; form-control boundaries ≥ 3:1.

## Frontend ↔ backend wiring (what the Overview shows, and where it comes from)
| UI element | Source | Notes |
| --- | --- | --- |
| Needs attention list | `GET /api/dashboard/overview` → `buildAttentionItems()` (`lib/dashboardState.ts`) | Every row links to a filtered screen (`/security?severity=…`, `/vms?status=error`, `/alerts`, `/anomalies`, `/kubernetes`, `/settings`). |
| Spend card | overview `costState` (`locked / no_accounts / no_data / available`) | Plan-locked and "no data yet" are different from `$0`; excludes providers with no cost data and says so. |
| Cloud coverage table | overview `providerCoverage` | Per provider: accounts, resources, spend, last sync, state. |
| Sync status chip | `AppTopbar` ← `lib/dashboardContext.ts` (`lastSyncedAt`, `staleAfterMinutes`) → `lib/freshness.ts` | States: never / fresh / stale / invalid; exact UTC timestamp in the tooltip. |
| Demo accounts badge | overview `hasDemoAccounts` | Shown when any connected account is a mock account. |
| Plan locks in nav | `SubscriptionProvider` / `routeFeatureFor` (billing) | Unchanged; lock icon only, access is still enforced by API (`requireFeature` → 402). |
| Recent activity | audit log, current user only | Labelled "Your recent activity". |

Only API change: `/api/dashboard/overview` now additionally returns `costState`, `providerCoverage`,
`hasDemoAccounts`. Existing fields are unchanged.

## Route checklist (all routes and RBAC preserved)
| Route | Status | Notes |
| --- | --- | --- |
| `/` (console Overview) | ✅ rewritten | attention list, KPI cards, coverage, recent activity |
| `/dashboard` | ✅ | same component |
| `/vms`, `/storage` | ✅ | filters deep-linkable via `?provider=&status=` |
| `/kubernetes` | ✅ | tokens, tables, empty state |
| `/billing` (Cost analysis) | ✅ | chart palette moved to blue/neutral + provider colours |
| `/anomalies`, `/optimization` | ✅ | |
| `/security`, `/iac-drift`, `/alerts`, `/action-requests` | ✅ | warning/error tokens, icon+text status badges |
| `/executive`, `/copilot`, `/audit-log` | ✅ | |
| `/plans`, `/settings` (+ billing, Slack, webhooks) | ✅ | |
| `/onboarding` | ✅ | |
| `/login`, `/register`, `/forgot-password`, `/reset-password` | ✅ | form boundary 3:1 |
| `/` (public), `/home`, `/pricing` | ✅ rewritten | landing; real screenshots; plan limits from `lib/billing/entitlements.ts` |
| `/docs`, `/status`, `/privacy`, `/terms` | ✅ | `PublicShell`; fake uptime figure removed |
| `not-found`, `error` | ✅ | `PublicShell` |

## Navigation
`lib/navigation.ts` is the single source for sidebar + mobile menu. Groups: Overview · Inventory ·
Cost · Risk & operations · Insights · Organization. All 16 legacy routes kept. Skip link, `Ctrl K`
focus for search, active-route indicator, lock icons for plan-gated areas.

## Marketing site
- Old dark/cream "paper" palette and serif display type removed (`.pl` CSS deleted).
- Product tour uses real console screenshots from a sample workspace (light + dark), labelled
  "Sample workspace · demo data". Invented dollar figures and sample logs were removed.
- Free / Pro / Enterprise limits and feature matrix are generated from the same entitlement config the
  console enforces; the Pro price still comes from Stripe (`getProPrice`) with the config fallback.
- SSO/SAML stays labelled "In development"; Beta is stated plainly.

## Logo
`public/logo-mark-light.png` (ink + blue) and `public/logo-mark-dark.png` (white + light blue) are
recoloured from `logo-mark.png` to match the new palette; `components/Logo.tsx` picks one with CSS.
Original `logo.png` / `logo-mark.png` are untouched (the OG image still uses `logo.png`).

## QA log
- `tsc --noEmit`: clean. `eslint src`: clean. `vitest`: 23 files / 334 tests pass (18 new for freshness,
  navigation, dashboard state).
- `next build`: succeeds (fonts mocked in the sandbox because Google Fonts is unreachable there; in
  normal environments `next/font` fetches Inter and JetBrains Mono as before).
- Horizontal overflow check at 320 / 375 / 768 / 1280 px for 24 views: none. (Fixed: audit-log date
  filter, approvals status tabs, docs permission snippets.)
- Visual review in light and dark of: Overview (empty / free / no-data / stale / mobile), Login,
  Register, Forgot password, 404, Privacy, Terms, Status, Docs, VMs, Storage, Billing, Alerts,
  Security, Anomalies, Settings, Plans, Kubernetes, Optimization, Copilot, Landing.

## Known limits / follow-ups
- Role-aware hiding of nav items is not implemented (there is no `SessionProvider`); access is still
  enforced by pages and API routes. Plan locks are shown.
- "Your recent activity" is the current user's audit events only.
- Privacy page "Last updated" shows the current date; set a fixed date when the policy text is final.
- Pages render error/empty states in the visual harness where no fixture existed (Executive,
  Optimization, Drift, Audit, Approvals, Copilot); they should be re-checked once against real data.
- No before/after image pairs were captured for the pre-redesign UI.
