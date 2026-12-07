# PANOPTES — UI/UX DESIGN SYSTEM & IMPLEMENTATION SPECIFICATION
**Version:** 1.0 | **Date:** 2026-10-22 | **Status:** Implementation-ready design direction, validate against repository
**Applies to:** Public marketing site, authentication/onboarding, authenticated multi-cloud control plane, responsive light and dark modes.

> **MANDATORY AGENT INSTRUCTION:** This is a complete visual/interaction redesign of an EXISTING Next.js system, not authorization to rewrite its backend. First inspect the codebase and route map; preserve all APIs, permissions, cloud integrations, database models, pricing logic, auth/session flows, data semantics and real user data. NEVER replace working features with static mocks. A UI is finished only when its real interactions continue to work. No fabricated customers, testimonials, certifications, savings statistics, security assurances, or live data.

## 1. Design goal and identity

Panoptes is a serious multi-cloud operations platform for engineers, infrastructure managers, security teams and finance stakeholders. It must feel like a trustworthy operational tool—closer in discipline to AWS Cloudscape, IBM Carbon, GitLab Pajamas and Vercel Geist—without copying their product branding or layouts.

**Chosen direction: OPERATIONS ATLAS.** A neutral-first, precise, high-information system with restrained **industrial blue** for actions and a warm **signal amber** used ONLY for warnings. Design character: calm, controlled, credible, utilitarian, editorially composed, not decorative. Marketing and product share typography, spacing, icon language and tokens; marketing allows generous layouts and narrative sections, product remains dense and task-oriented.

**Visual prohibitions:** no cyan/teal neon glow; no purple gradients; no glassmorphism; no decorative spotlight blobs; no gradient-filled KPI cards; no serif headings; no 6 identical floating feature cards; no hovering animated cloud icons; no centered headline in every section; no random emojis; no fake browser demo showing invented account numbers; no dark navy tinted over EVERYTHING. Use accent to guide action, not decorate.

**Success criteria:** a developer can understand account state and operational priorities in ~5 seconds; cloud snapshot is dated and trustworthy; incidents/actions are obvious; 320px–wide layouts remain usable; keyboard-only journeys work; color contrast meets WCAG 2.2 AA; light/dark feel equally deliberate.

## 2. Evidence and specific screenshot audit

Input screenshots: dark dashboard, light dashboard, full-page latest marketing redesign supplied by product owner 2026-10-22. Observations:

- Serif typography throughout dashboard including dense navigation, labels and numbers makes a modern infrastructure tool read like a newspaper; replace consistently with neutral UI sans and tabular numerals.
- Sidebar shows ~14+ ungrouped items before scrolling. Reorganize into human tasks; maintain exact existing destinations and RBAC, do not delete modules.
- `Synced 04/10/2026` + `last sync 18d ago`: conflicting prominence of date recency and stale status needs a single canonical freshness component. Do not present stale values as currently live.
- Resource totals shown in massive three-color bar are visually loud but not actionable. Use provider breakdown in compact chart/table with direct filters.
- Six identical KPI cards paint all metrics equally important; prioritize incidents, costs and account health, make KPI hierarchy deliberate.
- Security findings 24 and Kubernetes issue(s) compete with other metrics rather than forming an actionable priority queue.
- `$0.00` AWS/GCP costs beside Azure `$840.62` need clear source/coverage and missing-data semantics; zero is not the same as unavailable/not yet ingested.
- Dark mode uses blue/navy on everything; light mode uses tinted lavender/cream/red panels. Use neutrals + state indicators rather than coloring complete panels by provider or severity.
- Last marketing page already alternates light/dark, but uses thin dramatic serif type, small illegible descriptions, a formulaic card wall and repetitive product mocks. Rebuild composition, not only hue values.
- CTA and trust language must reflect product reality, not promotional absolutes such as zero blind spots or guaranteed savings.

## 3. Color system (explicit tokens, not arbitrary Tailwind values)

Color is **primarily neutral**. Proposed values are starting points subject to contrast validation and visual review. One brand action hue: industrial blue. Cloud provider colors may appear ONLY as small identifying swatches/logos in comparative visuals, never as whole-card themes. Status colors communicate true state—not provider identity.

### Light tokens

