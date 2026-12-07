# Panoptes CLI - Development Roadmap

Date: 2026-10-23  
Status: Local alpha implemented in `packages/cli`: 140 API command mappings plus email/password login, logout, profiles, nested help, tables/JSON, confirmations, 2FA prompts and exports. npm publication and live-provider acceptance are pending.

## Implementation update (2026-12-07, v0.2.0 local)

- Three token-based providers added: `digitalocean`, `hetzner` and `linode` now work as provider prefixes and `--provider` choices (`pnpt digitalocean vm list`, `pnpt hetzner accounts connect --credentials-file credentials.json`), matching the web dashboard's six cloud adapters.
- Security/settings parity: `pnpt api-keys list|create|revoke` (scoped keys; the plaintext secret is returned exactly once), `pnpt ip-allowlist show|add|remove` (`--confirm-lockout true` after a lockout-risk 409), `pnpt promo-links list|create|delete` and `pnpt passkeys list|delete`. WebAuthn enrollment/sign-in remain browser-only.
- List flags with choices (`--scopes "resources:read,billing:read"`) validate every item; `--trial-days`/`--max-uses`/`--expires-in` enforce whole numbers. CLI tests 13/13; full repo suite 1597/1597, typecheck and lint clean.
- Not published: registry latest is still `0.1.1`; version bump alone is not a release.

## Implementation update (2026-10-25)

- Soft pastel ANSI color system added: table headers/keys tinted blue, status/severity cells shaded (healthy soft green, degraded soft amber, critical soft coral), colored login/logout notes, help headings and error footer. Only active on interactive terminals; pipes, `--json`, `--no-color` and `NO_COLOR` stay plain. Server data is sanitized before local coloring, so remote values cannot inject escape sequences.
- Default server corrected from `https://app.panoptes.software` (unresolvable) to `https://www.panoptes.software` — the live Vercel production origin (verified against `/api/health` and `/api/auth/csrf`). Web metadata (OpenGraph/JSON-LD) corrected to the same origin.
- `package.json` release metadata added (repository, homepage, bugs, keywords). npm name check: the `@panoptes` scope belongs to another developer's org, so the package ships unscoped as `panoptes-cli` (`@panoptes-software` was available as a branded alternative).
- **Published to npm on 2026-10-25:** `panoptes-cli` is live (`npm install -g panoptes-cli`). Registry latest is `0.1.1` (verified 2026-11-11); the local package is ahead at `0.1.2` and still needs an explicit publish. Publish required a granular access token with `bypass_2fa: true` (npm policy since 2026: new packages need 2FA or a bypass-2FA granular token). Verified end-to-end: global install → `pnpt profile set prod --server https://www.panoptes.software` → `pnpt status` returns healthy production status (exit 0).
- **Onboarding update (2026-10-25, v0.1.1):** new-user gaps closed — `pnpt register` prints browser signup guidance with the server `/register` URL (JSON mode returns a message); `pnpt login` shows the signup hint when prompting email and failed logins link to the register page; `pnpt login` detects a saved session and exits with "Already signed in as …" instead of re-prompting (session now stores the account email); `pnpt logout` without a session exits cleanly. CLI tests 12/12.

## Implementation update (2026-10-23)

- Primary executable is now `pnpt` (`panoptes` remains an alias). `pnpt -v` shows the package version. Fresh-install `pnpt login` uses the app URL declared in the repository, `https://www.panoptes.software`, and asks only email then hidden password. Profiles/environment/`--server` still support self-hosted and local development. Hosted endpoint readiness needs verification before publication.

