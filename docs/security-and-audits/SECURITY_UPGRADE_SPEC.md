# Panoptes Security Upgrade — Spec

**Date:** 2026-12-02
**Status:** Approved for implementation, delivered in vertical slices (Model → API → UI → Test, each independently committable).

---

## Goal

Bring Panoptes security depth from "selected checks" to enterprise grade, on top of the existing posture scanner, RBAC, TOTP 2FA, audit log and rate limiting:

1. **Deeper CSPM checks** — MFA, encryption-at-rest, storage logging/versioning, secure transport — with CIS benchmark mapping shown in the UI.
2. **Security event log (SIEM-lite)** — one org-scoped, queryable timeline of security events (login failures, lockouts, 2FA failures, rate-limit hits, CSP violations, new critical findings).
3. **CSP violation collection** — the existing Report-Only CSP starts reporting into the event log instead of discarding violations.
4. **Secrets scanning on Terraform state upload** — reuse gitleaks (MIT) rules to block uploads containing known secret patterns.
5. **Scoped API keys** — hashed, prefix-style keys for CLI/automation on selected read endpoints.
6. **Org IP allowlist** — org-scoped CIDR allowlist enforced in the session callback (fails closed).
7. **Passkeys (WebAuthn)** — passwordless/MFA passkey sign-in via `@simplewebauthn/server`.
8. **Bug fix** — close the known cross-tenant leak in the iac-drift export route.

## Non-goals (this round)

- SAML SSO / SCIM — documented as Phase 2 (NextAuth 4 BoxyHQ provider + `@boxyhq/saml20`, both MIT). Needs a test IdP; will be a separate spec.
- Log shipping outside MongoDB (pino/OTel transport) — events stay in MongoDB; transport is a later deployment concern.
- Any GPL/AGPL/SSPL code reuse — ScoutSuite (GPL-2.0), Cloudsploit (GPL-3.0), unkey (AGPL-3.0) are explicitly excluded.
- Automated remediation of findings (approval flows already exist; unchanged).

## OSS reuse (license-verified, research 2026-12-02)

| Component | License | Use |
|---|---|---|
| Prowler (`prowler-cloud/prowler`) | Apache-2.0 | Conceptual reference for check logic/thresholds (no code copy) |
| gitleaks (`gitleaks/gitleaks`) | MIT | Subset of MIT-licensed regex rules ported for TF-state scan, with attribution |
| `@simplewebauthn/server` | MIT | Passkey implementation (Node 22+, official Next.js examples) |
| keypal (`izadoesdev/keypal`) | MIT | API-key hashing/prefix design pattern reference |
| `@boxyhq/saml20` / `@node-saml/node-saml` | MIT | Phase 2 (SAML SSO) |

No maintained pure-JS secrets engine exists; npm gitleaks wrappers download Go binaries at runtime — not used.

---

## Slice 0 — Fix drift-export cross-tenant leak

**File:** `src/app/api/iac-drift/export/route.ts` — `DriftFinding.find({})` without organization scoping.

- Filter by the org's account IDs / drift states owned by the session org (same pattern as the sibling check route).
- Test: route test asserting another org's drift findings are never exported.
- **Acceptance:** vitest passes; export returns only the current org's rows.

## Slice A — Deep CSPM checks + CIS mapping

**New finding types** (add to `FINDING_TYPES`, `providers/types.ts` union, UI label map, summary route, `src/lib/api.ts` client type):

| Type | Check | Providers | Severity |
|---|---|---|---|
| `no_mfa` (un-reserve) | AWS root account MFA (`GetAccountSummary.AccountMFAEnabled`), IAM users with login profile and no MFA device | AWS only; GCP/Azure skipped v1 (org-policy/Graph API — documented) | critical (root) / high (users) |
| `unencrypted_storage` | AWS EBS volumes without encryption (`DescribeVolumes`) | AWS | medium |
| `storage_logging_disabled` | S3 server-access logging off (`GetBucketLogging`); GCS bucket logging off (bucket metadata) | AWS, GCP | low |
| `storage_versioning_disabled` | S3 versioning off (`GetBucketVersioning`); GCS versioning off | AWS, GCP | low |
| `insecure_transport` | Azure storage account `enableHttpsTrafficOnly=false` | Azure | medium |

**New dependency:** `@aws-sdk/client-iam` pinned `3.1118.0` (matches existing AWS SDK pins).

**Implementation pattern** (existing): one shared SDK client per scan; pure helpers/builder in `src/lib/security/rules.ts`; per-provider check functions inside `scanSecurity()` in `src/lib/providers/{aws,gcp,azure}.ts`; mock provider emits deterministic samples; dedupe via stable `resourceExternalId`; convergence sweep unchanged.