| Role | Token | Hex | Usage |
|---|---|---|---|
| Page | `--bg-canvas` | `#F6F7F9` | Application main background |
| Main surface | `--bg-surface` | `#FFFFFF` | Tables, overlays, content regions |
| Inset surface | `--bg-muted` | `#EEF1F5` | Row hover, secondary sections |
| Sidebar | `--bg-sidebar` | `#F9FAFB` | Navigation, separated by border |
| Primary text | `--fg-default` | `#17212E` | Headings/body |
| Secondary text | `--fg-muted` | `#536173` | Descriptions/timestamps |
| Border | `--border-default` | `#D7DEE7` | Dividers/input edges |
| Subtle border | `--border-subtle` | `#E8ECF1` | Data-table rows |
| Action fill | `--action-primary` | `#2559A6` | Main CTA, active navigation |
| Action hover | `--action-hover` | `#1C4788` | Hover |
| Action foreground | `--action-foreground` | `#FFFFFF` | Button labels |
| Focus | `--focus-ring` | `#3776CB` | Keyboard focus |
| Success | `--status-success` | `#237A57` | Positive/healthy |
| Warning | `--status-warning` | `#A96208` | Staleness and warning |
| Danger | `--status-danger` | `#B53436` | Critical |
| Info | `--status-info` | `#2559A6` | Info |

### Dark tokens

| Role | Token | Hex | Usage |
|---|---|---|---|
| Page | `--bg-canvas` | `#14191F` | Neutral charcoal, not navy |
| Main surface | `--bg-surface` | `#1C232B` | Content/cards |
| Inset surface | `--bg-muted` | `#26303B` | Hover and inset |
| Sidebar | `--bg-sidebar` | `#181F27` | Nav area |
| Primary text | `--fg-default` | `#F0F3F7` | Text |
| Secondary text | `--fg-muted` | `#AAB5C2` | Metadata |
| Border | `--border-default` | `#3D4856` | Dividers |
| Subtle border | `--border-subtle` | `#303B47` | Rows |
| Action fill | `--action-primary` | `#80ABED` | Important: light blue on dark background |
| Action hover | `--action-hover` | `#A4C5F3` | Hover |
| Action foreground | `--action-foreground` | `#101922` | Legible on light blue |
| Focus | `--focus-ring` | `#A4C5F3` | Focus |
| Success | `--status-success` | `#72D4AB` | Healthy |
| Warning | `--status-warning` | `#F2BA69` | Warning |
| Danger | `--status-danger` | `#F28D91` | Critical |
| Info | `--status-info` | `#96BCEF` | Information |

Status background tint: derive low-opacity 8–12% layer of status color; do not put highly saturated background behind entire card. All badges must have text/icon to convey meaning. Avoid red/green only. Brand logo should be redesigned or normalized for visibility in both themes without bright teal dominating everything; do not alter legally approved logo without owner's signoff.

**Theme behavior:** `light`, `dark`, `system` with persisted user preference. `system` tracks OS setting. No flash of wrong theme; SSR hydration safe. Every component reads semantic tokens. Charts, SVGs, popovers, toasts, code blocks, illustrations, logos, modals, empty states must adapt. Validate contrast in each theme; don't presume these hexes always pass on mixed surfaces.

### Ready-to-implement CSS variable starter

```css
:root {
  color-scheme: light;
  --bg-canvas: #F6F7F9;
  --bg-surface: #FFFFFF;
  --bg-muted: #EEF1F5;
  --bg-sidebar: #F9FAFB;
  --fg-default: #17212E;
  --fg-muted: #536173;
  --border-default: #D7DEE7;
  --border-subtle: #E8ECF1;
  --action-primary: #2559A6;
  --action-hover: #1C4788;
  --action-foreground: #FFFFFF;
  --focus-ring: #3776CB;
  --status-success: #237A57;
  --status-warning: #A96208;
  --status-danger: #B53436;
  --status-info: #2559A6;
}
[data-theme="dark"] {
  color-scheme: dark;
  --bg-canvas: #14191F;
  --bg-surface: #1C232B;
  --bg-muted: #26303B;
  --bg-sidebar: #181F27;
  --fg-default: #F0F3F7;
  --fg-muted: #AAB5C2;
  --border-default: #3D4856;
  --border-subtle: #303B47;
  --action-primary: #80ABED;
  --action-hover: #A4C5F3;
  --action-foreground: #101922;
  --focus-ring: #A4C5F3;
  --status-success: #72D4AB;
  --status-warning: #F2BA69;
  --status-danger: #F28D91;
  --status-info: #96BCEF;
}
body { background: var(--bg-canvas); color: var(--fg-default); }
:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
```