- User requested email/password prompts. The current client uses the existing NextAuth CSRF-protected credentials login and obtains its own session; it does not copy browser cookies. Password input is hidden and never persisted.
- Current transport calls existing `/api` routes, preserving their server-side authorization and plan/2FA checks. Versioned `/api/v1`, scoped tokens and device authorization below remain a future architecture proposal, not implemented features.
- Windows session storage uses CurrentUser DPAPI; Linux/macOS use owner-only files. Central revocation of copied JWTs and OS keychain integration on Unix remain limitations.
- Implemented module commands cover current API workflows across inventory, cloud accounts, VM operations, billing, schedules, alerts, anomalies, security, optimization, approvals, IaC/drift, Kubernetes, AI, reports, audit, team/invitations, integrations and account settings. See `packages/cli/README.md` and command-specific `--help`.
- Build and fixture-based tests validate route mappings, request contracts and representative login/action/export workflows. No real cloud mutations or Stripe transactions are performed during these tests.
- Production completion still needs deployment/provider acceptance, macOS/Linux checks, scoped automation authentication and npm scope/release setup. Historical phase checkboxes below are planning targets; this update describes the actual implementation.

## 1. Kya npm se install hone wali CLI ban sakti hai?

**Haan, bilkul.** Panoptes ki npm-installable CLI ban sakti hai jo terminal aur CI/CD se existing platform ke workflows operate kare. Recommended approach: TypeScript CLI existing Panoptes backend ko authenticated HTTPS requests bheje. Cloud integrations, MongoDB, background jobs aur business rules server par rahen.

Target experience, package publish hone ke baad:

```bash
npm install -g @panoptes/cli
panoptes --help
panoptes login --server https://your-panoptes.example
panoptes resources list --provider aws
panoptes billing summary --output json
panoptes vm stop RESOURCE_ID
```

Global install ke baghair:

```bash
npx --package=@panoptes/cli panoptes --help
```

`@panoptes/cli` proposed naam hai; npm scope ownership, package availability aur local `panoptes` command collision release se pehle verify karni hogi. In examples ke commands future interface hain, current working commands nahi.

**Important boundary:** npm installation CLI client install karegi. Hosted ya self-hosted Panoptes backend phir bhi required hoga. Offline, standalone cloud-management engine alag project scope hai. Dashboard ke charts ko tables, JSON aur report exports mein represent karenge; checkout aur browser login jaise flows browser khol sakte hain.

## 2. Repository se kya confirm hua?

| Area | Current evidence | CLI par impact |
| --- | --- | --- |
| Application | Root `package.json`: private Next.js/TypeScript application; CLI `bin` absent | Separate publishable package chahiye; root app private rahe |
| Authentication | `src/lib/auth.ts`, `src/lib/session.ts`: NextAuth browser session, `requireSession()` | CLI bearer-token authentication naya kaam hai |
| Authorization | `src/lib/roles.ts`: owner, admin, member, viewer | Commands same server permissions follow karein |
| Tenant boundary | Session includes organization ID; resource access org-scoped | Client-supplied org ID authority nahi ban sakti |
| Mutations | VM action helper uses origin guard, role checks, 2FA and audit | CLI access mein ye protections preserve karni hain |
| Product APIs | `src/app/api/` mein resource, billing, security, K8s, drift, AI, reports, integrations routes | Kaafi business logic reuse ho sakta hai |
| Product gaps | `MISSING_AND_INCOMPLETE_FEATURES.md` records partial/missing workflows | Missing backend functionality CLI se automatically complete nahi hogi |

README aur older roadmap mein kuch claims current code se different hain. Phase 0 mein route methods, payloads, permissions aur actual behavior verify karke final parity checklist banegi. Route file hona production verification ka substitute nahi hai.

## 3. Recommended architecture

```text
Terminal / CI
    |
    v
@panoptes/cli (commands, config, output, HTTP client)
    |
    | HTTPS + scoped access token
    v
Panoptes /api/v1 (versioned CLI contract)
    |
    | identity + organization + role + scope + plan + 2FA
    v
Shared server services
    |
    +-- MongoDB / encrypted cloud credentials
    +-- AWS / Azure / GCP / Kubernetes providers
    +-- Sync / scans / reports / notification jobs
```