**CIS mapping:** static map `findingType → CIS benchmark IDs` in `rules.ts` (e.g. `no_mfa` → AWS CIS 1.4 §1.5/§1.10; S3 logging → §3.9; versioning → §2.1.5; EBS encryption → §2.2.1; GCS logging → GCP CIS §5.3; Azure HTTPS → Azure CIS §3.1). Rendered as a small badge per finding row on the security page and in exports.

**Tests:** pure-function tests in `securityRules.test.ts`; provider scanner tests in `awsProvider.test.ts` / `gcpProvider.test.ts` / `azureProvider.test.ts` / `mock.test.ts` (mock SDK responses).

**Acceptance:** `npm run typecheck`, `npm test`, targeted vitest files green; no changes to existing finding semantics.

## Slice B — Security event log + CSP violation collection

**Model:** `src/models/SecurityEvent.ts`
```
{ orgId: ObjectId ref Organization (required), userId?: ObjectId ref User,
  type: enum(login_failure|account_locked|totp_failure|rate_limited|csp_violation|
             security_scan|finding_critical|session_revoked|org_ip_denied),
  severity: low|medium|high|critical, sourceIp?, userAgent?,
  documentUri?, blockedUri?, violatedDirective?,
  details: Mixed, createdAt }
```
Indexes: `{orgId, createdAt:-1}`, `{orgId, type, createdAt:-1}`. Hot-reload-safe singleton pattern (see `SecurityFinding.ts`).

**Ingestion:** `logSecurityEvent(orgId, type, meta)` helper in `src/lib/security/events.ts` (fire-and-forget, never breaks the action — same contract as `logAudit`). Hook existing sites: login failure/lockout (`src/lib/auth.ts`), TOTP failure (`src/lib/twoFactor.ts`), new critical finding (`src/lib/sync/securityScan.ts`), session revoke, IP-allowlist denial (Slice E).

**CSP report endpoint:** `POST /api/security/csp-report` — public (browser-fired), zod-validated `{csp-report}` envelope with bounded fields, rate-limited 30/min/IP, org attribution when a valid session cookie exists, else anonymous. Middleware adds `report-uri /api/security/csp-report` to the existing CSP header (Report-Only stays default; enforcement unchanged — no weakening).

**API:** `GET /api/security/events?type=&severity=&q=&from=&to=&page=&limit=` — `requireSession` + `requireFeature("security_scanning")`, org-scoped, retention clamped per plan (`auditLogRetentionDays`), max limit 100.

**UI:** new `/security/events` page (client component following `security/page.tsx` patterns): type/severity filters, time range, search, pagination. Nav entry in `src/lib/navigation.ts` under Risk & operations. Gate inherited via `/security` route prefix.

**Tests:** model + events helper unit tests; csp-report route test (shape validation, rate limit, org attribution); events route test (auth, org-scoping, pagination, retention clamp).

**Acceptance:** violations appear in the events page after a blocked inline script on a local dev run; export not required this slice.

## Slice C — Secrets scan on TF state upload

- New module `src/lib/security/secretScan.ts`: ported subset of gitleaks MIT rules as TS regexes (AWS access keys, GCP service-account JSON, Azure connection strings, generic private keys, Slack tokens, Stripe keys). Attribution comment linking gitleaks MIT license.
- Hook: `POST /api/iac-states/route.ts` after `parseTfState`, before persist. Walk stringified state (bounded depth); on match → 422 with `{code:"secrets_found", secretTypes:[...]}` (types only, **never values**), audit event, no persist.
- Tests: unit tests per pattern family + route test asserting rejection and that no state is stored.

**Acceptance:** uploading a fixture state containing `AKIA...`-style key is rejected with `secrets_found`.

## Slice D — Scoped API keys

**Model:** `src/models/ApiKey.ts`
```
{ orgId (required), userId (required), name (required),
  prefix: "pnpt_live", keyId: "pnpt_live_<32hex>" (unique),
  keyHash: sha256(secret) select:false, last4,
  scopes: [enum: security:read|resources:read|billing:read],
  lastUsedAt?, expiresAt?, revokedAt?, createdAt }
```

**Routes:** `POST /api/settings/api-keys` (returns plaintext key once), `GET /api/settings/api-keys` (masked list), `DELETE /api/settings/api-keys/[id]` (revoke). Auth: `requireSession` + `requireManageMembers`? — decided: `requireSession` + `requireWriteAccess` + audit; org-owner only is unnecessary. Rate-limit 10/min. Key generation: `crypto.randomBytes`, hash with SHA-256, constant-time compare (reference: keypal pattern, MIT).