## 4. Typography, iconography and spacing

- **Product and marketing:** `Inter` via `next/font/google` or approved self-hosted equivalent, weights 400/500/600/700. **No serif type** on any page. Optional headings may use tighter tracking, but same font family.
- **Technical strings:** `JetBrains Mono` or `Geist Mono` for IDs, Terraform snippets, ARN, commands, timestamps when precise reading matters. Not for entire cards.
- Product H1 28–32/36–40, H2 20–24, H3 16–18; body 14–16/1.45; labels 12–13; tables 13–14; min 12 only for nonessential secondary metadata and with tested contrast; large marketing hero 48–68 desktop / 34–42 mobile.
- Price, spend, resource counts: `font-variant-numeric: tabular-nums`; currency alignment decimal-aware; avoid tiny `$` separated from amount.
- Icons: one consistent library (existing Lucide if present), 16px in nav/forms, 18–20px actions; stroke 1.75–2. No colorful icon container behind each metric. Use actual cloud provider brand marks only where identification helps.
- Spacing scale: 4/8/12/16/20/24/32/40/48/64/80/96. Default table row min 44px comfortable, optional compact 36px. Form control min 40–44px. Border radius: 4px dense controls, 6px standard, 8px large panels, 12px only exceptional. NO ubiquitous 16–24px pill cards.
- Border-first hierarchy; shadows only for raised dialogs/popovers. Mostly 1px separators. Avoid decorative outlines on every child card.

## 5. Product shell and responsive behavior

### Desktop ≥1280
- Sidebar fixed/collapsible width ~248px expanded / ~64px collapsed. Header height 56–60px. Main area fluid max width ~1600px (wide data tables may use all available space), horizontal padding 24–32px.
- Global search accessible by `Cmd/Ctrl+K`, with correct keyboard navigation, search scope, recent queries, and live search semantics only if backend supports it.
- Header left: breadcrumb / global search. Right: sync state, account/project switcher, help/docs, notifications, user menu. Theme in profile/menu (not oversized pill button in main utility bar).
- Preserve sidebar active route & hover distinctions; parent groups expand persistently.

### Navigation groups (map to existing actual routes, preserve RBAC)
1. **Overview** — Dashboard.
2. **Infrastructure** — VMs, Storage, Kubernetes, connected clouds/accounts.
3. **Cost & optimization** — Billing, Optimization, Cost Anomalies.
4. **Security & governance** — Security, Alerts, IaC Drift, Audit Log, Action Requests.
5. **Insights & automation** — Executive Reports, AI Copilot (and other actual modules).
6. **Workspace** — Team/roles, Plans & Billing, Connections, Settings, Help.

Do not fabricate routes. Do not display inaccessible links. Expose group names and destinations in a typed route manifest and test with real auth roles. Keep starred/favorite items only if functional.

### Responsive
- 1024–1279: collapse optional sidebar; dense tables remain scrollable with pinned key column.
- 768–1023: off-canvas nav, 2-column metric layouts, split panels stack as needed.
- 320–767: mobile drawer, single-column task cards, summary numbers wrap, no horizontal page overflow. Dense tables use documented responsive card view or intentionally scrollable region with visible scroll affordance. No hidden controls just to fit.
- Touch targets ≥44px when practical; keyboard navigation always works.

## 6. Dashboard redesign: exact information hierarchy

**Goal: WHAT NEEDS MY ATTENTION?** A dashboard is not a gallery of six oversized statistics.