- Existing web `/api/...` handlers continue working. New `/api/v1/...` adapters call shared services; handlers mein business logic duplicate na ho.
- Incrementally service extraction karein; poori Next.js app rewrite ya backend migration prerequisite nahi.
- Public API schema define karein, including pagination, errors, dates, money units, downloads and asynchronous operations. OpenAPI contract aur generated client useful target hain.
- CLI package mein Next.js, Mongoose, cloud SDKs, `.env`, kubeconfigs ya production secrets bundle na hon.
- CLI profiles different server/account contexts select karein. Multi-organization membership/switching ko existing support assume na karein.

Proposed structure:

```text
packages/cli/
  package.json
  tsconfig.json
  README.md
  src/
    bin.ts
    commands/
    client/
    config/
    output/
  tests/
src/lib/services/           # Incrementally extracted server workflows
src/lib/cli-auth/           # Token validation and identity resolution
src/app/api/v1/             # New versioned public API adapters
docs/cli/                  # Command reference and automation examples
```

Start with one CLI package using TypeScript, a command parser and Node HTTP APIs. Parser/build-tool versions implementation ke waqt verify aur pin karein. Root scripts/build se CLI ko isolate karein; shared SDK ko separate package tab banayein jab second consumer ho.

## 4. Authentication aur security design

### MVP login

- [ ] Dashboard mein personal access token create/list/revoke flow add karein. Raw token creation par sirf ek dafa show ho; database mein hash, expiry, scopes, user/org association aur last-used metadata rahe.
- [ ] `panoptes login` secure hidden prompt se token le; `PANOPTES_TOKEN` CI ke liye supported ho. Token command-line argument mein pass na karwayein.
- [ ] `panoptes whoami`, `logout`, profile list/use aur server validation implement karein. Local logout aur server token revocation ka difference clear ho.
- [ ] OS credential store preferred ho. Headless systems par environment token use ho; file fallback explicit ho, restrictive permissions/Windows ACLs ke saath. Plain config mein token default se store na ho.
- [ ] Server token validity ke saath current user membership, role, scopes aur plan recheck kare. Effective permissions token scope aur current user permissions ka intersection hon.
- [ ] Cookie routes ki CSRF/origin protections preserve hon. Bearer routes explicit authentication use karein; sirf `Authorization` header ki presence guard bypass na kare.
- [ ] 2FA-required operations protected rahen. Interactive OTP hidden prompt se mile; `--yes` sirf confirmation skip kare, permissions/2FA/approval nahi.
- [ ] CI mein 2FA-required writes fail clearly jab tak explicit, narrowly scoped automation policy implement na ho. TOTP seed store karke bypass na banayein.
- [ ] Tokens, cloud credentials, Terraform secrets, webhook secrets aur sensitive logs redact hon. Tokens ko cross-host redirects par forward na karein; HTTPS default ho, local development exception explicit ho.

### Later login improvement

Browser-assisted device authorization: short-lived one-time device request, browser mein authenticated approval, bounded polling, expiration/denial handling aur token issuance. Google/browser-auth users bhi ye flow use kar sakein. Ye new server functionality hogi, existing NextAuth cookies copy karna nahi.

## 5. Feature parity map

Neeche command groups proposed hain. Existing routes ka token-enabled version aur contract verification har group ke liye required hai.