**Enforcement:** helper `requireSessionOrApiKey(req, scope)` in `src/lib/session.ts`. Adopted on a defined read-only subset: `GET /api/security/findings`, `GET /api/security/summary`, `GET /api/resources`, `GET /api/billing/summary`. All other endpoints stay cookie-session-only (documented). Bearer format: `Authorization: Bearer pnpt_live_...`.

**UI:** Settings section "API keys" (create/name/scope/list/revoke/plaintext-once dialog).

**Tests:** model/hash/compare unit tests; route tests (CRUD, auth, org-scoping, plaintext-once); enforcement helper test (valid key, revoked key, wrong scope, expired).

**Acceptance:** CLI-style curl with a `resources:read` key returns 200 on `/api/resources` and 403 on a write route; cookie flows unchanged.

## Slice E — Org IP allowlist

- `Organization` model gains `allowedIpCidrs: [String]` (empty = disabled).
- Settings UI section (owner-only): add/remove CIDR entries (zod-validated).
- Enforcement in the NextAuth session callback (`src/lib/auth.ts`) — the choke point for pages and APIs: if allowlist non-empty and `clientIp` does not match (loopback-normalized `::1`/`::ffff:127.0.0.1` treated equal), session fails closed → `org_ip_denied` SecurityEvent + audit. Recovery: support email (documented).
- Tests: matcher unit tests (IPv4/IPv6/loopback/CIDR edges) + session-callback rejection test.

**Acceptance:** adding `8.8.8.8/32` and reloading from another IP signs the user out; removing the entry restores access.

## Slice F — Passkeys (WebAuthn)

- Dependency: `@simplewebauthn/server` (MIT).
- Model `src/models/PasskeyCredential.ts`: `{userId, credentialId (unique), publicKey, counter, transports[], deviceLabel, createdAt}`.
- Routes under `/api/auth/passkeys`: `GET /register/begin`, `POST /register/verify` (session-required, enrollment), `GET /auth/begin`, `POST /auth/verify` (login), `GET /` list, `DELETE /[id]` (session-required, audit).
- Login flow: `authorize()` returns `{needsPasskey, passkeyChallenge}` when the user has credentials; client completes assertion and resubmits via credentials provider second step with a single-use challenge (stored in User doc, replay-guarded like TOTP).
- Tests: unit tests with `@simplewebauthn/server` verification fakes; route tests. Browser acceptance on localhost (secure context) via user-provided test setup.

**Acceptance:** enroll a passkey in Settings, sign out, sign in with the passkey (no password); TOTP flow unchanged.

## Phase 2 (documented only, separate spec)

- SAML SSO via NextAuth BoxyHQ provider + `@boxyhq/saml20` (MIT); SCIM provisioning.
- Redis-backed rate limiting (multi-instance).
- Security-event shipping to external SIEM (pino/OTel).

---

## API contract summary

| Endpoint | Method | Auth | Notes |
|---|---|---|---|
| `/api/security/csp-report` | POST | public + rate limit 30/min/IP | CSP violation intake |
| `/api/security/events` | GET | session + `security_scanning` | org-scoped, paginated |
| `/api/settings/api-keys` | GET/POST | session + write | create returns plaintext once |
| `/api/settings/api-keys/[id]` | DELETE | session + write | revoke |
| `/api/auth/passkeys/*` | GET/POST/DELETE | session (register/manage); public begin (login) | WebAuthn |
| Bearer subset | GET | API key + scope | findings, summary, resources, billing summary |

## Acceptance criteria (whole effort)

1. `npm run typecheck` clean; `npm test` green including all new test files; `npm run lint` clean.
2. Each slice committed independently with its own tests.
3. No existing behavior regressions: existing finding semantics, CSP directives, and cookie-session flows unchanged (except slice 0 fix and slice A additions).
4. Docs updated after final slice: `README.md` claims, `docs/FEATURE_MATRIX.md`, `docs/IMPLEMENTATION_STATUS.md`, landing honesty copy where it mentions security coverage.

## Rollback plan

Every slice is additive except 0 (bug fix) and F (login flow). Rollback per slice = remove routes/model + drop collection (`db.securityevents.drop()` etc.), uninstall added dependency (`@aws-sdk/client-iam`, `@simplewebauthn/server`). Session-callback changes (E) revert by deleting the field usage — no data migration. No destructive migrations anywhere.