```
App header [Breadcrumbs] [Search]                       [Updated timestamp + state] [Help] [Profile]
Sidebar         Overview
                Workspace / cloud scope selector                 [Refresh] [Export if supported]
                Data freshness strip: last successful sync, covered providers, status, retry/details
                ┌ Action required ─────────────────────────────────────────────────────────────┐
                │ Critical findings | Kubernetes health | Failed sync(s) [View relevant issues] │
                └──────────────────────────────────────────────────────────────────────────────┘
                ┌ Current spend ──────────────────────┐ ┌ Inventory ──────────────────────────┐
                │ period + trend, provider breakdown │ │ 120 resources across 3 providers    │
                │ source coverage / availability     │ │ active / stopped; deep-link filters │
                └─────────────────────────────────────┘ └─────────────────────────────────────┘
                ┌ Issues and recommendations ────────┐ ┌ Recent activity ────────────────────┐
                │ severity, resource, provider, CTA  │ │ useful audit events, actor, time    │
                └─────────────────────────────────────┘ └─────────────────────────────────────┘
                Provider inventory table, with real links to resource list and details
```

### Rules
- **Stale state is mandatory:** show exact `lastSuccessfulSyncAt` in user's locale *and* relative time, `syncStatus`, and provider-level coverage. A stale banner is persistent until resolved; refresh button triggers the EXISTING sync action only if supported. Never claim live if using a cache.
- **Unavailable vs zero:** `0.00` only when verified zero within applicable bill period; otherwise show `Not available`, `Not connected`, `Pending ingestion` or `Partial coverage` with tooltip.
- **Criticality:** security findings separated by severity + counts, issues link directly to filtered list; Kubernetes unhealthy nodes/pods similarly link. Avoid giant red card for any noncritical summary.
- **Spend:** one currency with clear billing period, chart only if chronological data exists; no invented percentage changes. Include last fetch timestamp and cost source/coverage.
- **Inventory:** provider distribution compact stacked line or table, with AWS/GCP/Azure identifiers. Show distinct accounts and provider resources when useful.
- **Activity:** real activity logs, clear actor/action/subject/timestamp, empty state if none; filter out repetitive low-value sign-outs by default if possible, with full audit preserved in Audit Log.
- **Interaction:** every KPI/action is either clearly navigable to a real filtered view or a passive metric; no decorative pseudo-button.
- **Progressive disclosure:** default shows signal, detail pages show comprehensive data. Avoid duplicating same resource total in three blocks.

## 7. Design specifications by existing product module

Do not remove or silently reduce any working functionality. Audit module inventory and apply these standards:

| Module | Required UI | UX logic |
|---|---|---|
| VMs | filterable/sortable table, provider, account, region, state, instance type, cost if available | row -> actual VM details; bulk actions only if authorized and supported |
| Storage | resource table, type/capacity/region, public exposure when available | distinguish unknown from safe |
| Kubernetes | cluster list, nodes/pods health, context, workloads | exact snapshot age, real cluster/namespace filters |
| Billing | metric summary, time range, provider filter, cost table/chart | source/period/currency, unknown vs zero, export if supported |
| Optimization | savings opportunity list, confidence/evidence/action | distinguish recommendations from applied changes |
| Alerts | severity/status list, owner, timestamp, filters | ack/resolve only if real endpoint exists |
| Cost Anomalies | timeline, detected deviation, cause/coverage | meaningful baseline and time range |
| Security | severity-first work queue, scope, finding details, remediation | accessible finding statuses; evidence always visible |
| Executive Report | period/scope selection + report preview | export/download only using real reports |
| Action Requests | request list, status, initiator, approval and history | never imply approvals took effect before response |
| AI Copilot | clear chat/command layout, source context, guardrails | label AI suggestions, display permission boundaries, never fake execution |
| IaC Drift | before/after diff with affected resource & severity | separate detected drift from applied remediation |
| Audit Log | dense chronological table with immutable-looking timestamps | filtering, export if supported, actor and event details |
| Accounts / connections | per-provider onboarding flow and sync health | guided least-privilege setup, real permission verification |
| Plans & Pricing | entitlements, active plan, limit clarity | never invent feature limits or paid capabilities |

Standard detail page anatomy: breadcrumbs -> title/status -> contextual actions -> summary and metadata -> main table/tabs -> activity/audit footer. Show skeletons for loading, helpful empty states, retryable errors, permission-denied states, stale/unavailable states.

## 8. Marketing site redesign: no AI-template vibe

**Creative direction:** an editorial technical product website, **light neutral canvas as dominant**, intermittent dark charcoal demonstration sections. Prefer real Panoptes screenshots and precise diagrams. Avoid dark-light-dark stripes solely for variety; sequence based on story.