| Module | Proposed commands under `panoptes` | Existing API family / gap | Phase |
| --- | --- | --- | --- |
| Login/config | `login`, `logout`, `whoami`, `config`, `profiles` | New token/profile capabilities | 1-2 |
| Dashboard/search | `overview`, `search QUERY`, `health` | `/dashboard/overview`, `/search`, `/health` | 2 |
| Cloud accounts | `accounts list/connect/test/sync/disconnect` | `/cloud-accounts` and child routes; credential input via file/stdin | 2-3 |
| Resource inventory | `resources list`, `resources stats`, `resources export` | `/resources`, `/resources/stats`, `/resources/export` | 2 |
| VM controls | `vm start/stop/restart RESOURCE_ID` | `/resources/[id]/start|stop|restart` | 3 |
| VM schedules | `schedules list/create/update/delete` | `/schedules` | 3 |
| Cloud costs | `billing summary/trend/by-service/forecast/export` | `/billing/*`; forecast is existing model, not promised ML | 2 |
| Subscription | `subscription show`, `billing plans/invoices/checkout/portal` | `/subscription`, `/billing/*`; owner-only where required; checkout/portal browser handoff | 5 |
| Anomalies | `anomalies list/update` | `/anomalies`; expose only supported transitions | 3 |
| Alert rules | `alerts list/create/update/delete` | `/alerts` | 3 |
| Security | `security summary/scan/findings/update/export` | `/security/*`; existing scanner coverage only | 4 |
| Optimization | `optimization summary/scan/list/update/export` | `/optimization/*`; remediation gaps tracked separately | 4 |
| Approvals | `approvals list/request/approve/reject/execute` | `/action-requests`; verify transitions and executable action types | 4 |
| IaC state/drift | `iac states list/upload/delete/check`, `drift summary/findings/update/export` | `/iac-states`, `/drift/*`, `/iac-drift/export` | 4 |
| Kubernetes | `k8s clusters list/connect/delete/sync`, `k8s nodes/pods`, `k8s namespaces` | `/k8s-clusters` plus resource inventory | 4 |
| Kubernetes operations | `k8s logs`, `k8s pod restart/delete`, `k8s deployments list/scale` | Resource pod routes and cluster deployment/pod routes | 4 |
| Kubernetes observability | `k8s metrics`, `k8s events` | Cluster metrics/events routes; verify provider prerequisites | 4 |
| AI Copilot | `ai ask QUERY`, `ai history`, `ai config` | `/ai/query`, `/ai/history`, `/ai/config`; existing limits apply | 5 |
| Reports/audit | `reports executive/export`, `audit list/export` | `/reports/executive`, `/audit-logs` and export routes | 2, 5 |
| Team management | `team list/update/remove`, `invitations list/create/revoke` | `/users`, `/invitations`; enforce owner/admin boundaries | 5 |
| Notifications | `slack list/connect/update/delete/test`, `webhooks list/create/update/delete/test/rotate-secret` | `/slack`, `/webhooks` and child routes | 5 |
| Delivery history | `deliveries list/show/redeliver` | Integration delivery lists and `/deliveries/[id]` routes | 5 |
| Account/security settings | `account export`, `account password`, `account 2fa` | `/account/data`, auth change-password and settings two-factor; inspect supported methods | 5 |

All route families above are relative to existing `/api`. Commands describe target coverage, not proof that every proposed verb already has a matching server method.

Browser handoffs also cover registration, password recovery and invitation acceptance where appropriate. Public marketing/pricing pages do not need terminal replicas.

### Separate backend backlog

Pod interactive exec/PTY, true streaming log follow, historical metrics, additional resource types, scheduled reports, multi-org switching, SSO/SCIM, custom roles and unsupported remediation actions require their own backend work where absent. Phase 0 must reconcile older gap documents against current source before classifying them. CLI v1 targets implemented workflows; future product features extend parity afterwards.

## 6. Terminal and automation contract

User preference: commands easy aur predictable hon. Prefer `panoptes status`, `panoptes profile`, `panoptes vm list/start/stop`; common workflows mein unnecessary nesting avoid karein. Saved defaults reuse hon, help mein copyable examples hon aur errors mein recovery step ho. Existing longer aliases backward compatibility ke liye supported rahen. JSON/CI flags optional advanced features rahen.