### Home page wireflow
1. **Header:** Panoptes mark, Product, Use cases, Security, Pricing, Docs; Log in and a single main CTA. Sticky subtly, clear mobile menu. No unnecessary tiny promotional ribbons. 
2. **Hero (left-aligned, 2-column desktop):** “Understand your cloud estate without switching consoles.” Support: exact true coverage (inventory, cost, security and drift only if shipped). CTAs: `Explore product` (real interactive tour/demo or linked product page) and `Get started` (real signup). Right: large, sharp authentic screenshot with precise captions of useful operations. At 1440px, screenshot must be readable without zoom.
3. **The problem:** 3 short task questions: What do we run? Where does spend go? What needs action? Only claim answers product really provides.
4. **Product story / unified inventory:** asymmetrical full-width real table/screenshot, contextual callouts outside screenshot, product proof not decorative feature card.
5. **Cost intelligence:** actual cost view and specific explainable workflow. No guaranteed savings claims.
6. **Risk & drift:** dark charcoal section showing a real findings/diff interface with one compelling documented flow.
7. **Permissions and trust:** connect cloud accounts securely: exact IAM/role scope, handling of secrets, read-only/write capabilities, access revocation, logging; fact-checked against implementation. Security page linked.
8. **Onboarding:** 3 real steps illustrated with product UI, no “5 minutes” unless substantiated.
9. **Pricing:** transparent Free / Pro / Enterprise (ONLY if existing plans support them), with limits and capabilities verified against billing configuration; pricing button reaches corresponding existing flow.
10. **FAQ:** cloud access, connection process, accuracy/sync schedule, cancellations, data handling, supported services.
11. **Final CTA + complete footer:** company identity/contact, documentation, terms/privacy/status if real; no placeholder links.

### Copy sample (verify feature support before publishing)
- Headline: **“One clear view of your cloud estate.”**
- Supporting line: **“Inventory infrastructure across AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode. Review cloud spending, configuration changes and issues from one workspace.”**
- Primary CTA: **“Get started”**; secondary CTA **“See the platform”** (only if a real tour exists).
- Avoid: “Revolutionize”, “AI-powered everything”, “Zero blind spots”, “Save 30%”, “Trusted by 10,000 teams” without proof.

### Marketing layout
- Grid max ~1200–1280px, editorial spacing 96–128px desktop between big narratives, 56–80px mobile; body 16–18px.
- Hero H1 56–68px desktop, line length 10–13 words across a controlled 2–3-line layout; mobile ~36–42px. No calligraphic/serif emphasis in italic bright teal.
- Use real screenshots embedded as image elements, with alt text, labeled zoom option or product tour; don't recreate fake product UI in hero.
- Prefer full-bleed product slices and varied section composition over 6-card feature walls.
- Modest motion: 140–220ms hover/focus only; optional scroll entry motion <300ms and disabled via `prefers-reduced-motion`. No parallax, fake counters, or artificial live dashboards.

## 9. Shared interaction and component contracts

### Buttons
Primary solid blue for *one key action per context*; secondary neutral outline or text; destructive red only for actual destructive actions. Loading/disabled/focus/error states mandatory. Use verbs not generic “Learn more” when outcome is clear.

### Forms
Persistent labels; supportive descriptions; inline, specific errors; show password control and proper autocomplete; never erase form fields after recoverable errors. Progressive onboarding with permission explanation before cloud IAM setup.

### Tables
Tables are first-class. Sort, filter, search, pagination or virtualization according to existing service support and dataset size; selectable rows only for real bulk actions; sticky header if long. Right-align currency/numbers; full precise timestamps on hover or accessible detail; clipped IDs can be copied; explanatory empty states and column visibility where valuable. Server-side operations remain server-side if currently so.

### Charts
Charts answer specific questions. Explicit date range, units, legend, tooltips, provider distinction accessible without relying only on color, accessible table equivalent. Never invent a historical line series when only latest snapshot exists.

### Popovers and modals
Keyboard reachable; Escape closes unless unsafe during irreversible operation; restore focus; confirm destructive changes with context; toast communicates only server-confirmed success. Avoid nesting dialogs.

### State matrix (mandatory for every page)
`loading` / `success` / `empty` / `error` / `unauthorized` / `stale` / `partial data` / `not connected`. Define what each state tells the user and how to recover. Avoid silently zeroing absent data.

## 10. Next.js architecture and safe migration

**FIRST inspect reality:** detect Next.js version, App vs Pages router, Tailwind version, installed component library, CSS globals, auth, API routes, middleware, role constraints, translations, visualizations and existing tests. Do not blindly install upgrades or rewrite routing.

Suggested structure **adapt to repo**:

```text
src/
  app/
    (marketing)/                    # reuse existing routes where applicable
    (auth)/
    (platform)/
  components/
    design-system/                  # buttons, badges, dialog, tables, field primitives
    shell/                          # AppSidebar, Topbar, SyncIndicator, PageHeader
    dashboard/                      # priority and cost panels
    marketing/                      # hero, product story, trust, pricing
  styles/
    tokens.css
    globals.css
  lib/
    navigation.ts                   # typed navigation, RBAC-aware
    formatters.ts                   # currencies, time zones, counts
    theme.ts                        # only if needed beyond existing theme lib
```

- Reuse functioning components and routes; refactor into shared primitives rather than mass delete. Avoid new dependency for a feature already present.
- Use `next/font` for fonts, `next/image` for screenshots/hero visuals when appropriate, accessible server-rendered metadata for marketing pages.
- Favor Server Components for static and server-fetch content, Client Components for interactive UI; never migrate secure data into client components solely for design.
- CSS tokens as single source of truth. If Tailwind exists, map semantic theme tokens to Tailwind in the version-specific supported way. No arbitrary hex repeated inside JSX.
- Theme with SSR-safe persisted selection (`light`/`dark`/`system`), reflect OS preference and prevent initial flash. Reuse existing next-themes if installed and working.
- Keep API contracts, feature flags, route URLs, query parameters, filtering, permission checks, payment/subscription flow, and audit events unchanged unless a change is approved and tested.
- Preserve i18n if present, screen reader labels and keyboard affordances.
- Never display secrets/API keys in screenshots, markup, console logs or error banners.
- Use error boundaries / `loading.tsx` / `not-found.tsx` where repo supports; avoid unsupported client hooks in Server Components.

## 11. Accessibility and performance acceptance

- WCAG 2.2 AA target: text contrast >= 4.5:1 normal text; >= 3:1 large text and applicable non-text control boundaries. Test actual rendered combinations.
- Visible 2px keyboard focus; skip navigation link; landmark and heading order; labels, table header scope, tooltips available to keyboard; no inaccessible icon-only controls.
- Do not over-rely on color for severity/provider identification; status icon+text.
- Mobile 320px no page-level horizontal scrolling; dense dataset may have explicitly bounded horizontal table scroll.
- Motion respects `prefers-reduced-motion`; no autoplay flashes.
- Avoid layout shift through reserved media size/font optimization; defer heavy charts that are below fold; no heavy UI frameworks for decorative animation.
- Run Lighthouse, axe-core and automated keyboard checks on production build. Aim >=90 accessibility/performance on key pages where environment and data permit; do not report unmeasured scores as achieved.

## 12. Suggested phased implementation / checkpoint discipline

### Phase 0 — Audit and baseline (NO REWRITE)
- Inventory all routes/components, API endpoints, auth guards and user flows; enumerate pages and existing design bugs.
- Capture baseline desktop and mobile screenshots in BOTH themes for homepage, auth, dashboard, every critical module, pricing and onboarding.
- Document functionality that must not change, known edge cases, current framework versions and tests.
- Write `UI-REDESIGN-PROGRESS.md` with audit, routes checklist and baseline evidence.

### Phase 1 — Foundation
- Introduce tokens, font, icon policy, theme switching, neutral primitives, buttons, fields, tables, status elements, shell; verify dark/light parity.
- Review one dashboard screen visually with owner before wholesale migration if human review available; otherwise compare against spec and screenshots.

### Phase 2 — Application shell and overview
- Sidebar groups and responsive nav, header, freshness indicator, priority queue, data panels, table; wire ONLY existing data and backend operations.
- Test all key states and cloud account variations.

### Phase 3 — Other product modules
- Migrate each actual module using a route checklist and shared primitives; record screenshots and smoke checks; maintain full route coverage.