- Default readable table/text; `--output json` stable machine output. JSON stdout contains data only; prompts, diagnostics and progress go to stderr.
- Common options: `--profile`, `--server`, `--output`, `--timeout`, `--no-color`, `--non-interactive`, `--yes`; precedence: explicit flags > environment > selected profile > defaults.
- Pagination: `--page`, `--limit`, optional `--all` with bounded fetching. Inventory displays last sync time; cached data must not be labeled live.
- Mutations show resource ID/name, provider and organization before confirmation. Noninteractive execution never hangs waiting for input.
- `--dry-run` only for commands with a defined preview contract. Label local previews as previews, not proof a cloud operation will succeed.
- Network requests have deadlines. Retry safe reads with bounded backoff; mutation retries require server idempotency protection. Handle rate limits using server retry guidance.
- Long operations need explicit status semantics. Add job IDs/status endpoints before promising `--wait`; distinguish accepted request, observed progress and confirmed completion.
- Exports use explicit `--file`, stream binary files safely and require explicit overwrite. Existing CSV/XLSX formats preserved where supported.
- AI responses remain advisory; suggested changes must pass explicit action confirmation and server approval policies.

Proposed exit codes: `0` success, `1` unexpected failure, `2` invalid usage, `3` authentication failure, `4` permission/plan denial, `5` network/upstream failure, `6` policy/approval/2FA required, `7` rate limited, `130` interrupted. Final mapping must be documented and tested consistently.

## 7. Phased execution plan

Estimates focused developer-days hain, assuming one developer familiar with this codebase. New backend product features, provider account setup and external review delays excluded hain.

### Phase 0 - Contract audit (2-3 days)

- [ ] Each feature ke methods, request/response schema, auth, role, plan and 2FA requirements record karein.
- [ ] Existing vs partial vs missing workflows confirm karein; parity matrix ko route-level checklist banayein.
- [ ] Package name, supported Node release lines and API compatibility policy decide karein.
- [ ] First release read-only scope freeze karein.

Exit: Reviewed API contract aur executable backlog; unknown features ko implemented mark na kiya gaya ho.

### Phase 1 - Token-enabled server API (5-8 days)

- [ ] Token persistence, issuance UI, revocation, expiry, scopes and rate limits build karein.
- [ ] Versioned identity/health/read endpoints aur shared service boundaries introduce karein.
- [ ] Tenant isolation, revoked token, role downgrade, plan changes and cookie-auth regressions test karein.

Exit: Valid token sirf authorized org data read kare; invalid/revoked/over-scoped access deny ho; dashboard auth unaffected ho.

### Phase 2 - Installable read-only alpha (4-6 days)

- [ ] CLI package, executable entry, help/version, profiles, login/logout and output implement karein.
- [ ] Inventory, account listing, overview, search, billing read APIs and audit read/export implement karein.
- [ ] Packed tarball clean environment mein install karke global command aur npx-style invocation verify karein.

Exit: User install -> login -> list resources -> JSON/export workflow complete kar sake. Target `0.1.0-alpha`.

### Phase 3 - Operational writes (5-7 days)

- [ ] Cloud account lifecycle/sync, VM actions, schedules, alert rules and anomalies implement karein.
- [ ] Confirmation, 2FA, audit attribution, retry safety and async completion behavior implement karein.
- [ ] Safe mock-backed tests aur controlled real-provider smoke checks karein.

Exit: Authorized operations correct target par execute hon; rejected operations side effects na karein. Target beta milestone.

### Phase 4 - Advanced cloud workflows (7-10 days)

- [ ] Security, optimization, approvals, IaC/drift and current Kubernetes features implement karein.
- [ ] Large files, malformed Terraform/kubeconfig, namespace scoping, logs and provider failures cover karein.
- [ ] Unsupported remediation explicitly reject ho; success ka false response na ho.

Exit: Parity matrix ke supported advanced workflows contract tests pass karein.

### Phase 5 - Full current-feature coverage (5-8 days)