### Phase 4 — Marketing and onboarding
- Implement editorial marketing redesign using authentic redacted screenshots and verified copy; align forms, signup, connection flow and pricing with existing contracts.

### Phase 5 — Audit, QA, release
- Visual regression in both themes at 375 / 768 / 1280 / 1440 widths, plus 320px smoke test.
- Keyboard + screen-reader smoke checks, Lighthouse/axe checks, signup, auth, navigation, cloud connection, permission-denied, pricing flow, refresh, table filters, export and dark-theme refresh.
- `pnpm lint`, typecheck, relevant tests, `pnpm build` (or actual project's commands). Fix regressions. Do not mark complete until production build passes.
- Provide before/after screenshots, exact files changed, deviations and list of unresolved bugs; avoid vague claims of perfection.

## 13. Strict agent acceptance checklist

- [ ] No serif fonts anywhere in authenticated application or marketing.
- [ ] Neutral-first colors; no neon cyan/teal/purple accent system or gradients.
- [ ] Every existing page and module preserved; routes and RBAC verified.
- [ ] Light, dark, system themes persist and SSR hydration does not flash or mismatch.
- [ ] Stale data visibly labeled with actual last sync; zero vs missing clearly distinguished.
- [ ] Priority issues link to actual filtered screens.
- [ ] Inputs, tables, dropdowns, dialogs, navigation functional on desktop/mobile/keyboard.
- [ ] Marketing hero shows real redacted product screenshots, not fabricated synthetic metrics.
- [ ] Claims, prices, onboarding times, support/certification statements truth-checked.
- [ ] Mobile layouts pass 320/375/768 widths and no main canvas overflow.
- [ ] Both-theme contrast and focused controls audited.
- [ ] Production build, typecheck, tests pass; no hydration warnings.
- [ ] Comparison captures and change log delivered.

## 14. Final master implementation directive for Claude Code

**Role:** Senior Staff Product Designer + Principal Frontend Engineer building a commercially credible multi-cloud console.

**Read this entire document first.** Inspect the existing Next.js repository and screenshots; create a route-by-route audit before changes. Implement the Operations Atlas design exactly as a neutral-first, precise, serious B2B infrastructure interface. Refactor presentation and interaction layers systematically while preserving the entire backend, data semantics, authenticated capabilities, cloud integrations and billing. No static demos substituted for operational screens; no placeholder links or hard-coded KPI values. Audit feature flags and route permissions. Apply every screen and both themes, including errors, loading and empty states. Avoid AI-template flourishes. Track progress in `UI-REDESIGN-PROGRESS.md`; for each route mark audited, implemented, visually checked, and functionally tested. Prefer one coherent design system to dozens of visual exceptions. Verify actual `package.json` stack and run its available build/tests. Deliver screenshots of real pages in both themes, a per-route change log, and unresolved risks. If requirements contradict live behavior or capability, preserve behavior, document the discrepancy, and choose truthful copy rather than inventing product claims.

## 15. Research references (principles, not templates to clone)

- AWS Cloudscape background, foundations and common interaction patterns: https://www.amazon.design/systems-design/cloudscape-open-source-design-system and https://cloudscape.design/
- IBM Carbon color tokens and layered dark/light surfaces: https://www.carbondesignsystem.com/building-blocks/foundations/color/overview
- IBM Carbon layering and mode rules: https://www.carbondesignsystem.com/building-blocks/foundations/color/guidelines
- Vercel Geist color and typography: https://vercel.com/geist/colors and https://vercel.com/geist/typography
- GitLab Pajamas components/patterns and typography: https://design.gitlab.com/get-started/design/ and https://design.gitlab.com/product-foundations/type-fundamentals/
- Cloudflare theme preferences: https://developers.cloudflare.com/fundamentals/user-profiles/customize-account/
- Next.js font optimization: https://nextjs.org/docs/app/getting-started/fonts
- Next.js architecture: https://nextjs.org/docs/app/getting-started
- WCAG 2.2: https://www.w3.org/TR/WCAG22/

**Important:** Research describes design-system methods, not evidence that Panoptes has feature parity with any referenced vendor. Token palette is original proposed Panoptes direction and requires UI validation; it is not represented as an official AWS/IBM theme.