- [ ] AI, executive reports, subscriptions, team, settings and integrations complete karein.
- [ ] Notification delivery inspection/retry aur secret rotation workflows add karein.
- [ ] Browser handoffs, account recovery links and device-login enhancement prioritize karein.

Exit: Current supported workflows ke liye terminal command ya documented browser handoff available ho.

### Phase 6 - Release hardening (4-6 days)

- [ ] Windows PowerShell, macOS and Linux installation/command tests karein.
- [ ] CI examples, troubleshooting, command reference, changelog and upgrade policy write karein.
- [ ] Tarball contents/security review, compatibility tests and clean-machine smoke tests pass karein.
- [ ] Controlled beta feedback resolve karke npm v1 release karein.

Exit: Versioned release package reproducible ho, supported matrix pass ho aur no known critical security defect pending ho.

**Planning range:** read-only alpha ~11-17 developer-days; complete current-feature v1 ~32-48 developer-days, roughly 7-10 working weeks plus contingency. Dates phase 0 audit ke baad refine hon. Missing platform features add karne se timeline increase hogi.

## 8. npm packaging and release

Separate `packages/cli/package.json` ka illustrative minimum:

```json
{
  "name": "@panoptes/cli",
  "version": "0.1.0-alpha.1",
  "description": "Command-line client for Panoptes",
  "type": "module",
  "bin": {
    "panoptes": "dist/bin.js"
  },
  "files": ["dist", "README.md"],
  "publishConfig": {
    "access": "public"
  }
}
```

Implementation mein tested `engines.node`, build/test scripts, dependencies, license decision aur repository metadata add hon. `dist/bin.js` ke start par `#!/usr/bin/env node` ho. Root app ka `private: true` retain karein; publish command CLI directory se hi run ho. npm `bin` executable mapping aur `private` behavior documented hain: [npm package.json reference](https://github.com/npm/cli/blob/latest/docs/lib/content/configuring-npm/package-json.md).

Release checklist:

1. CLI build, typecheck, tests aur server compatibility checks pass.
2. CLI folder se `npm pack --dry-run`; secrets, root app, test fixtures aur unwanted files absent verify.
3. `npm pack` tarball ko isolated prefix/test environment mein install; executable and authenticated smoke tests run.
4. Maintainer access aur registry security configure; supported trusted publishing/provenance setup release time par verify.
5. Alpha: `npm publish --access public --tag alpha`; stable validated v1 ke liye latest tag use.
6. Published package fresh environment se verify; rollback guidance mein previous known-good version pin karein. Published version overwrite nahi hoti.

Scope ownership/public access: [npm scope documentation](https://docs.npmjs.com/cli/v11/using-npm/scope/). Publication/version behavior: [npm publish documentation](https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npm-publish.md).

## 9. Validation and definition of done

- [ ] Unit coverage: parser, config precedence, output, exit codes and secret redaction.
- [ ] API contract coverage: schemas, filters, pagination, export formats and old/new API compatibility.
- [ ] Security coverage: cross-org IDs, expired/revoked tokens, scope/role/plan denial, 2FA, and safe redirects.
- [ ] Workflow coverage: login -> list -> action/approval -> audit; malformed input and upstream failure cases included.
- [ ] Async coverage: timeout, interrupted polling, duplicate request and uncertain operation outcome.
- [ ] Packaging coverage: tarball installs and executable launches on each supported OS/Node line.
- [ ] Browser regression coverage: existing web authentication and shared services continue to work.
- [ ] Real-provider checks use explicitly selected test resources; mock success alone live readiness prove nahi karta.
- [ ] Every parity-map workflow has a passing test, a verified handoff, or an explicitly documented backend blocker.

## 10. First implementation sprint

Start order: **contract audit -> token authentication -> CLI skeleton -> resource listing + JSON -> packed installation test**. Pehle read-only alpha ship-ready banayein, phir writes aur advanced modules phased approach mein complete karein. Is se npm distribution early validate hogi aur existing backend permissions har stage par preserve hongi.
